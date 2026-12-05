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
| **Real Session Log** | Drop in Claude Code `.jsonl` transcripts or a Codex CLI JSONL export, or load a bundled sample. Files are parsed in your browser. |
| **Live Session** | Follows local Claude Code, Codex CLI and Gemini CLI sessions through the local server. |

All modes share play, pause, step, seek, reset and 1x / 2x speed, a CLI view beside the canvas,
and a node inspector. The Claude Code views also include the context window meter.

- **What gets sent?** shows what travels in one API request: tool definitions, system prompt,
  CLAUDE.md, memory and the skill list, the conversation so far, then your new prompt.
- **Where the tokens go** totals the session up to the current step: context re-read by the
  model on every request (and how much came from the prompt cache), model output, tool results by
  type (estimated as characters / 4), and sub-agents.
- **Recent moves** lists the last few decisions, so you can follow how one result leads to the next.
- **Context Inspector** opens from the Claude Code context meter in Stage and in Architecture log or live playback. It shows observed source previews, per-request token counts and timing, separate helper context, compaction, and published Anthropic model cutoffs for identified models. In Stage, open a Timeline event and choose **Inspect context at this step** to pin the drawer to that point. Request timing is inferred from response records. The complete request and the contents of the prompt cache are unavailable in transcript playback.

**How accurate is it?** It is a simplified teaching model based on public documentation and what
session logs show, not Anthropic's source code.

- Context pieces are assembled together into one request, as the canvas shows; the exact order inside it is simplified.
- Logs don't record every stage. Permission checks are marked *inferred*; the sandbox is never claimed for log replays.
- Hooks, the sandbox and MCP servers only apply if you have configured them.
- The 80% compaction trigger is the simulator's rule; the real threshold can differ.

The cartoon **Stage** view (`#stage`) includes an English/Roman Urdu explainer and GIF export for replays and the bundled demo. The GIF is generated locally from sampled Stage frames.

### Replay a Codex CLI run

In **Real Session Log**, load the bundled Codex sample or capture a run and open the resulting file:

```bash
codex exec --json "Summarize the repository structure" > codex-session.jsonl
```

Codex events play back in file order. The export provides recorded commands, replies and usage totals. It lacks the original prompt and per-request context measurements.
Usage reports in resumed exports can include earlier turns.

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
npx @ayesha-ramzan/agent-theatre   # once published; for now run from source
```

Open your coding agent in another terminal. Agent Theatre opens at <http://localhost:4777>
and follows the newest recorded session automatically.

### From source

```bash
git clone https://github.com/Ayesha-Ramzan/agent-theatre.git
cd agent-theatre
npm install
npm run dev        # server on :4777 + UI with hot reload on :5180
```

For the packaged local experience, run `npm run build`, then `npm start`. To preview the
static demo, run `npm run build:demo` followed by `npx vite preview --mode demo`. The static
build includes the simulator, browser log import and Stage demo.

| Script | What it does |
|---|---|
| `npm run dev` | API server (tsx watch) and Vite dev server |
| `npm run build` | Production build into `dist/` |
| `npm start` | Run the built CLI |
| `npm run build:demo` | Static demo-only build (for GitHub Pages) |
| `npm run demo:data` | Regenerate the sample demo session |
| `npm run sample:log` | Regenerate the sample `.jsonl` file |
| `npm test` | Tests for the simulator, log adapter and local transcript service |
| `npm pack` | Build and bundle the local CLI and web UI |

CLI flags include `--port <n>` and `--no-open`. Use `--root <dir>` to watch a custom Claude Code
folder only. Pass `--codex-root <dir>` or `--gemini-root <dir>` to supply additional custom folders.

## How it works

```
~/.claude/projects/**/*.jsonl ─tail─▶ parser ─events─▶ WebSocket ─▶ Director ─▶ Stage · Loop · Timeline
```

1. The server discovers Claude Code transcripts under `~/.claude/projects/`, Codex rollouts
   under `~/.codex/sessions/` or `$CODEX_HOME/sessions/`, and Gemini CLI session files under
   `~/.gemini/tmp/<project>/chats/`.
2. Claude Code and Codex files are tailed as lines arrive. For very large Codex rollouts, the
   most recent 8 MiB seed playback. Gemini snapshots are refreshed on file changes up to 32 MiB
   so edits and rewinds can replace the displayed history.
3. Provider adapters turn recorded entries into the shared model in `shared/events.ts`.
4. Events stream to the browser over a WebSocket. A **Director** queue paces them, so each
   step stays on stage long enough to follow. When it falls behind, it catches up faster.

## Agents

| Agent | Status |
|---|---|
| Claude Code | ✅ supported (live, replay) |
| Codex CLI | ✅ Live, saved-session replay, and Architecture import of `codex exec --json` exports |
| Gemini CLI | ✅ Live and saved-session replay for current JSONL and legacy JSON sessions |

To add an agent, add a skin to `web/src/agents.ts` and a transcript adapter on the server
that produces the shared event model.

## Privacy

- The server listens on `127.0.0.1` only.
- Browser access to session data is restricted to the local app origin.
- Nothing is uploaded anywhere. Agent Theatre needs no API keys. The pages load their fonts from Google Fonts; your session data is not sent anywhere.
- Tool inputs and outputs are truncated before they reach the browser.

## Tech

TypeScript end to end. The server is Node with plain `http` and `ws`, the only runtime
dependency. The UI is React and Vite. All the Stage art is hand-written SVG: the office is drawn with a small isometric projection
helper (tiles, boxes and faces computed in code), with no
image assets or animation libraries. Agent characters are pixel sprites defined as text
grids and rendered as crisp SVG rects.

## Roadmap

See [docs/PLAN.md](docs/PLAN.md). Optional hooks for more precise lifecycle events and price-based
session cost estimates remain future work.

## Contributing with Codex

Open this checkout in Codex and start substantial work with `$orchestrate <task>`.
The project workflow and verification commands are in [AGENTS.md](AGENTS.md).

## Disclaimer

Agent Theatre is an independent open-source project. It is not affiliated with or endorsed
by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic. The transcript format
is internal to Claude Code and may change, and the parser is kept in a single file so it is
easy to update.

## License

MIT © Ayesha Ramzan
