// Turns Claude Code and Codex CLI JSONL logs into architecture Steps in the browser.

import { newState, parseLine } from '../../../server/parser'
import type { TheatreEvent } from '../../../shared/events'
import { isCodexRecord, newCodexState, parseCodexRecord } from './codexLog'
import { copySpend, edgesInto, emptySpend, type NodeId, type Step, type TermLine } from './model'

export const MAX_STEPS = 6000
const SNIPPET = 3000

export interface LogFile {
  name: string
  text: string
}

export interface ParsedLog {
  source: 'claude-code' | 'codex' | 'mixed' | 'unknown'
  steps: Step[]
  contextEvents: TheatreEvent[]
  stats: { lines: number; bad: number; prompts: number; tools: number; subagents: number; outputTokens: number; truncated: number }
}

export interface Item {
  e?: TheatreEvent
  special?: 'checkpoint' | 'prehook' | 'posthook'
  ts: number
  agent: string
  raw: Record<string, any>
  recorded?: true
}

/** Live events from the server become items too (the event itself is the payload). */
export const eventItem = (e: TheatreEvent, external = false): Item => ({ e, ts: e.ts, agent: e.agent, raw: e as unknown as Record<string, any>, ...(external ? { recorded: true } : {}) })

/** shorten long strings so a snippet stays readable (and memory stays small) */
function trim(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return v.length > 600 ? v.slice(0, 600) + '…' : v
  if (depth > 6) return '…'
  if (Array.isArray(v)) return v.slice(0, 12).map((x) => trim(x, depth + 1))
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'signature').map(([k, x]) => [k, trim(x, depth + 1)]))
  }
  return v
}

function snippet(raw: Record<string, any>) {
  const out = trim(raw) as Record<string, unknown>
  const s = JSON.stringify(out)
  return s.length > SNIPPET * 3 ? { type: raw.type, uuid: raw.uuid, preview: s.slice(0, SNIPPET) + '…' } : out
}

export function toolNode(tool: string, category: string): NodeId {
  if (category === 'terminal') return 'bash'
  if (category === 'agent') return 'subagents'
  if (category === 'web' || category === 'mcp' || tool.startsWith('mcp__')) return 'mcp'
  if (category === 'skill') return 'skills'
  return 'files'
}

export function parseLog(files: LogFile[]): ParsedLog {
  const items: Item[] = []
  let lines = 0
  let bad = 0
  let claude = false
  let codex = false
  for (const [fileIndex, file] of files.entries()) {
    const state = newState()
    const codexState = newCodexState(`codex-upload-${fileIndex}`)
    let codexFile = false
    const fileAgent = file.name.match(/^agent-([\w-]+)\.jsonl$/)?.[1]
    let lastTs = 0
    for (const line of file.text.split('\n')) {
      if (!line.trim()) continue
      lines++
      let raw: Record<string, any>
      try {
        raw = JSON.parse(line)
      } catch {
        bad++
        continue
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        bad++
        continue
      }
      if (isCodexRecord(raw) || (codexFile && raw.type === 'error' && typeof raw.message === 'string')) {
        codexFile = true
        codex = true
        const base = { ts: lines, agent: 'main', raw, recorded: true as const }
        if (['thread.started', 'turn.started', 'turn.completed', 'turn.failed', 'error'].includes(raw.type)) items.push(base)
        for (const e of parseCodexRecord(raw, codexState, lines)) items.push({ ...base, e })
        continue
      }
      const ts = Date.parse(raw.timestamp ?? raw.snapshot?.timestamp ?? '') || lastTs
      lastTs = ts
      const agent: string = fileAgent ?? (raw.isSidechain ? String(raw.agentId ?? 'sidechain') : 'main')
      if (raw.type === 'file-history-delta') {
        claude = true
        items.push({ special: 'checkpoint', ts, agent, raw })
        continue
      }
      const hook = raw.type === 'attachment' ? String(raw.attachment?.hookEvent ?? '') : ''
      if (hook === 'PreToolUse' || hook === 'PostToolUse') {
        claude = true
        items.push({ special: hook === 'PreToolUse' ? 'prehook' : 'posthook', ts, agent, raw })
        continue
      }
      for (const e of parseLine(line, 'upload', agent, state)) {
        claude = true
        items.push({ e: { ...e, ts: ts || e.ts }, ts: ts || e.ts, agent, raw })
      }
    }
  }
  // Claude transcripts can be interleaved by timestamp. Codex exports give file order.
  if (files.length > 1 || (claude && codex)) {
    items.sort((a, b) => Number(!!a.recorded) - Number(!!b.recorded) || a.ts - b.ts)
  }

  const source = codex ? (claude ? 'mixed' : 'codex') : claude ? 'claude-code' : 'unknown'
  const b = new StepBuilder(stats0(lines, bad), '.jsonl line from your log')
  for (const it of items) b.feed(it)
  const { steps, stats } = b
  if (steps.length > MAX_STEPS) {
    stats.truncated = steps.length - MAX_STEPS
    return { source, steps: steps.slice(-MAX_STEPS), stats, contextEvents: b.contextEvents }
  }
  return { source, steps, stats, contextEvents: b.contextEvents }
}

const stats0 = (lines = 0, bad = 0): ParsedLog['stats'] => ({ lines, bad, prompts: 0, tools: 0, subagents: 0, outputTokens: 0, truncated: 0 })

/** Turns items into Steps one at a time, so live sessions can grow. */
export class StepBuilder {
  steps: Step[] = []
  readonly contextEvents: TheatreEvent[] = []
  spend = emptySpend()
  private agents = new Set<string>()
  private pending = new Map<string, NodeId>()
  private tokens = 0
  private window = 200_000
  private loop = 0
  private last: NodeId[] = []

  constructor(
    public stats: ParsedLog['stats'] = stats0(),
    private sourceLabel = 'Live event from the session',
  ) {}

  private push(nodes: NodeId[], title: string, backend: string, raw: Record<string, any>, term: TermLine[] = [], from: NodeId[] = this.last, inferred = false) {
    this.steps.push({
      id: `log${this.steps.length}`,
      nodes,
      edges: edgesInto(from, nodes),
      title,
      backend,
      terminal: term,
      payload: inferred ? { inferred: 'This stage is not written to the log. It is shown because every tool call passes through it.', from: snippet(raw) } : snippet(raw),
      payloadLabel: inferred ? 'Inferred stage' : this.sourceLabel,
      tokens: this.tokens,
      window: this.window,
      loop: this.loop,
      inferred,
      contextCursor: this.contextEvents.length,
      spend: copySpend(this.spend),
    })
    this.last = nodes
  }

  feed(it: Item) {
    const { stats, spend } = this
    const sub = it.agent !== 'main'
    if (sub && !this.agents.has(it.agent)) {
      this.agents.add(it.agent)
      stats.subagents++
    }
    if (it.special) {
      if (it.special === 'checkpoint') this.push(['checkpoints'], 'File checkpoint saved', 'Claude Code recorded a file version for /rewind.', it.raw, [], ['posthooks'])
      else if (it.special === 'prehook') this.push(['prehooks'], 'PreToolUse hook ran', 'A hook ran before a tool call.', it.raw)
      else this.push(['posthooks'], 'PostToolUse hook ran', 'A hook ran after a tool call.', it.raw)
      return
    }
    const e = it.e
    if (!e) {
      switch (it.raw.type) {
        case 'thread.started':
          this.loop = 0
          this.spend = emptySpend()
          break
        case 'turn.started':
          this.loop = 0
          this.spend = emptySpend()
          this.push(['headless'], 'Codex turn started', 'The export records the start of the turn.', it.raw, [], [])
          break
        case 'turn.completed':
          this.push(['response'], 'Codex turn finished', 'Codex reported the turn as complete.', it.raw, [], ['response'])
          break
        case 'turn.failed':
        case 'error': {
          const value = it.raw.error?.message ?? it.raw.message
          const text = typeof value === 'string' ? value.slice(0, 300) : 'Codex reported an error.'
          this.push(['response'], 'Codex error', text, it.raw, [{ kind: 'error', text }])
          break
        }
      }
      return
    }
    if (!it.recorded) this.contextEvents.push(e)
    if (e.kind === 'usage') {
      stats.outputTokens += e.output
      const read = e.input + e.cacheRead + e.cacheWrite
      if (it.recorded) {
        spend.contextRead = read
        spend.cached = e.cacheRead
        spend.output = e.output
      } else if (sub) spend.subagents += read + e.output
      else {
        spend.calls += 1
        spend.contextRead += read
        spend.cached += e.cacheRead
        spend.output += e.output
        this.tokens = read
        if (read > 200_000) this.window = 1_000_000
      }
      const s = this.steps[this.steps.length - 1]
      if (s) {
        s.contextCursor = this.contextEvents.length
        if (!sub && !it.recorded) {
          s.tokens = this.tokens
          s.window = this.window
        }
        s.spend = copySpend(spend)
      }
      return
    }
    if (sub) {
      // sub-agents run inside their own context: show them on the sub-agent node
      const what = e.kind === 'tool_call' ? e.title : e.kind === 'thinking' ? 'thinking' : e.kind === 'text' ? 'reporting back' : e.kind === 'tool_result' ? 'reading a result' : e.kind === 'prompt' ? 'received its task' : e.kind === 'subagent_start' ? `started: ${e.label}` : null
      if (what) this.push(['subagents'], `Sub-agent: ${what}`, `Helper ${it.agent.slice(0, 8)} is working in its own context window.`, it.raw, [], ['permission'])
      return
    }
    switch (e.kind) {
      case 'prompt':
      case 'command': {
        this.loop = 0
        stats.prompts++
        const entry = String(it.raw.entrypoint ?? '')
        const source: NodeId = /sdk|github/i.test(entry) ? 'headless' : /vscode|jetbrains|ide/i.test(entry) ? 'ide' : 'prompt'
        const text = e.kind === 'prompt' ? e.text : `/${e.name} ${e.args}`.trim()
        this.push([source], e.kind === 'command' ? `Slash command /${e.name}` : 'User prompt', 'A new user message starts a turn.', it.raw, [{ kind: 'user', text }], [])
        break
      }
      case 'context': {
        const node: NodeId = e.source === 'skills' || e.source === 'skill_loaded' ? 'skills' : e.source === 'memory' ? 'claudemd' : 'history'
        this.push([node], e.label, 'Material is added to the context window.', it.raw)
        break
      }
      case 'thinking': {
        const from = this.last.includes('observer') ? ['observer' as const] : this.last.concat('api')
        if (it.recorded) {
          this.push(['api', 'thinking'], 'Reasoning summary recorded', 'The local log recorded a reasoning step.', it.raw, [], from)
          break
        }
        const explanation = e.ms ? `Reasoned for ${(e.ms / 1000).toFixed(1)}s. The reasoning text is usually not readable in logs.` : 'The model reads the whole context and decides the next move.'
        this.push(['api', 'thinking'], 'Model is thinking', explanation, it.raw, [], from)
        break
      }
      case 'tool_call': {
        stats.tools++
        this.loop++
        const node = toolNode(e.tool, e.category)
        this.pending.set(e.toolId, node)
        if (!it.recorded) this.push(['permission'], `Permission check: ${e.tool}`, 'Rules and permission mode decide whether the call may run.', it.raw, [], ['api'], true)
        if (node === 'skills') this.push(['skills'], e.title, 'The full skill instructions are loaded.', it.raw, [{ kind: 'tool', text: `● ${e.title}` }], ['api'])
        else this.push([node], e.title, `Next move: the model chose ${e.tool}.`, it.raw, [{ kind: 'tool', text: `● ${e.title}` }], [it.recorded ? 'api' : 'permission'])
        break
      }
      case 'tool_result': {
        const node = this.pending.get(e.toolId) ?? 'files'
        const est = Math.ceil(e.size / 4)
        spend.tools[node] = (spend.tools[node] ?? 0) + est
        const denied = !e.ok && /doesn't want to proceed|permission.*denied|denied by user/i.test(e.preview)
        const explanation = it.recorded ? 'The log recorded the tool outcome.' : `About ${est.toLocaleString()} tokens of output go back to the model.`
        this.push(['observer'], denied ? 'Call was denied' : e.ok ? 'Tool result observed' : 'Tool error observed', explanation, it.raw,
          [{ kind: e.ok ? 'result' : 'error', text: `  ⎿ ${(e.preview.split('\n')[0] || '(no output)').slice(0, 140)}` }], denied ? ['permission'] : [node])
        // draw the full return path even when no post-hook was logged
        if (!it.recorded && !denied) this.steps[this.steps.length - 1].edges.push(`${node}>posthooks`, 'posthooks>observer')
        break
      }
      case 'text':
        this.push(['response'], 'Assistant reply', 'Text shown in the terminal.', it.raw, [{ kind: 'claude', text: e.text }], ['api'])
        break
      case 'compact':
        this.push(['compactor'], 'Context compacted', 'History was replaced by a summary.', it.raw, [{ kind: 'info', text: '✻ Conversation compacted' }], ['observer'])
        break
      case 'interrupt':
        this.push(['prompt'], 'Interrupted by user', 'You stopped the turn.', it.raw, [{ kind: 'error', text: 'Interrupted by user' }], [])
        break
      case 'turn_end':
        this.push(['response'], 'Turn finished', e.ms > 0 ? `The turn took ${(e.ms / 1000).toFixed(0)}s.` : 'The local session recorded the end of the turn.', it.raw, [], ['response'])
        break
    }
  }
}
