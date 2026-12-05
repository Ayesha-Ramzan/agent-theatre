// The architecture graph (nodes, edges, explanations) and the Step shape that
// both the simulator and the real-log adapter produce.

export type Group = 'input' | 'memory' | 'brain' | 'security' | 'tools' | 'loop' | 'output'

export const GROUPS: Record<Group, { stage: number; title: string; color: string }> = {
  input: { stage: 1, title: 'Input & Triggers', color: '#0284c7' },
  memory: { stage: 2, title: 'Context & Memory', color: '#7c3aed' },
  brain: { stage: 3, title: 'Core Brain (LLM API)', color: '#c2552d' },
  security: { stage: 4, title: 'Security & Control', color: '#e11d48' },
  tools: { stage: 5, title: 'Action & Execution', color: '#059669' },
  loop: { stage: 6, title: 'Post-process & Loop', color: '#b45309' },
  output: { stage: 7, title: 'Output & State', color: '#475569' },
}

export type NodeId =
  | 'prompt' | 'ide' | 'headless'
  | 'system' | 'claudemd' | 'history' | 'skills'
  | 'api' | 'thinking'
  | 'prehooks' | 'permission' | 'sandbox'
  | 'files' | 'bash' | 'mcp' | 'subagents'
  | 'posthooks' | 'observer' | 'compactor'
  | 'checkpoints' | 'response'

export interface NodeDef {
  id: NodeId
  group: Group
  label: string
  sub: string
  icon: string
  row: number
  what: string
  security: string
  performance: string
}

const n = (id: NodeId, group: Group, row: number, icon: string, label: string, sub: string, what: string, security: string, performance: string): NodeDef =>
  ({ id, group, row, icon, label, sub, what, security, performance })

export const NODES: NodeDef[] = [
  n('prompt', 'input', 0, 'terminal', 'Terminal Prompt', 'text · /review · /compact · /rewind',
    'What you type in the terminal. Plain text becomes a user message. A slash command either runs a built-in action (like /compact or /rewind) or expands into a prepared prompt or skill.',
    'This is the trusted source of instructions. Text found later inside files or web pages is data and should not be treated as your command.',
    'A precise prompt means fewer search and read loops.'),
  n('ide', 'input', 1, 'code', 'IDE Context Sync', 'VS Code / JetBrains',
    'With the IDE extension, the file you have open and your selected lines can be attached to the prompt, and diffs can be shown inside the editor.',
    'Only what the integration shares is added. Anything attached becomes part of what is sent to the model.',
    'A selection points the model at the right code without searching.'),
  n('headless', 'input', 2, 'workflow', 'Headless / CI-CD', 'claude -p · GitHub Actions',
    'Claude Code can run without a terminal UI: `claude -p "…"` in scripts, or inside GitHub Actions to review pull requests or fix failing builds.',
    'Nobody is there to click Allow, so permissions must be decided ahead of time with allow and deny rules. Keep them narrow.',
    'Structured output makes results easy for a pipeline to read.'),

  n('system', 'memory', 0, 'scroll', 'System Prompt', 'built-in rules + tool list',
    'The fixed instructions that tell the model how to behave as a coding agent, together with the definitions of the tools it may call.',
    'Sets safety rules and the exact shape of every tool call.',
    'It rarely changes, so prompt caching makes it cheap to send again.'),
  n('claudemd', 'memory', 1, 'filetext', 'CLAUDE.md', 'project instructions',
    'Markdown files with your project rules: commands to run, code style, things to avoid. They are loaded into context.',
    'These are instructions, not enforcement. Use permissions or hooks when something must never happen. Review CLAUDE.md in repos you do not trust.',
    'Keep it short: every line uses context on every request.'),
  n('history', 'memory', 2, 'database', 'History & Auto-Memory', '~/.claude/',
    'The conversation so far, plus memory notes saved from earlier sessions. Sessions are stored as .jsonl files under ~/.claude/projects/.',
    'Transcripts can contain code and secrets that appeared in tool output. They stay on disk, so treat them as sensitive.',
    'History is usually the part of context that grows fastest.'),
  n('skills', 'memory', 3, 'sparkles', 'Skills Loader', 'loaded on demand',
    'At first the model only sees each skill\'s name and short description. When one fits the task, the full SKILL.md instructions are loaded.',
    'A skill can include scripts and instructions, so install skills only from sources you trust.',
    'Loading on demand keeps context small until the knowledge is needed.'),

  n('api', 'brain', 1, 'cpu', 'Claude Model API', 'Sonnet · Opus · Haiku',
    'The assembled context is sent to a Claude model. It replies with text, or asks to use a tool. The model itself never touches your computer.',
    'The only way the model can act is by requesting a tool, which Claude Code decides whether to run.',
    'The model is stateless: each loop sends the conversation again, with caching to reduce cost and latency.'),
  n('thinking', 'brain', 2, 'brain', 'Extended Thinking', 'reasoning block',
    'Before answering, the model can reason in a thinking block: plan, check assumptions and choose the next tool. In saved transcripts the reasoning text is often not readable.',
    'Thinking has no side effects.',
    'More thinking costs output tokens and time, and helps on hard tasks.'),

  n('prehooks', 'security', 0, 'webhook', 'Pre-Execution Hooks', 'PreToolUse',
    'Your own commands that run before a tool call. They can inspect it, block it, or change how it is approved. In the real product these run before the permission prompt.',
    'A deterministic guardrail: it runs every time, whatever the model decides.',
    'Hooks run on matching calls, so keep them fast.'),
  n('permission', 'security', 1, 'shield', 'Permission Manager', 'Allow / Deny gate',
    'Checks the tool call against your permission mode and allow, ask and deny rules. Read-only tools are usually allowed. Edits and commands may ask you first.',
    'The human-in-the-loop control. A denial goes back to the model as a tool result, so it can try another way.',
    'Well-chosen allow rules reduce interruptions.'),
  n('sandbox', 'security', 2, 'box', 'OS Sandbox', 'filesystem + network',
    'An optional operating-system sandbox that limits which files and network hosts shell commands can reach. It applies to Bash commands and their child processes; file tools are governed by permission rules.',
    'Limits the damage of a bad or injected command.',
    'Inside safe boundaries, more commands can run without prompting.'),

  n('files', 'tools', 0, 'files', 'Local File Tools', 'Read · Write · Edit · Glob · Grep',
    'Built-in tools to find, read and change files. An Edit replaces an exact piece of text, so every change is explicit.',
    'Writes are permission-checked. Read results enter the model\'s context.',
    'Grep and Glob find the right place without reading whole files.'),
  n('bash', 'tools', 1, 'bash', 'System & Terminal', 'Bash + background tasks',
    'Runs shell commands such as tests, builds and git. Long-running commands can continue in the background.',
    'The most powerful tool: review commands, and use deny rules and the sandbox.',
    'Large command output fills context quickly.'),
  n('mcp', 'tools', 2, 'plug', 'MCP & External', 'GitHub · DB · Playwright · Slack',
    'Model Context Protocol servers add external tools. Built-in web tools (WebSearch, WebFetch) are also shown here because they reach outside your machine.',
    'Third-party servers and fetched pages are untrusted input and a prompt-injection risk.',
    'Every connected server adds tool names or definitions to context.'),
  n('subagents', 'tools', 3, 'users', 'Sub-Agents & Teams', 'parallel workers',
    'The main agent can start sub-agents, each with its own context window and task. They can work in parallel and report a summary back.',
    'Sub-agents use tools too and follow permission settings.',
    'Keeps noisy exploration out of the main context, at the cost of more total tokens.'),

  n('posthooks', 'loop', 0, 'wand', 'Post-Hooks', 'lint · Prettier',
    'Your commands that run after a tool finishes, for example formatting or linting a file that was just edited.',
    'Enforces project standards automatically.',
    'Runs on every matching call, so keep it quick.'),
  n('observer', 'loop', 1, 'eye', 'Output Observer', 'results + errors → brain',
    'The tool result or error is added to the conversation and sent back to the model. Think → Act → Observe repeats until no more tools are needed.',
    'Tool output is untrusted data, even though the model reads it.',
    'Each loop is another model request.'),
  n('compactor', 'loop', 2, 'minimize', 'Context Compactor', 'summarizes history',
    'When the context window is nearly full (or you run /compact), older history is replaced with a summary. This app triggers it above 80% in the simulator; the real threshold can differ.',
    'Details can be lost in a summary, so keep lasting rules in CLAUDE.md.',
    'Frees space so long tasks can continue.'),

  n('checkpoints', 'output', 0, 'history', 'Checkpoints & Diffs', '/rewind support',
    'Before Claude\'s file tools change a file, a checkpoint is saved, so you can use /rewind to go back. Changes made by shell commands are not tracked this way; use git too.',
    'A safety net for unwanted edits, not a replacement for version control.',
    'Snapshots only the files that are being edited.'),
  n('response', 'output', 1, 'message', 'Terminal Response', 'what you see',
    'The final answer shown in your terminal once the model stops asking for tools.',
    'Check the summary against the actual diff and test output.',
    'Marks the end of the turn.'),
]

export const NODE_MAP = Object.fromEntries(NODES.map((d) => [d.id, d])) as Record<NodeId, NodeDef>

type Side = 'l' | 'r' | 't' | 'b'
export interface EdgeDef {
  id: string
  from: NodeId
  to: NodeId
  s: Side
  t: Side
  loop?: boolean
}
const e = (from: NodeId, to: NodeId, s: Side = 'r', t: Side = 'l', loop = false): EdgeDef => ({ id: `${from}>${to}`, from, to, s, t, loop })

const TOOLS: NodeId[] = ['files', 'bash', 'mcp', 'subagents']

export const EDGES: EdgeDef[] = [
  e('prompt', 'system'), e('ide', 'claudemd'), e('headless', 'history'),
  e('system', 'api'), e('claudemd', 'api'), e('history', 'api'), e('skills', 'api'),
  e('api', 'thinking', 'b', 't'),
  e('api', 'prehooks'),
  e('prehooks', 'permission', 'b', 't'),
  e('permission', 'sandbox', 'b', 't'),
  ...TOOLS.map((t) => e('permission', t)),
  e('sandbox', 'bash'),
  ...TOOLS.map((t) => e(t, 'posthooks')),
  e('posthooks', 'observer', 'b', 't'),
  e('permission', 'observer', 'b', 'b', true), // denial goes straight back
  e('observer', 'api', 'b', 'b', true), // the agentic loop
  e('observer', 'compactor', 'b', 't'),
  e('compactor', 'history', 'b', 'b', true),
  e('posthooks', 'checkpoints'),
  e('api', 'response', 't', 't'),
  e('prompt', 'compactor', 'b', 'b', true), // /compact
  e('prompt', 'checkpoints', 't', 't'), // /rewind
  e('skills', 'history', 't', 'b'),
]

export interface TermLine {
  kind: 'user' | 'claude' | 'tool' | 'result' | 'error' | 'ask' | 'info'
  text: string
}

/** Running token totals for the session so far. */
export interface Spend {
  /** model requests */
  calls: number
  /** context tokens read by the model, summed over every request */
  contextRead: number
  /** part of contextRead served from the prompt cache (cheaper) */
  cached: number
  /** tokens the model wrote: thinking, replies and tool calls */
  output: number
  /** estimated tokens added to context by each kind of tool result (chars / 4) */
  tools: Partial<Record<NodeId, number>>
  /** tokens used by sub-agents in their own context windows */
  subagents: number
}

export const emptySpend = (): Spend => ({ calls: 0, contextRead: 0, cached: 0, output: 0, tools: {}, subagents: 0 })
export const copySpend = (s: Spend): Spend => ({ ...s, tools: { ...s.tools } })

export interface Step {
  id: string
  /** nodes that light up (several = parallel work) */
  nodes: NodeId[]
  /** edge ids that carry a data packet into this step */
  edges: string[]
  title: string
  /** what is happening on the backend, in plain English */
  backend: string
  /** lines the user sees in the CLI at this step (empty = invisible to the user) */
  terminal: TermLine[]
  /** JSON payload, thinking block or jsonl snippet */
  payload: unknown
  payloadLabel: string
  /** tokens in the context window after this step */
  tokens: number
  window: number
  loop: number
  /** simulator only: pause here until the user approves or denies */
  gate?: { tool: string; detail: string }
  spend: Spend
  /** true when the log doesn't record this stage and it is implied */
  inferred?: boolean
  /** Number of normalized transcript events visible to Context Inspector at this step. */
  contextCursor?: number
}

export const edgesInto = (from: NodeId[], to: NodeId[]) =>
  from.flatMap((f) => to.map((t) => `${f}>${t}`)).filter((id) => EDGES.some((x) => x.id === id))
