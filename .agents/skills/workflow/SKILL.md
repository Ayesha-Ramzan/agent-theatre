---
name: workflow
description: Default process for any coding task (feature, change, bug fix) done by one agent. Sizes the task (tier 0-3), then runs the lightest safe path - understand, spec, plan, build, verify, review, deliver. Use at the start of every non-trivial coding task, or when the user says "workflow", "build", "implement", "fix", "add feature".
---

# Workflow (one agent does every step)

You are trusted to use judgment. These steps set the minimum for each tier; skip what the tier does not need and never add ceremony for its own sake.

## 0. Size the task (one line, always)
| Tier | Signals |
|---|---|
| 0 Answer | a question; no change |
| 1 Small | ≤2 files, obvious, easy to undo |
| 2 Standard | new behaviour or a fix across a few files; scope is clear |
| 3 Critical | auth, payments, personal data, migrations, infra or security; unclear scope; >8 files |

Any Tier 3 signal means Tier 3. Write: `Tier N: <reason>`.
- If `.workflow/state.md` shows unfinished work, ask whether to resume it.
- Tier 3 with 3+ independent parts → suggest the `orchestrate` skill.

## 1. Understand (Tier 1+)
- Search first, then read only the relevant parts.
- Find the files to change, an existing pattern to copy, and how this area is tested.
- Large codebase: delegate the search to a read-only helper if your tool has one (Claude Code: `scout`).

## 2. Spec (Tier 2+)
Create `.workflow/specs/NNN-short-name/spec.md` (next free number). Keep it short:
```
# NNN <title>   Status: DRAFT|APPROVED|DONE · Tier: 2|3
Goal: 1-3 lines
Acceptance criteria:
- AC-1: <observable, testable>   e.g. "6th failed login in 15 min returns 429", not "secure login"
- AC-n: existing checks still pass
Out of scope: …
Open questions: only ones that change the result, each with your recommended default
```
- Add security ACs when the task touches auth, input, files, money or personal data (`.workflow/QUALITY.md` §2).
- Ambiguity that changes the result: ask at most 3 questions. Anything else: decide and say what you decided.
- **Tier 3 gate:** the user approves the spec.

## 3. Plan (Tier 2+)
Add `plan.md` in the same folder:
```
Approach: ≤5 lines (simplest design that fits existing code)
Tasks: | id | owned files | depends_on | parallel-safe | ACs | status |
Test plan: AC → test
```
- More than about 8 tasks → propose two specs.
- **Tier 3 gate:** show a 5-line summary and wait for "go".
- Update `state.md`. (Claude Code: `/compact` after approval.)

## 4. Build, one task at a time
- Make the smallest change that meets the task's ACs, following existing patterns. Write its tests in the same step.
- No unrequested refactors, features or dependencies. If the task grows, split it and tell the user.
- **Bugs:**
  1. Reproduce.
  2. List up to 3 ranked hypotheses and check each with evidence.
  3. Write a failing test.
  4. Fix the root cause. Never hide symptoms (no swallowed errors, skipped tests or sleeps).
  5. Search for the same bug elsewhere and list it; do not fix it unless asked.

## 5. Verify
Run `bash .workflow/verify.sh quick` (Tier 1), `full` (Tier 2), or `all` (Tier 3, or anything touching auth, input, data or dependencies).
- **FAIL:** read the printed excerpt. Open `.workflow/logs/<check>.log` only if needed. Fix the cause and re-run.
- **Two failed attempts on the same problem:** stop and report what you found.
- **Exit 3 = nothing was verified.** Say so. Never claim it is tested; propose checks instead.
- Never weaken, skip or delete a test to get green. Change a test only when the test is wrong, and say why.
- **Websites:** pick the relevant items from `.workflow/QUALITY.md` §3. Do them if you have a browser tool; otherwise list them as "Manual checks for you".

## 6. Review
- Tier 1: re-read the diff.
- Tier 2: self-review with the `review` skill.
- Tier 3: independent review in a fresh context (Claude Code or Codex: the `reviewer` agent; otherwise a new session).

## 7. Deliver (≤15 lines)
Report:
- what changed and why;
- AC → evidence;
- files changed;
- the verbatim `verify.sh` summary line;
- risks and follow-ups;
- anything **unverified**.

Then set the spec to DONE and reset `state.md` to `Active: none`. Commit or push only when asked.

## Keep context small
- After each phase, write about 5 lines to `state.md`. Any fresh session can resume from there.
- Never paste long logs into the conversation.
- One task per session.
