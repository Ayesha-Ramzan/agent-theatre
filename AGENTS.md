# Agent Theatre

Agent Theatre visualizes local Claude Code, Codex CLI and Gemini CLI sessions. Its two views are the Architecture simulator and the isometric Stage for live sessions and replay.

## Team workflow

- Start substantial work with `$orchestrate` using `.agents/skills/orchestrate/SKILL.md`. The coordinator scouts, plans, assigns disjoint files to builders, verifies the integrated result, and requests independent review.
- Use `.agents/skills/workflow/SKILL.md` for task sizing, acceptance criteria and verification. Keep questions and small changes with one agent. Use `.agents/skills/review/SKILL.md` for review.
- Read `.workflow/state.md` when resuming. Keep the active spec, plan and evidence there or link to their files.
- Keep real transcripts local. Use bundled or synthetic logs for tests, screenshots and bug reports. Label simulator assumptions and inferred steps in the UI.

## Project map and checks

- `server/` discovers, parses and streams transcripts. `shared/events.ts` defines the normalized protocol.
- `web/src/arch/` contains the Architecture view. `web/src/components/` and `web/src/useTheatre.ts` contain the Stage.
- `docs/PLAN.md` describes the product scope. `npm run dev` starts local development.
- Run `bash .workflow/verify.sh quick` for tests and `bash .workflow/verify.sh full` for tests, type checking and the production build. Use `all` to include the security scans.
