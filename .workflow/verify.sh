#!/usr/bin/env bash
# agentflow verify: one command for every check, with a SHORT summary (keeps agent context small).
#
#   bash .workflow/verify.sh quick      lint + unit tests                      (Tier 1)
#   bash .workflow/verify.sh full       quick + types + build + e2e            (Tier 2)
#   bash .workflow/verify.sh security   secrets + dependency audit + SAST
#   bash .workflow/verify.sh all        full + security                         (Tier 3)
#
# Stacks auto-detected: Node (npm/pnpm/yarn), Python, Go, Rust. Missing tools are SKIPped, never faked.
# Custom checks: create .workflow/checks.conf with lines  "<quick|full|security>|<name>|<command>"
#   e.g.  quick|unit|npm test     full|e2e|npx playwright test     security|deps|npm audit
#   (if the file has entries, auto-detection is turned off).
# Exit: 0 all passed · 1 something failed · 3 nothing was verified (do NOT claim tested).
set -u
MODE="${1:-quick}"
case "$MODE" in quick|full|security|all) ;; *) echo "usage: verify.sh quick|full|security|all"; exit 2;; esac

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT" || exit 2
HERE="$ROOT/.workflow"
LOG_DIR="$HERE/logs"
mkdir -p "$LOG_DIR" 2>/dev/null && [ -w "$LOG_DIR" ] || LOG_DIR="$(mktemp -d 2>/dev/null || echo /tmp)"
PASS=0; FAIL=0; SKIP=0

in_mode() {  # does a check of level $1 run in the current mode?
  case "$1" in
    quick) [[ "$MODE" =~ ^(quick|full|all)$ ]] ;;
    full) [[ "$MODE" =~ ^(full|all)$ ]] ;;
    security) [[ "$MODE" =~ ^(security|all)$ ]] ;;
    *) return 1 ;;
  esac
}
has() { command -v "$1" >/dev/null 2>&1; }
skip() { in_mode "$1" || return 0; echo "SKIP  $2 — $3"; SKIP=$((SKIP+1)); }
run() {  # run <level> <name> <command...>
  local level="$1" name="$2"; shift 2
  in_mode "$level" || return 0
  local log="$LOG_DIR/$name.log"
  if CI=1 bash -c "$*" >"$log" 2>&1; then
    echo "PASS  $name"; PASS=$((PASS+1))
  else
    echo "FAIL  $name   [$*]"
    tail -n 25 "$log" | sed 's/^/      /'
    FAIL=$((FAIL+1))
  fi
}

CONF="$HERE/checks.conf"
if [ -f "$CONF" ] && grep -qvE '^\s*(#|$)' "$CONF"; then
  while IFS='|' read -r level name cmd; do
    [[ -z "${level// }" || "$level" =~ ^\s*# ]] && continue
    run "$(echo "$level" | xargs)" "$(echo "$name" | xargs)" "$cmd"
  done < "$CONF"
else
  # ---------- Node ----------
  if [ -f package.json ]; then
    PM=npm; [ -f pnpm-lock.yaml ] && PM=pnpm; [ -f yarn.lock ] && PM=yarn
    script() { node -e "process.exit(require('./package.json').scripts?.['$1']?0:1)" 2>/dev/null; }
    if has node && [ -d node_modules ]; then
      script lint      && run quick lint      "$PM run lint"
      script typecheck && run quick typecheck "$PM run typecheck"
      script test      && run quick unit      "$PM test"
      script build     && run full  build     "$PM run build"
      for e in test:e2e e2e; do script "$e" && { run full e2e "$PM run $e"; break; }; done
      if [ "$PM" = yarn ]; then skip security deps-audit "run 'yarn npm audit' manually"
      else run security deps-audit "$PM audit --audit-level=high"; fi
    else
      skip quick node "node or node_modules missing (run install first)"
    fi
  fi
  # ---------- Python ----------
  if [ -f pyproject.toml ] || [ -f requirements.txt ] || [ -f setup.py ]; then
    PY=python3; [ -x .venv/bin/python ] && PY=.venv/bin/python
    if has ruff; then run quick lint-py "ruff check ."; else skip quick lint-py "ruff not installed"; fi
    if has mypy && grep -qs '\[tool.mypy\]' pyproject.toml; then run full types-py "mypy ."; fi
    if $PY -c "import pytest" 2>/dev/null; then run quick unit-py "$PY -m pytest -q"
    elif [ -n "$(find . \( -name node_modules -o -name .venv -o -name venv -o -name .git \) -prune -o -name 'test*.py' -print -quit)" ]; then run quick unit-py "$PY -m unittest -q"
    else skip quick unit-py "no tests found"; fi
    if has pip-audit; then run security deps-py "pip-audit -q"; else skip security deps-py "pip-audit not installed"; fi
    if has bandit; then run security sast-py "bandit -q -r . -x ./.venv,./venv,./node_modules,./tests"; else skip security sast-py "bandit not installed"; fi
  fi
  # ---------- Go ----------
  if [ -f go.mod ] && has go; then
    run quick vet-go "go vet ./..."
    run quick unit-go "go test ./..."
    if has govulncheck; then run security deps-go "govulncheck ./..."; else skip security deps-go "govulncheck not installed"; fi
  fi
  # ---------- Rust ----------
  if [ -f Cargo.toml ] && has cargo; then
    run quick unit-rust "cargo test -q"
    run full lint-rust "cargo clippy -q -- -D warnings"
    if has cargo-audit; then run security deps-rust "cargo audit -q"; else skip security deps-rust "cargo-audit not installed"; fi
  fi
fi

# ---------- Security checks for every stack ----------
if has gitleaks; then run security secrets "gitleaks detect --no-banner --redact"
else run security secrets "python3 '$HERE/guard.py' scan"; fi
if has semgrep; then run security sast "semgrep scan --config auto --error --quiet"
else skip security sast "semgrep not installed (optional)"; fi

echo "verify($MODE): $PASS passed, $FAIL failed, $SKIP skipped — logs: ${LOG_DIR#$ROOT/}"
if [ "$FAIL" -gt 0 ]; then exit 1; fi
if [ "$PASS" -eq 0 ]; then echo "NOTHING VERIFIED: no checks ran. Do not report this work as tested."; exit 3; fi
exit 0
