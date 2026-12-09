# Agent Theatre: Plan

> See what Claude Code is doing behind the terminal, live, acted out in an isometric office.

## 1. Problem

When you give Claude Code a prompt, the terminal shows you the end result: some text and a few
diffs. Most of the real work happens out of sight: context loading, thinking, tool calls,
skills, subagents, retries, and token usage. Beginners, and many experienced developers,
don't know how an AI coding agent actually works.

## 2. Solution

`npx agent-theatre` starts a small local server and opens the browser. It follows the
Claude Code session that is running right now and shows each step in three ways:

| View | What it shows |
|---|---|
| **Stage** | The agent's pixel character walks between isometric "stations" (Bookshelf = Read, Workbench = Edit, Terminal = Bash, Window = Web, Skill box = Skills, Helper door = Subagents) and acts out each step with a speech bubble. |
| **The Loop** | The agent loop as a diagram: Prompt → Context → Think → Act → Observe → (repeat) → Answer. The current step lights up and an iteration counter climbs. A "What's happening?" card explains each step in plain words. |
| **Timeline + Stats** | Every event as a chip on a film strip (click one for details), tool counts by category, a context-window meter, and turn duration. |

Other modes:
- **Live**: automatically follows the newest active session, or one you pick.
- **Replay**: play any past session at 1×, 2× or 4× speed, with pause and scrub.
- **Demo**: a bundled sample session, so the static GitHub Pages build works for people
  who don't have Claude Code.

## 3. How it works (zero config, zero cost)

Claude Code writes every session to `~/.claude/projects/<project>/<session>.jsonl`, and
subagents to `<session>/subagents/agent-*.jsonl`. Agent Theatre:

1. **Discovers** sessions by scanning that folder.
2. **Tails** the active file. It polls file size and reads only the new bytes, handling
   partial lines.
3. **Parses** raw entries into a small normalized event model (below). The transcript
   format is internal to Claude Code, so all format knowledge lives in a single parser
   module that is easy to update.
4. **Streams** events to the browser over a WebSocket.
5. The browser runs a **Director** queue that paces events: each step stays on stage
   long enough to see it, and the queue speeds up when events pile up.

Privacy: the server binds to `127.0.0.1` only. Nothing leaves your machine, there are no
LLM calls, and no API keys are needed. Tool inputs and outputs are truncated before they
reach the browser.

```
~/.claude/projects/**.jsonl ──tail──▶ parser ──events──▶ WebSocket ──▶ Director ──▶ Stage / Loop / Timeline
                                                    └──▶ REST /api/sessions (list, replay)
```

## 4. Event model (`shared/events.ts`)

| kind | from |
|---|---|
| `prompt` | user message (string or text block, not meta, not a tool result) |
| `command` | `/slash` command entries |
| `interrupt` | "[Request interrupted by user]" |
| `context` | attachments: `skill_listing`, `nested_memory` (CLAUDE.md/rules), `hook_success`, `file`, `invoked_skills` |
| `thinking` | assistant `thinking` block (content is redacted, so show duration only) |
| `tool_call` | assistant `tool_use` with a category: read / write / terminal / web / skill / agent / plan / ask / mcp / other |
| `tool_result` | user `tool_result`: ok or error, size, short preview |
| `text` | assistant `text` (the answer the user sees) |
| `usage` | `message.usage`, de-duplicated per message id, which feeds the context meter |
| `compact` | `system/compact_boundary` (context got summarized) |
| `turn_end` | `system/turn_duration` |

Every event carries `ts`, `session`, and `agent` (`main` or a subagent id).

## 5. Tech stack

- **Server**: Node 22 and TypeScript. Only one runtime dependency (`ws`), with polling
  tail and the built-in `http` module.
- **Web**: React 19, Vite and TypeScript. The stage is an isometric office drawn in SVG
  from a small projection helper; agents are pixel sprites. The Stage view uses CSS
  animations only; the architecture view adds Tailwind, React Flow and Framer Motion.
- **Fonts**: Inter (UI), JetBrains Mono (code).
- **Theme (light)**: background `#F6F7F9`, white surfaces, ink `#111827`, terracotta
  accent `#C2552D`, with one colour per tool category.

## 6. Milestones

1. ✅ Plan
2. Parser, tail, server, WS and REST, verified against real transcripts
3. Web shell: session picker, Live/Replay controls, Director queue
4. The Loop diagram, "What's happening?" explainer, timeline, stats
5. Doodle mascot, stations and per-tool animations, subagent helpers, skill cards
6. Bundled demo session and static build (GitHub Pages)
7. README with GIF, `npx` packaging, release

## 7. Later ideas

- Optional Claude Code **hooks** plugin for exact lifecycle events (PreToolUse/PostToolUse)
- Other languages for the explainer
- Video export for sharing
- Cost estimate per session

## Implementation status

The Claude Code simulator, live view, Stage, replay and static demo are implemented.
Codex and Gemini saved logs can be followed live through the local server or replayed
on Stage. Architecture also imports `codex exec --json` exports. Stage now includes a
Roman Urdu explainer and notes, and it exports local replay and demo GIFs.

The Run Debugger (`#debug`, spec 004) rewinds any recorded run step by step and jumps to the
first error. With `--allow-rerun`, it can edit a prompt step and re-run the agent headless as a
linked fork. It compares any two runs by metrics, aligned steps and an answer diff. Editing tool
results or model replies mid-run would need a model proxy and remains future work.
