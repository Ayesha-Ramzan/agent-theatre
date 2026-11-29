// Educational simulator: scripted runs through the architecture.

import { copySpend, edgesInto, emptySpend, type NodeId, type Step, type TermLine } from './model'

export const WINDOW = 200_000
export const COMPACT_AT = 0.8

interface Opts {
  term?: TermLine[]
  payload?: unknown
  label?: string
  add?: number // tokens added to context
  from?: NodeId[]
  gate?: Step['gate']
}

class Script {
  steps: Step[] = []
  tokens = 0
  loop = 0
  spend = emptySpend()
  last: NodeId[] = []
  private tool_: NodeId = 'files'

  add(nodes: NodeId | NodeId[], title: string, backend: string, o: Opts = {}) {
    const to = Array.isArray(nodes) ? nodes : [nodes]
    this.tokens += o.add ?? 0
    if (to.includes('api')) {
      this.spend.calls += 1
      this.spend.contextRead += this.tokens
      this.spend.cached += Math.round(this.tokens * 0.85) // typical once the prompt cache is warm
    }
    if (to.includes('thinking') || to.includes('response')) this.spend.output += o.add ?? 0
    if (to.includes('observer') && o.add) {
      if (this.tool_ === 'subagents') this.spend.subagents += o.add * 6
      this.spend.tools[this.tool_] = (this.spend.tools[this.tool_] ?? 0) + o.add
    }
    this.steps.push({
      id: `s${this.steps.length}`,
      nodes: to,
      edges: edgesInto(o.from ?? this.last, to),
      title,
      backend,
      terminal: o.term ?? [],
      payload: o.payload ?? { note: backend },
      payloadLabel: o.label ?? 'Step payload',
      tokens: this.tokens,
      window: WINDOW,
      loop: this.loop,
      gate: o.gate,
      spend: copySpend(this.spend),
    })
    this.last = to
    if (this.tokens > WINDOW * COMPACT_AT && !to.includes('compactor')) this.compact()
    return this
  }

  compact(from: NodeId[] = this.last) {
    const before = this.tokens
    this.tokens = Math.round(before * 0.28)
    this.steps.push({
      id: `s${this.steps.length}`,
      nodes: ['compactor'],
      edges: edgesInto(from, ['compactor']),
      title: 'Context compaction',
      backend: `Context was at ${Math.round((before / WINDOW) * 100)}% of the window. Older history is summarized to free space.`,
      terminal: [{ kind: 'info', text: '✻ Compacting conversation…' }],
      payload: { type: 'system', subtype: 'compact_boundary', tokens_before: before, tokens_after: this.tokens },
      payloadLabel: 'Compaction event',
      tokens: this.tokens,
      window: WINDOW,
      loop: this.loop,
      spend: copySpend(this.spend),
    })
    this.last = ['compactor']
  }

  /** prompt arrives and the context is assembled */
  boot(prompt: string, source: NodeId = 'prompt') {
    const titles: Partial<Record<NodeId, [string, string]>> = {
      headless: ['CI job triggers Claude Code', 'A pipeline runs Claude Code without a terminal UI.'],
      ide: ['Prompt with IDE context', 'The open file and your selected lines are attached to the prompt.'],
    }
    const [title, about] = titles[source] ?? ['You send a prompt', 'The prompt becomes a new user message.']
    this.add(source, title, about,
      { term: [{ kind: 'user', text: prompt }], payload: { type: 'user', message: { role: 'user', content: prompt } }, label: 'User message (.jsonl shape)', add: 400, from: [] })
    this.add(['system', 'claudemd', 'history', 'skills'], 'One request is assembled', 'Claude Code gathers everything and sends it together: tool definitions and system prompt first, then CLAUDE.md, memory, the skill list, earlier messages and your prompt.', {
      payload: {
        tools: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash', 'Agent', 'Skill', 'mcp__*'],
        system: 'You are Claude Code…',
        messages: [
          { role: 'user', content: ['<CLAUDE.md> Run `npm test` before finishing', '<memory> User prefers small commits', '<skills> name + short description only', prompt] },
        ],
      },
      label: 'Request layout (simplified, illustrative)',
      add: 21_600,
      from: [source],
    })
    return this
  }

  think(text: string, add = 1_500) {
    this.add('api', this.loop ? 'Model reads the new result' : 'Call the model', 'The whole context is sent to the Claude API.',
      { payload: { model: 'claude-sonnet', max_tokens: 16000, messages: `[conversation, ~${Math.round(this.tokens / 1000)}k tokens]` }, label: 'API request (simplified)', from: this.last.includes('observer') ? ['observer'] : ['system', 'claudemd', 'history', 'skills'] })
    this.add('thinking', 'Extended thinking', text, { payload: { type: 'thinking', thinking: text }, label: 'Thinking block (illustrative)', add, from: ['api'] })
    return this
  }

  /** one full trip: hooks → permission → (sandbox) → tool → post-hooks → observe */
  tool(t: {
    node: 'files' | 'bash' | 'mcp' | 'subagents'
    name: string
    input: Record<string, unknown>
    result: string
    cli: string
    ask?: boolean
    ok?: boolean
    add?: number
  }) {
    this.loop += 1
    this.tool_ = t.node
    // every tool call is decided by a fresh model request, even without a visible thinking step
    if (!this.last.includes('thinking') && !this.last.includes('api')) {
      this.spend.calls += 1
      this.spend.contextRead += this.tokens
      this.spend.cached += Math.round(this.tokens * 0.85)
      this.spend.output += 120
    }
    const id = `toolu_sim_${this.steps.length}`
    const call = { type: 'tool_use', id, name: t.name, input: t.input }
    this.add('prehooks', `Model requests ${t.name}`, 'PreToolUse hooks inspect the call first.', { payload: call, label: 'tool_use block', term: [{ kind: 'tool', text: `● ${t.cli}` }], from: ['api'] })
    this.add('permission', t.ask ? 'Waiting for your approval' : 'Allowed by rule', t.ask ? 'This call can change things, so you are asked.' : 'Read-only or pre-approved call, so no prompt is needed.', {
      payload: { tool: t.name, decision: t.ask ? 'ask' : 'allow', input: t.input },
      label: 'Permission check',
      term: t.ask ? [{ kind: 'ask', text: `Allow ${t.name}?  [y/n]` }] : [],
      gate: t.ask ? { tool: t.name, detail: t.cli } : undefined,
    })
    let from: NodeId[] = ['permission']
    if (t.node === 'bash') {
      this.add('sandbox', 'Enter the sandbox', 'The command runs with limited filesystem and network access (when sandboxing is on).', { payload: { filesystem: 'write: ./ only', network: 'allow-listed hosts' }, label: 'Sandbox policy (example)' })
      from = ['sandbox']
    }
    this.add(t.node, `Run ${t.name}`, 'The tool runs on your machine (or the external server).', { payload: call, label: 'tool_use block', from })
    this.add('posthooks', 'Post-tool hooks', t.name === 'Edit' || t.name === 'Write' ? 'Formatter and linter run on the changed file.' : 'No matching post-hook for this tool.', {
      payload: { event: 'PostToolUse', ran: t.name === 'Edit' || t.name === 'Write' ? ['prettier --write', 'eslint --fix'] : [] },
      label: 'Hook run',
    })
    if (t.name === 'Edit' || t.name === 'Write') {
      this.add('checkpoints', 'File checkpoint saved', 'The earlier version is kept so /rewind can restore it.', { payload: { checkpoint: id, file: t.input.file_path }, label: 'Checkpoint', from: ['posthooks'] })
    }
    this.add('observer', t.ok === false ? 'Observe the error' : 'Observe the result', 'The output goes back into the conversation for the next loop.', {
      payload: { type: 'tool_result', tool_use_id: id, is_error: t.ok === false, content: t.result },
      label: 'tool_result block',
      term: [{ kind: t.ok === false ? 'error' : 'result', text: `  ⎿ ${t.result.split('\n')[0]}` }],
      add: t.add ?? 2_500,
      from: ['posthooks'],
    })
    return this
  }

  finish(text: string) {
    this.add('api', 'Model decides it is done', 'No more tool calls are needed.', { from: ['observer'], payload: { stop_reason: 'end_turn' }, label: 'API response' })
    this.add('response', 'Final response', 'The answer appears in your terminal.', { term: [{ kind: 'claude', text }], payload: { type: 'assistant', message: { content: [{ type: 'text', text }] } }, label: 'Assistant message', add: 700, from: ['api'] })
    return this.steps
  }
}

/** What happens when the user presses Deny on the step at `index`. */
export function denySteps(steps: Step[], index: number): Step[] {
  const g = steps[index]
  const s = new Script()
  s.tokens = g.tokens
  s.loop = g.loop
  s.spend = copySpend(g.spend)
  s.add('observer', 'Denial returned to the model', 'The tool does not run. The refusal is sent back as an error result.', {
    from: ['permission'],
    payload: { type: 'tool_result', is_error: true, content: `User denied permission for ${g.gate?.tool}` },
    label: 'tool_result block',
    term: [{ kind: 'error', text: '  ⎿ Denied by user' }],
    add: 200,
  })
  s.think('The user denied that call. I should not retry it or work around it. I will explain and ask how to continue.', 600)
  const tail = s.finish(`I did not run ${g.gate?.tool} because you denied it. Tell me how you'd like to continue.`)
  return [...steps.slice(0, index + 1), ...tail.map((x, i) => ({ ...x, id: `${g.id}-deny${i}` }))]
}

// ------------------------------------------------------------ presets

function authTest(prompt: string) {
  const s = new Script().boot(prompt)
  s.think('A failing auth test. First find the test and run it to see the real error.')
  s.tool({ node: 'files', name: 'Grep', input: { pattern: 'auth', path: 'tests/' }, cli: 'Grep "auth" in tests/', result: 'tests/auth.test.ts' })
  s.think('Run the test to get the failure message.', 700)
  s.tool({ node: 'bash', name: 'Bash', input: { command: 'npm test -- auth' }, cli: 'Bash(npm test -- auth)', ask: true, ok: false, result: 'FAIL expected 200, received 401: token expired' })
  s.think('401 token expired: the expiry check probably compares seconds with milliseconds.', 900)
  s.tool({ node: 'files', name: 'Read', input: { file_path: 'src/auth/token.ts' }, cli: 'Read(src/auth/token.ts)', result: 'return payload.exp < Date.now()', add: 4_000 })
  s.tool({ node: 'files', name: 'Edit', input: { file_path: 'src/auth/token.ts', old_string: 'payload.exp < Date.now()', new_string: 'payload.exp * 1000 < Date.now()' }, cli: 'Update(src/auth/token.ts)', ask: true, result: 'File updated' })
  s.tool({ node: 'bash', name: 'Bash', input: { command: 'npm test -- auth' }, cli: 'Bash(npm test -- auth)', ask: true, result: '✓ 6 tests passed' })
  return s.finish('Fixed: `exp` is in seconds but was compared with milliseconds. All 6 auth tests pass.')
}

function githubPR(prompt: string) {
  const s = new Script().boot(prompt)
  s.think('There is a skill for pull requests. Load its instructions first.', 600)
  s.add('skills', 'Load the "pull-request" skill', 'Its description matches the task, so the full instructions are loaded.', { payload: { type: 'tool_use', name: 'Skill', input: { skill: 'pull-request' } }, label: 'tool_use block', add: 3_000, term: [{ kind: 'tool', text: '● Skill(pull-request)' }], from: ['api'] })
  s.think('Check what changed, commit on a branch, then open the PR through the GitHub MCP server.')
  s.tool({ node: 'bash', name: 'Bash', input: { command: 'git status --short && git diff --stat' }, cli: 'Bash(git status && git diff --stat)', result: '2 files changed, 34 insertions(+)' })
  s.tool({ node: 'bash', name: 'Bash', input: { command: 'git switch -c feat/rate-limit && git commit -am "feat: add rate limit" && git push -u origin HEAD' }, cli: 'Bash(git commit && git push)', ask: true, result: "branch 'feat/rate-limit' pushed" })
  s.tool({ node: 'mcp', name: 'mcp__github__create_pull_request', input: { title: 'feat: add rate limit', head: 'feat/rate-limit', base: 'main' }, cli: 'github - create_pull_request (MCP)', ask: true, result: '{"number": 42, "state": "open"}' })
  return s.finish('Opened pull request #42: "feat: add rate limit".')
}

function refactor(prompt: string) {
  const s = new Script().boot(prompt)
  s.think('This codebase is large. Split exploration across sub-agents so their file reads stay out of my context.')
  s.tool({ node: 'files', name: 'Glob', input: { pattern: 'src/**/*.ts' }, cli: 'Glob(src/**/*.ts)', result: '412 files', add: 38_000 })
  s.tool({ node: 'subagents', name: 'Agent', input: { workers: ['map the API layer', 'map the data layer', 'find duplicated utils'] }, cli: 'Agent × 3 (parallel)', result: '3 reports: 14 duplicated helpers in 9 files', add: 31_000 })
  s.think('Read the most affected files before changing them.', 2_000)
  s.tool({ node: 'files', name: 'Read', input: { file_path: 'src/utils/*.ts' }, cli: 'Read(9 files)', result: '9 files read', add: 62_000 })
  s.tool({ node: 'files', name: 'Edit', input: { file_path: 'src/utils/format.ts' }, cli: 'Update(src/utils/format.ts)', ask: true, result: 'File updated', add: 24_000 })
  s.tool({ node: 'bash', name: 'Bash', input: { command: 'npm run typecheck && npm test', run_in_background: true }, cli: 'Bash(npm run typecheck && npm test) [background]', ask: true, result: '✓ typecheck ok · 188 tests passed', add: 6_000 })
  return s.finish('Merged 14 duplicated helpers into `src/utils/`. Typecheck and 188 tests pass.')
}

function ciRun(prompt: string) {
  const s = new Script().boot(prompt, 'headless')
  s.think('Running headless: only pre-approved tools can be used.')
  s.tool({ node: 'bash', name: 'Bash', input: { command: 'git diff origin/main...HEAD' }, cli: 'Bash(git diff origin/main...HEAD)', result: '5 files changed' })
  return s.finish('Review complete: 1 possible null dereference in api/users.ts.')
}

function slash(cmd: string): Step[] | null {
  const s = new Script()
  if (cmd.startsWith('/compact')) {
    s.tokens = 128_000
    s.add('prompt', 'You run /compact', 'A built-in command handled by Claude Code.', { term: [{ kind: 'user', text: cmd }], from: [] })
    s.compact(['prompt'])
    s.add('history', 'Summary replaces old history', 'The next request carries the summary instead of the full history.', { from: ['compactor'] })
    return s.steps
  }
  if (cmd.startsWith('/rewind')) {
    s.tokens = 42_000
    s.add('prompt', 'You run /rewind', 'A built-in command: choose an earlier point to return to.', { term: [{ kind: 'user', text: cmd }], from: [] })
    s.add('checkpoints', 'Restore a checkpoint', 'Files and/or the conversation go back to the chosen point. Changes made by shell commands are not restored.', { term: [{ kind: 'info', text: 'Restored code and conversation to the selected checkpoint' }], payload: { restore: 'code_and_conversation', files: ['src/auth/token.ts'] }, label: 'Rewind (illustrative)' })
    return s.steps
  }
  if (cmd.startsWith('/review')) {
    s.boot(cmd)
    s.add('skills', 'Expand /review', 'The command loads prepared review instructions.', { add: 2_000 })
    s.think('Get the diff, then review it.')
    s.tool({ node: 'bash', name: 'Bash', input: { command: 'git diff' }, cli: 'Bash(git diff)', result: '3 files changed' })
    return s.finish('Review: no blocking issues. One missing test for the error path.')
  }
  return null
}

function generic(prompt: string) {
  const p = prompt.toLowerCase()
  if (/\b(pr|pull request|github)\b/.test(p)) return githubPR(prompt)
  if (/refactor|large|codebase|sub-?agent/.test(p)) return refactor(prompt)
  if (/\b(ci|pipeline|github actions|headless)\b/.test(p)) return ciRun(prompt)
  const s = new Script().boot(prompt, /\b(selection|selected|this file|ide|vs ?code|jetbrains)\b/.test(p) ? 'ide' : 'prompt')
  s.think('Look at the project before doing anything.')
  s.tool({ node: 'files', name: 'Glob', input: { pattern: '**/*' }, cli: 'Glob(**/*)', result: '24 files' })
  if (/test|run|build|install|bug|fix|error/.test(p)) {
    s.tool({ node: 'bash', name: 'Bash', input: { command: 'npm test' }, cli: 'Bash(npm test)', ask: true, result: 'test output received' })
  }
  if (/add|create|write|fix|update|change|make|bana/.test(p)) {
    s.tool({ node: 'files', name: 'Edit', input: { file_path: 'src/app.ts' }, cli: 'Update(src/app.ts)', ask: true, result: 'File updated' })
  }
  return s.finish('Done. (This is a simulation: no real files were read or changed.)')
}

export const PRESETS = [
  { id: 'auth', label: 'Fix failing authentication test', build: authTest },
  { id: 'pr', label: 'Create a PR using GitHub MCP', build: githubPR },
  { id: 'refactor', label: 'Refactor large codebase with Sub-Agents', build: refactor },
]

export function simulate(prompt: string): Step[] {
  const text = prompt.trim()
  const preset = PRESETS.find((x) => x.label === text)
  if (preset) return preset.build(text)
  return slash(text) ?? generic(text)
}
