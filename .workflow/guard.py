#!/usr/bin/env python3
"""agentflow guard: one script for every hook. Claude Code and Codex send the same JSON on stdin.

  guard.py shell        before shell commands: block irreversible or secret-leaking commands
  guard.py edit         before file edits: protect secret files, block hardcoded secrets
  guard.py post-edit    after file edits: fast syntax/lint check of only the edited files
  guard.py session      at session start: show unfinished work from .workflow/state.md
  guard.py scan [path…] command line: scan the repo for hardcoded secrets (used by verify.sh)

Exit 2 blocks the action; the reason (stderr) is shown to the agent. Anything unexpected exits 0,
because a guard must never break normal work.
"""
from __future__ import annotations

import json
import os
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path

ALLOW = "agentflow:allow-secret"  # put on a line to allow a harmless test value

# ---------- secrets ----------
SECRETS = [
    ("AWS access key", r"\b(AKIA|ASIA)[0-9A-Z]{16}\b"),
    ("private key", r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY-----"),
    ("GitHub token", r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b"),
    ("Slack token", r"\bxox[abposr]-[A-Za-z0-9-]{10,}\b"),
    ("Stripe live key", r"\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b"),
    ("Google API key", r"\bAIza[0-9A-Za-z_\-]{35}\b"),
    ("LLM API key", r"\bsk-(?:ant-|proj-)?[A-Za-z0-9_\-]{32,}\b"),
    ("hardcoded credential", r"""(?i)\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b["']?\s*[:=]\s*["']([^"'\s]{12,})["']"""),
]
SECRETS = [(n, re.compile(p)) for n, p in SECRETS]
PLACEHOLDER = re.compile(r"(?i)example|sample|dummy|fake|test|changeme|placeholder|your[_-]|xxx|\*\*\*|<|\$\{|process\.env|os\.environ|getenv")
SECRET_FILE = re.compile(r"^(\.env(\.(?!example$|sample$|template$|dist$).+)?|.+\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa))$")
PATCH_FILE = re.compile(r"^\*\*\* (Add|Update|Delete) File: (.+)$", re.M)


def find_secrets(text: str) -> list[str]:
    found = []
    for line in text.splitlines():
        if ALLOW in line:
            continue
        for name, pattern in SECRETS:
            m = pattern.search(line)
            if m and not (name == "hardcoded credential" and PLACEHOLDER.search(m.group(1))):
                found.append(name)
    return found


def block(reason: str) -> None:
    print(f"Blocked by agentflow: {reason}", file=sys.stderr)
    sys.exit(2)


def root(event: dict) -> Path:
    start = next((Path(p) for p in (os.environ.get("CLAUDE_PROJECT_DIR"), event.get("cwd")) if p and Path(p).is_dir()), Path.cwd())
    try:
        out = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=start, capture_output=True, text=True, timeout=5)
        return Path(out.stdout.strip()) if out.returncode == 0 else start
    except (OSError, subprocess.TimeoutExpired):
        return start


# ---------- shell ----------
SHELL_RULES = [
    (r"\bgit\s+push\b(?=.*(\s--force(?!-with-lease)\b|\s-f\b))", "force push rewrites shared history"),
    (r"\bgit\s+reset\s+--hard\b", "git reset --hard discards uncommitted work"),
    (r"\bgit\s+clean\b(?=.*-[a-zA-Z]*f)(?=.*-[a-zA-Z]*[dx])", "git clean -fd/-fx deletes untracked files"),
    (r"\bgit\s+(commit|push)\b.*--no-verify\b", "--no-verify skips the project's safety hooks"),
    (r"\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b", "piping a downloaded script into a shell"),
    (r"(?i)\b(drop\s+(database|schema|table)|truncate\s+table)\b", "destructive SQL"),
    (r"\bchmod\s+(-R\s+)?777\b", "chmod 777 makes files writable by everyone"),
    (r"\b(mkfs(\.\w+)?|dd\s+.*of=/dev/)", "disk-level destructive command"),
    (r"(^|[;&|]\s*)(env|printenv)\s*($|[;&|])", "printing all environment variables can leak secrets"),
]
SHELL_RULES = [(re.compile(p), r) for p, r in SHELL_RULES]
SECRET_ARG = re.compile(r"(^|[/\s'\"])(\.env(\.(?!example\b|sample\b|template\b|dist\b)[\w.-]+)?|[\w.-]+\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa)(?!\.pub))($|[\s'\"])")
READERS = {"cat", "less", "more", "head", "tail", "bat", "strings", "xxd", "od", "base64", "cp", "scp", "curl", "nc"}
BROAD = {"/", "~", "~/", "$HOME", "$HOME/", "*", ".", "./", "..", "../", "/*", "~/*"}


def broad_rm(tok: list[str]) -> str | None:
    while tok and tok[0] in {"sudo", "command", "nohup"}:
        tok = tok[1:]
    if not tok or Path(tok[0]).name != "rm":
        return None
    flags = "".join(t.lstrip("-") for t in tok[1:] if t.startswith("-") and not t.startswith("--"))
    if "r" not in flags.lower() and "--recursive" not in tok:
        return None
    for t in (t for t in tok[1:] if not t.startswith("-")):
        s = t.rstrip("/") or "/"
        depth = len([p for p in s.split("/") if p and p not in {"~", "$HOME"}])
        if t in BROAD or ".." in t.split("/") or (s.startswith("/") and depth <= 2) or (s.startswith(("~", "$HOME")) and depth <= 1):
            return f"recursive delete of a broad path ({t})"
    return None


def check_shell(command: str) -> str | None:
    for pattern, reason in SHELL_RULES:
        if pattern.search(command):
            return reason
    for seg in (s.strip() for s in re.split(r"&&|\|\||;|\||\n", command) if s.strip()):
        try:
            tok = shlex.split(seg)
        except ValueError:
            tok = seg.split()
        reason = broad_rm(tok)
        if reason:
            return reason
        if tok and Path(tok[0]).name in READERS and SECRET_ARG.search(seg):
            return "reading or copying a secrets file (.env, keys)"
    return None


MERGE = re.compile(r"\bgh\s+pr\s+merge\b(.*)")


def merge_gate(command: str, base: Path) -> str | None:
    """`gh pr merge` is allowed only after `pipeline.sh approve <PR>` wrote the marker for that PR."""
    for seg in re.split(r"&&|\|\||;|\n", command):
        m = MERGE.search(seg)
        if not m:
            continue
        num = re.search(r"(?:^|\s|/pull/)(\d+)(?=\s|$)", m.group(1))
        if not num:
            return "name the PR number explicitly: gh pr merge <number> ..."
        try:
            common = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=base,
                                    capture_output=True, text=True, timeout=5).stdout.strip()
        except (OSError, subprocess.TimeoutExpired):
            return None  # a guard must never break normal work
        main_root = Path(common).parent if common else base
        if not (main_root / ".workflow" / "runs" / f"pr-{num.group(1)}" / "approved").is_file():
            return (f"PR #{num.group(1)} has not passed the merge gate. "
                    f"Run: bash .workflow/pipeline.sh approve {num.group(1)} <worktree>")
    return None


def cmd_shell(event: dict) -> None:
    command = (event.get("tool_input") or {}).get("command", "")
    if isinstance(command, list):  # argv form, e.g. ["bash", "-lc", "..."]
        is_wrapped = len(command) >= 3 and Path(str(command[0])).name in {"bash", "sh", "zsh"} and command[1] in {"-c", "-lc"}
        command = command[2] if is_wrapped else shlex.join(str(c) for c in command)
    reason = check_shell(str(command)) or merge_gate(str(command), root(event))
    if reason:
        block(reason + ". If it is really intended, ask the user to run it themselves.")


# ---------- edits ----------
def edit_targets(tool_input: dict) -> tuple[list[str], str]:
    """Return (paths, newly added text) for Claude Code edit tools and Codex apply_patch."""
    paths = [tool_input[k] for k in ("file_path", "path", "notebook_path") if isinstance(tool_input.get(k), str)]
    texts = [tool_input[k] for k in ("content", "new_string", "new_source") if isinstance(tool_input.get(k), str)]
    texts += [e["new_string"] for e in tool_input.get("edits") or [] if isinstance(e, dict) and isinstance(e.get("new_string"), str)]
    for value in tool_input.values():
        if isinstance(value, str) and "*** Begin Patch" in value:
            paths += [p.strip() for _, p in PATCH_FILE.findall(value)]
            texts += [l[1:] for l in value.splitlines() if l.startswith("+") and not l.startswith("+++")]
    return paths, "\n".join(texts)


def cmd_edit(event: dict) -> None:
    tool_input = event.get("tool_input") or {}
    if not isinstance(tool_input, dict):
        tool_input = {"input": str(tool_input)}
    paths, new_text = edit_targets(tool_input)
    for p in paths:
        if ".git" in Path(p).parts:
            block(f"editing git internals ({p})")
        if SECRET_FILE.match(Path(p).name):
            block(f"{p} holds secrets. Put placeholder values in .env.example instead")
    found = find_secrets(new_text)
    if found:
        block(f"new content looks like a real {found[0]}. Read it from an environment variable "
              f"(for a harmless test value, add the comment '{ALLOW}' on that line)")


def cmd_post_edit(event: dict) -> None:
    base = root(event)
    paths, _ = edit_targets(event.get("tool_input") or {})
    problems = []
    for name in paths:
        path = Path(name) if Path(name).is_absolute() else base / name
        if not path.is_file():
            continue
        ext = path.suffix.lower()
        if ext == ".json":
            try:
                json.loads(path.read_text(encoding="utf-8"))
            except (ValueError, UnicodeDecodeError) as e:
                problems.append(f"{path.name}: invalid JSON: {e}")
            continue
        eslint = base / "node_modules" / ".bin" / "eslint"
        cmd = ({".py": ["ruff", "check", "--quiet", str(path)] if shutil.which("ruff") else [sys.executable, "-m", "py_compile", str(path)],
                ".sh": ["bash", "-n", str(path)]}.get(ext)
               or ([str(eslint), "--no-warn-ignored", str(path)] if ext in {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".vue", ".svelte"} and eslint.exists() else None))
        if not cmd:
            continue
        try:
            r = subprocess.run(cmd, cwd=base, capture_output=True, text=True, timeout=60)
        except (OSError, subprocess.TimeoutExpired):
            continue  # a missing or slow linter must never block work
        if r.returncode != 0:
            problems.append(f"{path.name}:\n" + "\n".join((r.stdout + r.stderr).strip().splitlines()[:20]))
    if problems:
        print("Fast check found problems in the file you just edited:\n" + "\n\n".join(problems), file=sys.stderr)
        sys.exit(2)


# ---------- session + scan ----------
def cmd_session(event: dict) -> None:
    state = root(event) / ".workflow" / "state.md"
    if state.exists():
        text = state.read_text(encoding="utf-8")
        if "Active: none" not in text:
            lines = [l for l in text.splitlines() if l.strip() and not l.startswith("<!--")]
            print("[agentflow] Unfinished work in .workflow/state.md:\n" + "\n".join(lines[:25]))


def cmd_scan(paths: list[str]) -> int:
    here = Path.cwd()
    skip = {".git", "node_modules", ".venv", "venv", "dist", "build", "vendor", "__pycache__"}
    if paths:
        files = [Path(p) for p in paths]
    else:
        try:
            out = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                                 cwd=here, capture_output=True, text=True, check=True)
            files = [here / p for p in out.stdout.split("\0") if p]
        except (OSError, subprocess.CalledProcessError):
            files = [p for p in here.rglob("*") if p.is_file()]
    hits = 0
    for f in files:
        if not f.is_file() or skip & set(f.parts) or f.stat().st_size > 1_000_000:
            continue
        try:
            lines = f.read_text(encoding="utf-8").splitlines()
        except (UnicodeDecodeError, OSError):
            continue
        for no, line in enumerate(lines, 1):
            for name in find_secrets(line):  # never print the secret itself
                print(f"{f.relative_to(here) if f.is_relative_to(here) else f}:{no}: possible {name}")
                hits += 1
    if hits:
        print(f"{hits} possible secret(s). Move them to environment variables and rotate real ones.")
    return 1 if hits else 0


def main() -> None:
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode == "scan":
        sys.exit(cmd_scan(sys.argv[2:]))
    try:
        event = json.load(sys.stdin)
    except ValueError:
        event = {}
    handler = {"shell": cmd_shell, "edit": cmd_edit, "post-edit": cmd_post_edit, "session": cmd_session}.get(mode)
    if handler is None:
        print(__doc__)
        sys.exit(0)
    handler(event if isinstance(event, dict) else {})


if __name__ == "__main__":
    main()
