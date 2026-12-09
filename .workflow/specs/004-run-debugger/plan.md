Approach: pure step/diff logic in `shared/` (used by web + server), a small re-run job manager in
`server/rerun.ts` wired into `server.ts` behind `--allow-rerun`, and a new lazy `#debug` view in
`web/src/debug/`. Child runs are found through existing discovery: each CLI persists its own transcript,
and we capture its session id from stdout. Roles played by one agent sequentially (no parallel builders
needed: tasks are small and share types); independent reviewer at the end.

Tasks:
| id | owned files | depends_on | ACs | status |
| T1 steps + diff logic | shared/runSteps.ts, shared/runDiff.ts, tests/run-debugger.test.ts | – | 1,2,5 | todo |
| T2 re-run manager + API + CLI flag | server/rerun.ts, server/server.ts, server/cli.ts, tests/rerun.test.ts | T1 | 3,4 | todo |
| T3 Debugger UI | web/src/debug/*, web/src/Root.tsx, nav links | T1,T2 | 1,2,3,5 | todo |
| T4 demo fork + docs | scripts/make-demo-fork.ts, web/public/demo-fork.json, README, docs/PLAN.md | T1,T3 | 6 | todo |

Test plan: AC-1/2 → toSteps tests (merge, errors, tokens, firstError). AC-5 → diffRuns tests (align,
changed, only-A/B, metrics, text line diff). AC-3/4 → rerun tests with a fake CLI script (command
building, history prompt, id capture, forks file, disabled 403, cross-origin 403, bad id 400,
one-job limit, cancel). AC-6/UI → browser smoke on dev server with synthetic sessions. AC-7 → verify all.
