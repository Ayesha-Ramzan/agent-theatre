// Turns real Claude Code .jsonl files into architecture Steps, entirely in the
// browser. Reuses the same transcript parser as the live server.

import { newState, parseLine } from '../../../server/parser'
import type { TheatreEvent } from '../../../shared/events'
import { edgesInto, type NodeId, type Step, type TermLine } from './model'

export const MAX_STEPS = 6000
const SNIPPET = 3000

export interface LogFile {
  name: string
  text: string
}

export interface ParsedLog {
  steps: Step[]
  stats: { lines: number; bad: number; prompts: number; tools: number; subagents: number; outputTokens: number; truncated: number }
}

interface Item {
  e?: TheatreEvent
  special?: 'checkpoint' | 'prehook' | 'posthook'
  ts: number
  agent: string
  raw: Record<string, any>
}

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
  for (const file of files) {
    const state = newState()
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
      if (!raw || typeof raw !== 'object') {
        bad++
        continue
      }
      const ts = Date.parse(raw.timestamp ?? raw.snapshot?.timestamp ?? '') || lastTs
      lastTs = ts
      const agent: string = fileAgent ?? (raw.isSidechain ? String(raw.agentId ?? 'sidechain') : 'main')
      if (raw.type === 'file-history-delta') {
        items.push({ special: 'checkpoint', ts, agent, raw })
        continue
      }
      const hook = raw.type === 'attachment' ? String(raw.attachment?.hookEvent ?? '') : ''
      if (hook === 'PreToolUse' || hook === 'PostToolUse') {
        items.push({ special: hook === 'PreToolUse' ? 'prehook' : 'posthook', ts, agent, raw })
        continue
      }
      for (const e of parseLine(line, 'upload', agent, state)) items.push({ e: { ...e, ts: ts || e.ts }, ts: ts || e.ts, agent, raw })
    }
  }
  // stable sort keeps file order for equal or missing timestamps
  if (files.length > 1) items.sort((a, b) => a.ts - b.ts)

  const steps: Step[] = []
  const stats = { lines, bad, prompts: 0, tools: 0, subagents: 0, outputTokens: 0, truncated: 0 }
  const agents = new Set<string>()
  const pending = new Map<string, NodeId>()
  let tokens = 0
  let window = 200_000
  let loop = 0
  let last: NodeId[] = []

  const push = (nodes: NodeId[], title: string, backend: string, raw: Record<string, any>, term: TermLine[] = [], from: NodeId[] = last, inferred = false) => {
    steps.push({
      id: `log${steps.length}`,
      nodes,
      edges: edgesInto(from, nodes),
      title,
      backend,
      terminal: term,
      payload: inferred ? { inferred: 'This stage is not written to the log. It is shown because every tool call passes through it.', from_line: snippet(raw) } : snippet(raw),
      payloadLabel: inferred ? 'Inferred stage' : '.jsonl line from your log',
      tokens,
      window,
      loop,
      inferred,
    })
    last = nodes
  }

  for (const it of items) {
    const sub = it.agent !== 'main'
    if (sub && !agents.has(it.agent)) {
      agents.add(it.agent)
      stats.subagents++
    }
    if (it.special) {
      if (it.special === 'checkpoint') push(['checkpoints'], 'File checkpoint saved', 'Claude Code recorded a file version for /rewind.', it.raw, [], ['posthooks'])
      else if (it.special === 'prehook') push(['prehooks'], 'PreToolUse hook ran', 'A hook ran before a tool call.', it.raw)
      else push(['posthooks'], 'PostToolUse hook ran', 'A hook ran after a tool call.', it.raw)
      continue
    }
    const e = it.e!
    if (e.kind === 'usage') {
      stats.outputTokens += e.output
      if (!sub) {
        tokens = e.input + e.cacheRead + e.cacheWrite
        if (tokens > 200_000) window = 1_000_000
        const s = steps[steps.length - 1]
        if (s) {
          s.tokens = tokens
          s.window = window
        }
      }
      continue
    }
    if (sub) {
      // sub-agents run inside their own context: show them on the sub-agent node
      const what = e.kind === 'tool_call' ? e.title : e.kind === 'thinking' ? 'thinking' : e.kind === 'text' ? 'reporting back' : e.kind === 'tool_result' ? 'reading a result' : e.kind === 'prompt' ? 'received its task' : null
      if (what) push(['subagents'], `Sub-agent: ${what}`, `Helper ${it.agent.slice(0, 8)} is working in its own context window.`, it.raw, [], ['permission'])
      continue
    }
    switch (e.kind) {
      case 'prompt':
      case 'command': {
        loop = 0
        stats.prompts++
        const entry = String(it.raw.entrypoint ?? '')
        const source: NodeId = /sdk|github/i.test(entry) ? 'headless' : /vscode|jetbrains|ide/i.test(entry) ? 'ide' : 'prompt'
        const text = e.kind === 'prompt' ? e.text : `/${e.name} ${e.args}`.trim()
        push([source], e.kind === 'command' ? `Slash command /${e.name}` : 'User prompt', 'A new user message starts a turn.', it.raw, [{ kind: 'user', text }], [])
        break
      }
      case 'context': {
        const node: NodeId = e.source === 'skills' || e.source === 'skill_loaded' ? 'skills' : e.source === 'memory' ? 'claudemd' : e.source === 'hook' ? 'history' : 'history'
        push([node], e.label, 'Material is added to the context window.', it.raw)
        break
      }
      case 'thinking':
        push(['api', 'thinking'], 'Model is thinking', e.ms ? `Reasoned for ${(e.ms / 1000).toFixed(1)}s. The reasoning text is usually not readable in logs.` : 'A thinking block from the model.', it.raw, [], last.includes('observer') ? ['observer'] : last.concat('api'))
        break
      case 'tool_call': {
        stats.tools++
        loop++
        const node = toolNode(e.tool, e.category)
        pending.set(e.toolId, node)
        push(['permission'], `Permission check: ${e.tool}`, 'Rules and permission mode decide whether the call may run.', it.raw, [], ['api'], true)
        if (node === 'skills') push(['skills'], e.title, 'The full skill instructions are loaded.', it.raw, [{ kind: 'tool', text: `● ${e.title}` }], ['api'])
        else push([node], e.title, `The model requested ${e.tool}.`, it.raw, [{ kind: 'tool', text: `● ${e.title}` }], ['permission'])
        break
      }
      case 'tool_result': {
        const node = pending.get(e.toolId) ?? 'files'
        const denied = !e.ok && /doesn't want to proceed|permission.*denied|denied by user/i.test(e.preview)
        push(['observer'], denied ? 'Call was denied' : e.ok ? 'Tool result observed' : 'Tool error observed', `${e.size.toLocaleString()} characters go back to the model.`, it.raw,
          [{ kind: e.ok ? 'result' : 'error', text: `  ⎿ ${(e.preview.split('\n')[0] || '(no output)').slice(0, 140)}` }], denied ? ['permission'] : [node])
        // draw the full return path even when no post-hook was logged
        if (!denied) steps[steps.length - 1].edges.push(`${node}>posthooks`, 'posthooks>observer')
        break
      }
      case 'text':
        push(['response'], 'Assistant reply', 'Text shown in the terminal.', it.raw, [{ kind: 'claude', text: e.text }], ['api'])
        break
      case 'compact':
        push(['compactor'], 'Context compacted', 'History was replaced by a summary.', it.raw, [{ kind: 'info', text: '✻ Conversation compacted' }], ['observer'])
        break
      case 'interrupt':
        push(['prompt'], 'Interrupted by user', 'You stopped the turn.', it.raw, [{ kind: 'error', text: 'Interrupted by user' }], [])
        break
    }
  }

  if (steps.length > MAX_STEPS) {
    stats.truncated = steps.length - MAX_STEPS
    return { steps: steps.slice(-MAX_STEPS), stats }
  }
  return { steps, stats }
}
