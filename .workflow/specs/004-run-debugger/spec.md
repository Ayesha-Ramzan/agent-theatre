# 004 Run Debugger: rewind, edit-and-rerun, run diff   Status: DONE · Tier: 3

Goal: When an agent run goes wrong, a developer can see exactly where. Every recorded run (Claude Code,
Codex CLI, Gemini CLI transcripts already captured on disk) opens in a step debugger: rewind along a
timeline, edit one prompt step and re-run the agent headless from there, and diff any two runs.
User approval: the request "planning kro, kaam start kro aur complete kro" (2026-12-09) is the go.

Acceptance criteria:
- AC-1 Record: any discovered session (or the bundled demo) opens in `#debug` as an ordered list of
  steps: prompt, context, thinking, tool call merged with its result (ok/error, preview), answer text,
  interrupt, compact, subagent start. Token usage is attached to steps, not shown as noise.
- AC-2 Rewind: a scrubber and ←/→ keys move a cursor over steps; the inspector shows the full step
  (prompt text, tool input, result preview, error flag) plus run state up to the cursor
  (tool calls, errors, tokens so far). The first failing step is one click away ("Jump to first error").
- AC-3 Edit & re-run: on a prompt step the user edits the text and re-runs. The server builds the
  headless command for the run's provider (`claude -p … --output-format stream-json --verbose`,
  `codex exec --json …`, `gemini -p … --output-format stream-json`), spawns it without a shell in the
  original project folder, captures the new session id from its first output line, and records a
  fork link (parent session, step, edited text, child session, status) in `~/.agent-theatre/forks.json`.
  Optional "include earlier turns" prepends earlier prompts + answers; the UI labels this an approximation.
- AC-4 Safety: re-runs are off unless the server starts with `--allow-rerun`. When off, the UI shows the
  exact command preview to copy. Re-run endpoints accept only local same-origin JSON POSTs (≤64 KB body,
  prompt ≤20k chars), validate the session id, refuse a missing project folder, cap one job at a time,
  time out after 15 minutes, and can be cancelled. Agents run with their own default (non-bypassed)
  permissions; no `--yolo`/`--dangerously-*` flags are ever added.
- AC-5 Diff: choosing runs A and B shows a metrics table (steps, tool calls, errors, tokens in/out,
  duration, files touched), an aligned side-by-side step list (same / changed / only in A / only in B)
  and a line diff of the final answers. Forks of run A are offered first as run B.
- AC-6 Static demo: the GitHub Pages build opens `#debug` with the demo and a bundled synthetic fork
  labelled "synthetic", so rewind and diff work without a server.
- AC-7 Existing checks pass; `bash .workflow/verify.sh all` is green; new pure logic has unit tests.

Out of scope: editing tool results or model replies mid-run (needs a model proxy); exact mid-session
state restore (the CLIs cannot resume from step N); remote storage; cost in currency.
Decisions (no blocking questions): only prompt steps are editable; history mode is an approximation and
says so; forks file is local and holds only ids, step ids, edited text and status.

## Evidence
- verify(all): 4 passed, 0 failed, 1 skipped (semgrep not installed). 50 tests, 18 of them new.
- Headless Chrome (CDP) smoke on synthetic data. Rewind: 25 steps, first error jumps to step 14, arrow keys step through.
  Edit & re-run with a fake `claude` CLI: the fork links to child-run, and Compare reports
  "diverge at row 1, 2 of 19 rows differ" with metrics. Re-runs off: the command preview and copy
  buttons show. The static build (#debug) loads the demo and the synthetic fork, and the answer diff renders.
- Independent review found 3 medium and 3 low issues, all fixed with tests. Spawn failure no longer leaves a stuck
  "running" fork, and Gemini prompts are capped by bytes. Cancel and timeout kill the process group, with
  SIGKILL after 5 s. The slot is held until close. A SIGINT, SIGTERM or SIGHUP exit stops agents. The copy command is
  shell-quoted. Re-runs need a project folder recorded in the transcript. forks.json is merged on write.
- Unverified: real `codex exec` and `gemini` id matching (`thread_id` with the rollout id, `init.session_id` with the chat
  sessionId), real CLI runs, and Windows `.cmd` shims. Gemini sessions without `directories` cannot be re-run.
