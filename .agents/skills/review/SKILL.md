---
name: review
description: Review a diff for correctness, security, tests and simplicity against the spec. Use for self-review, as the reviewer agent's checklist, or when the user asks for a review.
---

# Review

**Input:** `git diff` and `git diff --staged`, plus the spec's ACs if there is a spec.

Check, in order:
1. **Spec:** every AC is implemented and has evidence; nothing outside the scope was added.
2. **Correctness:** edge cases (empty, null, huge, duplicate, concurrent, unicode, time zones), error paths, off-by-one, leaks, races.
3. **Security** (`.workflow/QUALITY.md` §2):
   - server-side authorization per object (can user A reach B's data?);
   - input validation and injection (SQL, shell, XSS);
   - secrets in code or logs;
   - uploads, SSRF, verbose errors;
   - new dependencies are real and needed.
4. **Tests:** they check real behaviour, including failures; nothing was weakened or skipped.
5. **Simplicity:** duplication, dead code, needless abstraction, unrelated changes.

**Output**
```
VERDICT: APPROVE | CHANGES_REQUESTED
FINDINGS:
- [high|medium|low] path:line — problem — why it matters — fix
AC COVERAGE: AC-1 ✓ (test name) · AC-2 ✗ (no test)
```
Report only what you verified in the code. Label anything uncertain as `question`.
