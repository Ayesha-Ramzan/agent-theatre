<p align="center">
  <img src="web/public/favicon.svg" width="72" alt="Agent Theatre logo" />
</p>

<h1 align="center">Agent Theatre</h1>

<p align="center"><b>See what your AI coding agent does behind the terminal, live, acted out in a small isometric office.</b></p>

When you give Claude Code a prompt, the terminal shows you the result. It doesn't show the
work that produced it: context loading, thinking, tool calls, skills, helper agents, retries,
and token usage. **Agent Theatre** puts all of that on a stage in your browser while it happens.

- 🎭 **Stage**: the agent's pixel-art character walks between stations in an isometric office (Bookshelf, Workbench, Terminal, Window, Skill box, Helper door, MCP servers…) and acts out each step, holding a prop for each kind of tool.
- 👑 **Agent identity**: the stage always shows which agent is performing, with its name, maker and pixel face. Claude Code appears as a crowned terracotta creature. Each agent is one entry in `web/src/agents.ts`.
- 🔁 **The agent loop**: Prompt → Context → Think → Act → Observe → … → Answer, with the current step lit up.
- 📝 **Click to ask**: click any station for a sticky note about what happens there and when it was last used, or click the agent to hear, in its own words, what it is doing and how it works.
- 💡 **What's happening?**: a plain-language explanation of every step, written for people learning how AI agents work.
- 🧑‍🤝‍🧑 **Subagents and skills**: mini versions of the agent appear at the Helper door with their own tasks, and skill cards fly out of the box when one is loaded.
- 📊 **Backstage numbers**: context-window meter, tool usage by type, tokens written, and errors recovered.
- ⏪ **Replay**: play any past session back at 1–8× speed, scrub through it, and click any step to see exactly what was sent and what came back.
- 🎬 **Demo mode**: a built-in sample session, so anyone can try it without Claude Code.

## Architecture view

The default screen (`#architecture`) is a node graph of the whole agentic loop in seven stages:
input → context and memory → model → security gate → tools → post-processing and loop → output.

| Mode | What you get |
|---|---|
| **Interactive Simulator** | Three presets, your own prompts, `/review`, `/compact`, `/rewind`, and an Approve / Deny permission gate. No setup. |
| **Real Session Log** | Drop in `.jsonl` files from `~/.claude/projects/` (add sub-agent files too), or load the bundled sample. Parsed in your browser, never uploaded. |
| **Live Session** | Follows the Claude Code session running right now, step by step, through the local server. |

All modes share play, pause, step, seek, reset and 1x / 2x speed, a CLI view beside the canvas,
a context window meter, and a node inspector with the payload and the security and performance role.

- **What gets sent?** shows what travels in one API request: tool definitions, system prompt,
  CLAUDE.md, memory and the skill list, the conversation so far, then your new prompt.
- **Where the tokens go** totals the session up to the current step: context re-read by the
  model on every request (and how much came from the prompt cache), model output, tool results by
  type (estimated as characters / 4), and sub-agents.
- **Recent moves** lists the last few decisions, so you can follow how one result leads to the next.

**How accurate is it?** It is a simplified teaching model based on public documentation and what
session logs show, not Anthropic's source code.

- Context pieces are assembled together into one request, as the canvas shows; the exact order inside it is simplified.
- Logs don't record every stage. Permission checks are marked *inferred*; the sandbox is never claimed for log replays.
- Hooks, the sandbox and MCP servers only apply if you have configured them.
- The 80% compaction trigger is the simulator's rule; the real threshold can differ.

The cartoon **Stage** view (`#stage`), which follows a live session, is described below.

Built with React, Vite, Tailwind CSS, React Flow, Framer Motion and Lucide.

```
web/src/arch/
  model.ts         nodes, edges, explanations, Step type
  scenarios.ts     simulator presets, slash commands, deny path
  logAdapter.ts    .jsonl → steps (shares server/parser.ts)
  usePlayer.ts     playback and permission gate
  Canvas.tsx       React Flow graph and data packets
  Panels.tsx       controls, CLI view, inspector, inputs
  ArchitectureApp.tsx
```

## Quick start

```bash
npx agent-theatre   # after the package is published to npm; for now, run from source
```

Then use Claude Code in another terminal as you normally would. Agent Theatre opens at
<http://localhost:4777> and follows the newest session automatically.

### From source

```bash
git clone https://github.com/Ayesha-Ramzan/agent-theatre.git
cd agent-theatre
npm install
npm run dev        # server on :4777 + UI with hot reload on :5180
```

| Script | What it does |
|---|---|
| `npm run dev` | API server (tsx watch) and Vite dev server |
| `npm run build` | Production build into `dist/` |
| `npm start` | Run the built CLI |
| `npm run build:demo` | Static demo-only build (for GitHub Pages) |
| `npm run demo:data` | Regenerate the sample demo session |
| `npm run sample:log` | Regenerate the sample `.jsonl` file |
| `npm test` | Tests for the simulator and log adapter |

CLI flags: `--port <n>`, `--root <dir>` (default `~/.claude/projects`), `--no-open`.

## How it works

```
~/.claude/projects/**/*.jsonl ─tail─▶ parser ─events─▶ WebSocket ─▶ Director ─▶ Stage · Loop · Timeline
```

1. Claude Code writes every session as JSON Lines under `~/.claude/projects/`. Subagents
   get their own files under `<session>/subagents/`.
2. The server **tails** the active files, reading only the bytes that were added.
3. A single **parser** module turns raw entries into a small, stable event model
   (`shared/events.ts`): `prompt`, `context`, `thinking`, `tool_call`, `tool_result`, `text`,
   `usage`, `subagent_start`, `turn_end`, and a few more.
4. Events stream to the browser over a WebSocket. A **Director** queue paces them, so each
   step stays on stage long enough to follow. When it falls behind, it catches up faster.

## Agents

| Agent | Status |
|---|---|
| Claude Code | ✅ supported (live, replay) |
| Codex CLI | 🎨 character ready, transcript adapter planned |
| Gemini CLI | 🎨 character ready, transcript adapter planned |

To add an agent, add a skin to `web/src/agents.ts` and a transcript adapter on the server
that produces the shared event model.

## Privacy

- The server listens on `127.0.0.1` only.
- Nothing is uploaded anywhere. Agent Theatre needs no API keys. The pages load their fonts from Google Fonts; your session data is not sent anywhere.
- Tool inputs and outputs are truncated before they reach the browser.

## Tech

TypeScript end to end. The server is Node with plain `http` and `ws`, the only runtime
dependency. The UI is React and Vite. All the Stage art is hand-written SVG: the office is drawn with a small isometric projection
helper (tiles, boxes and faces computed in code), with no
image assets or animation libraries. Agent characters are pixel sprites defined as text
grids and rendered as crisp SVG rects.

## Roadmap

See [docs/PLAN.md](docs/PLAN.md). Next up: an optional hooks integration for exact lifecycle
events, a Roman Urdu explainer, GIF export of replays, and a cost estimate per session.

## Disclaimer

Agent Theatre is an independent open-source project. It is not affiliated with or endorsed
by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic. The transcript format
is internal to Claude Code and may change, and the parser is kept in a single file so it is
easy to update.

## License

MIT © Ayesha Ramzan
