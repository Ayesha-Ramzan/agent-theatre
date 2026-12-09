// Run Debugger logic shared by the server (re-run prompts) and the web UI (rewind and diff).
// Pure functions over the normalized event model: no I/O, no DOM.

import type { TheatreEvent, ToolCategory } from './events.js'

export type StepKind =
  | 'prompt'
  | 'command'
  | 'context'
  | 'thinking'
  | 'tool'
  | 'answer'
  | 'interrupt'
  | 'compact'
  | 'subagent'
  | 'turn_end'

export interface RunStep {
  index: number
  id: string // id of the event that opened the step
  kind: StepKind
  agent: string
  ts: number
  endTs: number
  title: string // one-line label
  detail: string // full prompt / answer / tool input
  tool?: string
  category?: ToolCategory
  path?: string
  ok?: boolean // tool steps: false when the tool reported an error
  output?: string // tool steps: result preview
  pending?: boolean // tool call with no result (yet)
  tokensIn: number // input + cache tokens reported for the response that made this step
  tokensOut: number
  editable: boolean // a main-agent prompt that can be edited and re-run
}

const oneLine = (text: string, n = 90) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > n ? line.slice(0, n - 1) + '…' : line
}

/** Groups raw events into debugger steps. Tool calls absorb their results; usage attaches to steps. */
export function toSteps(events: TheatreEvent[]): RunStep[] {
  const steps: RunStep[] = []
  const tools = new Map<string, RunStep>()
  const byResponse = new Map<string, RunStep>()
  const push = (e: TheatreEvent, s: Omit<RunStep, 'index' | 'id' | 'agent' | 'ts' | 'endTs' | 'tokensIn' | 'tokensOut' | 'editable'> & { editable?: boolean }) => {
    const step: RunStep = { index: steps.length, id: e.id, agent: e.agent, ts: e.ts, endTs: e.ts, tokensIn: 0, tokensOut: 0, editable: false, ...s }
    steps.push(step)
    if (e.responseId && !byResponse.has(e.responseId)) byResponse.set(e.responseId, step)
    return step
  }

  for (const e of events) {
    switch (e.kind) {
      case 'prompt':
        push(e, { kind: 'prompt', title: oneLine(e.text), detail: e.text, editable: e.agent === 'main' })
        break
      case 'command':
        push(e, { kind: 'command', title: `/${e.name}${e.args ? ' ' + oneLine(e.args, 60) : ''}`, detail: `/${e.name} ${e.args}`.trim() })
        break
      case 'context':
        push(e, { kind: 'context', title: e.label, detail: e.detail ?? e.label, path: e.path })
        break
      case 'thinking':
        push(e, { kind: 'thinking', title: e.ms ? `Thinking (${(e.ms / 1000).toFixed(1)}s)` : 'Thinking', detail: 'The model reasoned privately. Thinking text is not recorded.' })
        break
      case 'tool_call': {
        const path = e.path ?? e.input.match(/"(?:file_path|notebook_path)":\s*"((?:[^"\\]|\\.)+)"/)?.[1]
        const step = push(e, { kind: 'tool', title: e.title, detail: e.input, tool: e.tool, category: e.category, path, pending: true })
        tools.set(e.toolId, step)
        break
      }
      case 'tool_result': {
        const step = tools.get(e.toolId)
        if (step && step.pending) {
          step.pending = false
          step.ok = e.ok
          step.output = e.preview
          step.endTs = Math.max(step.endTs, e.ts)
        } else {
          push(e, { kind: 'tool', title: 'Tool result', detail: '', ok: e.ok, output: e.preview })
        }
        break
      }
      case 'text':
        push(e, { kind: 'answer', title: oneLine(e.text), detail: e.text })
        break
      case 'interrupt':
        push(e, { kind: 'interrupt', title: 'Interrupted by the user', detail: 'The user stopped the agent here.' })
        break
      case 'compact':
        push(e, { kind: 'compact', title: 'Context compacted', detail: 'Earlier conversation was summarized to free the context window.' })
        break
      case 'subagent_start':
        push(e, { kind: 'subagent', title: `Helper started: ${e.label}`, detail: e.agentType ? `${e.label} (${e.agentType})` : e.label })
        break
      case 'turn_end':
        push(e, { kind: 'turn_end', title: `Turn finished in ${(e.ms / 1000).toFixed(1)}s`, detail: '' })
        break
      case 'usage': {
        const target = (e.responseId && byResponse.get(e.responseId)) || [...steps].reverse().find((s) => s.agent === e.agent)
        if (target) {
          target.tokensIn += e.input + e.cacheRead + e.cacheWrite
          target.tokensOut += e.output
        }
        break
      }
    }
  }
  return steps
}

export interface RunMetrics {
  steps: number
  toolCalls: number
  errors: number
  tokensIn: number
  tokensOut: number
  durationMs: number
  files: string[] // paths written or edited
  answer: string // last main-agent answer
}

const isFailure = (s: RunStep) => s.ok === false || s.kind === 'interrupt'

/** Totals for the steps before `upto` (all steps by default). */
export function metrics(steps: RunStep[], upto = steps.length): RunMetrics {
  const part = steps.slice(0, upto)
  const files = new Set<string>()
  let answer = ''
  for (const s of part) {
    if (s.kind === 'tool' && s.category === 'write' && s.path) files.add(s.path)
    if (s.kind === 'answer' && s.agent === 'main') answer = s.detail
  }
  return {
    steps: part.length,
    toolCalls: part.filter((s) => s.kind === 'tool').length,
    errors: part.filter(isFailure).length,
    tokensIn: part.reduce((n, s) => n + s.tokensIn, 0),
    tokensOut: part.reduce((n, s) => n + s.tokensOut, 0),
    durationMs: part.length ? Math.max(0, Math.max(...part.map((s) => s.endTs)) - part[0].ts) : 0,
    files: [...files].sort(),
    answer,
  }
}

/** Index of the first failed tool call or interrupt, or -1. */
export function firstError(steps: RunStep[]): number {
  return steps.findIndex(isFailure)
}

/** Earlier main-agent turns (prompt plus last answer) before a step, for an approximate re-run. */
export function historyBefore(steps: RunStep[], index: number): Array<{ prompt: string; answer: string }> {
  const turns: Array<{ prompt: string; answer: string }> = []
  for (const s of steps.slice(0, Math.max(0, index))) {
    if (s.agent !== 'main') continue
    if (s.kind === 'prompt') turns.push({ prompt: s.detail, answer: '' })
    else if (s.kind === 'answer' && turns.length) turns[turns.length - 1].answer = s.detail
  }
  return turns
}

/** The prompt sent for a re-run. History mode replays earlier turns as plain context. */
export function rerunPrompt(edited: string, history: Array<{ prompt: string; answer: string }> = []): string {
  if (!history.length) return edited
  const lines = ['Earlier in this conversation (replayed as context):']
  history.forEach((turn, i) => {
    lines.push(`\n[Turn ${i + 1}] User: ${turn.prompt}`)
    if (turn.answer) lines.push(`[Turn ${i + 1}] You answered: ${turn.answer}`)
  })
  lines.push('\nNow continue with the next request:', edited)
  return lines.join('\n')
}

// ------------------------------------------------------------ diff

export type DiffStatus = 'same' | 'changed' | 'onlyA' | 'onlyB'
export interface DiffRow { status: DiffStatus; a?: RunStep; b?: RunStep }

const NOISE = new Set<StepKind>(['thinking', 'turn_end'])
const keyOf = (s: RunStep) => (s.kind === 'tool' ? `tool:${s.tool ?? ''}` : s.kind)
const sameStep = (a: RunStep, b: RunStep) => a.title === b.title && a.detail === b.detail && a.ok === b.ok && a.output === b.output

const MAX_DIFF = 3000

/** Longest-common-subsequence alignment of two sequences. */
function align<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): Array<[number | undefined, number | undefined]> {
  const n = a.length
  const m = b.length
  const w = m + 1
  const table = new Uint16Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * w + j] = eq(a[i], b[j]) ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1])
    }
  }
  const out: Array<[number | undefined, number | undefined]> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (eq(a[i], b[j])) out.push([i++, j++])
    else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) out.push([i++, undefined])
    else out.push([undefined, j++])
  }
  while (i < n) out.push([i++, undefined])
  while (j < m) out.push([undefined, j++])
  return out
}

/** Aligns two runs step by step. Thinking and turn markers are left out. */
export function diffSteps(stepsA: RunStep[], stepsB: RunStep[]): DiffRow[] {
  const a = stepsA.filter((s) => !NOISE.has(s.kind)).slice(0, MAX_DIFF)
  const b = stepsB.filter((s) => !NOISE.has(s.kind)).slice(0, MAX_DIFF)
  const rows = align(a, b, (x, y) => keyOf(x) === keyOf(y)).map(([i, j]): DiffRow => {
    if (i !== undefined && j !== undefined) return { status: sameStep(a[i], b[j]) ? 'same' : 'changed', a: a[i], b: b[j] }
    return i !== undefined ? { status: 'onlyA', a: a[i] } : { status: 'onlyB', b: b[j!] }
  })
  // An unmatched removal next to an unmatched addition of the same kind reads better as one changed row.
  const merged: DiffRow[] = []
  for (const row of rows) {
    const prev = merged[merged.length - 1]
    if (prev && prev.status === 'onlyA' && row.status === 'onlyB' && prev.a!.kind === row.b!.kind) {
      merged[merged.length - 1] = { status: 'changed', a: prev.a, b: row.b }
    } else merged.push(row)
  }
  return merged
}

export type LineOp = { op: 'same' | 'add' | 'del'; text: string }

/** Line diff, e.g. for the two final answers. */
export function diffLines(a: string, b: string): LineOp[] {
  const la = a ? a.split('\n').slice(0, MAX_DIFF) : []
  const lb = b ? b.split('\n').slice(0, MAX_DIFF) : []
  return align(la, lb, (x, y) => x === y).map(([i, j]): LineOp =>
    i !== undefined && j !== undefined ? { op: 'same', text: la[i] } : i !== undefined ? { op: 'del', text: la[i] } : { op: 'add', text: lb[j!] },
  )
}

export interface RunDiff {
  rows: DiffRow[]
  a: RunMetrics
  b: RunMetrics
  answer: LineOp[]
  divergedAt: number // index into rows of the first non-same row, or -1
}

export function diffRuns(eventsA: TheatreEvent[], eventsB: TheatreEvent[]): RunDiff {
  const sa = toSteps(eventsA)
  const sb = toSteps(eventsB)
  const rows = diffSteps(sa, sb)
  const a = metrics(sa)
  const b = metrics(sb)
  return { rows, a, b, answer: diffLines(a.answer, b.answer), divergedAt: rows.findIndex((r) => r.status !== 'same') }
}
