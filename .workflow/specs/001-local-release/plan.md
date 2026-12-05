# Local release plan

Keep the normalized transcript format and share the browser live connection. Verify against synthetic transcripts to keep user sessions private.

| Task | Role | Owns | Depends on | Parallel-safe | Criteria |
|---|---|---|---|---|---|
| Transcript service | Builder | Server, session tail and service tests | — | Yes | AC-1 |
| Live browser behavior | UI builder | Live connection and Stage and Architecture integration | Existing protocol | Yes | AC-2 |
| Setup and distribution | Coordinator | Project workflow files, package, Vite, shared parser and docs | — | Yes | AC-3, AC-4 |
| Integration and review | Coordinator and independent reviewer | Test evidence, final diff | All tasks | No | AC-1–4 |

## Verification

Run `bash .workflow/verify.sh full`, `npm run build:demo` and `npm pack --dry-run --json`. Exercise production and development browser flows with a synthetic local transcript and check demo assets at a nested URL.

## Sources

- [Claude Code local sessions](https://code.claude.com/docs/en/how-claude-code-works)
- [MDN WebSocket server origin checks](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API/Writing_WebSocket_servers)
- [Node UTF-8 StringDecoder](https://nodejs.org/api/string_decoder.html)
- [Vite static deployment](https://vite.dev/guide/static-deploy)
- [npm package file selection](https://docs.npmjs.com/cli/configuring-npm/package-json/)
- [Codex project subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents#custom-agents)
