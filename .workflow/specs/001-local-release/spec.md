# 001 Agent Theatre v0.1 local release readiness

Status: DONE · Tier: 3

Finish local live, replay and demo paths, and verify the distribution package. Keep the teaching experience centered on the Claude Code simulator and the isometric Stage.

## Acceptance criteria

- AC-1. The local browser can list and replay a synthetic Claude Code session and receive appended events. The transcript service rejects requests from unrelated browser origins. Discovery tolerates removed files and split UTF-8 characters survive append polling.
- AC-2. Both views keep a selected live session through connection loss. Stage reports replay and demo load failures and can still switch modes.
- AC-3. Simulator, sample log, Stage replay and static demo work with bundled or synthetic data. Test, type checking, production and static builds pass. The npm package contains the CLI and web assets.
- AC-4. Project-local AgentFlow configuration provides `$orchestrate`, its supporting skills, five Codex roles and working verification commands.

Codex and Gemini transcript adapters, optional hooks, GIF export and a Roman Urdu explainer belong to the roadmap. npm publication and GitHub Pages deployment are separate release operations.

## Evidence

- AC-1. Synthetic service tests covered local access, origin rejection, root isolation and UTF-8 across polls. Chromium verified live append and replay against the local service.
- AC-2. Three client regression tests and Chromium verified pinned sessions on reconnect. Stage replay recovered after a failed fetch.
- AC-3. All 15 tests passed. Type checking, production and demo builds passed. Chromium verified the simulator, sample import, development proxy and a nested static demo. `npm pack` produced an archive with the CLI and web app. The CLI ran from a temporary install.
- AC-4. Five Codex role files parsed successfully. `verify(all)` reported four passing checks and one optional Semgrep skip. Independent review approved after fixes.
