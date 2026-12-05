import type { TheatreEvent } from '../../shared/events'

type Usage = Extract<TheatreEvent, { kind: 'usage' }>
type ToolCall = Extract<TheatreEvent, { kind: 'tool_call' }>
type Counter = 'input' | 'cacheRead' | 'cacheWrite' | 'output'

export interface ContextSource {
  id: string
  kind: string
  title: string
  path?: string
  preview?: string
}

interface ModelRequest {
  index: number
  number: number
  observedAt?: number
  model?: string
  counts: Partial<Record<Counter, number>>
  inputTotal?: number
  sourceLimit: number
  previousInput?: string
}

const MAX_SOURCES = 30
const MAX_REQUESTS = 24
const preview = (value: string) => value.length > 600 ? value.slice(0, 599) + '…' : value

function pathFor(call: ToolCall): string | undefined {
  if (call.path) return call.path
  // Older session logs only have a bounded tool input summary.
  try {
    const input = JSON.parse(call.input)
    const path: unknown = input?.file_path ?? input?.notebook_path ?? input?.path
    if (typeof path === 'string' && path) return path.slice(0, 500)
  } catch {
    // A truncated input is not enough to recover the exact path.
  }
}

function contextLabel(event: Extract<TheatreEvent, { kind: 'context' }>) {
  switch (event.source) {
    case 'memory': return /CLAUDE\.md/i.test(event.path ?? event.label) ? 'Project instructions' : 'Memory'
    case 'skills': return 'Available skills'
    case 'skill_loaded': return 'Loaded skill'
    case 'file': return 'Attached file'
    case 'hook': return 'Hook'
    case 'env': return 'Environment'
  }
}

function requestMetrics(event: Usage) {
  const keys: Counter[] = ['input', 'cacheRead', 'cacheWrite', 'output']
  const counts: ModelRequest['counts'] = {}
  for (const key of keys) {
    const value = event[key]
    if ((!event.reported || event.reported.includes(key)) && Number.isSafeInteger(value) && value >= 0) counts[key] = value
  }
  const { input, cacheRead, cacheWrite } = counts
  const inputTotal = input === undefined || cacheRead === undefined || cacheWrite === undefined ? undefined : input + cacheRead + cacheWrite
  return { counts, inputTotal }
}

function observedSources(events: readonly TheatreEvent[], limit: number, agent: string) {
  const calls = new Map<string, ToolCall>()
  const sources = new Map<string, ContextSource>()
  function record(id: string, source: Omit<ContextSource, 'id'>) {
    sources.delete(id)
    sources.set(id, { id, ...source, preview: source.preview ? preview(source.preview) : undefined })
    if (sources.size > MAX_SOURCES) sources.delete(sources.keys().next().value!)
  }

  for (let index = 0; index < limit; index++) {
    const event = events[index]
    if (event.agent !== agent) continue
    if (event.kind === 'compact') sources.clear()
    if (event.kind === 'prompt') record(event.id, { kind: 'Conversation', title: 'User prompt', preview: event.text })
    if (event.kind === 'command') record(event.id, { kind: 'Conversation', title: `/${event.name}`, preview: event.args })
    if (event.kind === 'text') record(event.id, { kind: 'Conversation', title: agent === 'main' ? 'Assistant reply' : 'Helper reply', preview: event.text })
    if (event.kind === 'context') {
      record(event.id, { kind: contextLabel(event), title: event.label, path: event.path, preview: event.detail })
    }
    if (event.kind === 'tool_call') {
      calls.set(event.toolId, event)
      const path = pathFor(event)
      if (path && (event.category === 'read' || event.category === 'write')) {
        record(`tool:${event.toolId}`, { kind: event.category === 'read' ? 'File read requested' : 'File edit requested', title: event.title, path })
      }
    }
    if (event.kind === 'tool_result') {
      const call = calls.get(event.toolId)
      calls.delete(event.toolId)
      let kind = 'Tool output'
      if (call?.category === 'read') kind = 'File tool output'
      if (call?.category === 'write') kind = 'File edit result'
      if (call?.category === 'terminal') kind = 'Terminal output'
      if (call?.category === 'agent') kind = /^(Agent|Task)$/.test(call.tool) ? 'Helper result to caller' : 'Agent tool result'
      record(`tool:${event.toolId}`, {
        kind, title: `${call?.title ?? 'Tool result'}${event.ok ? '' : ' · Error'}`,
        path: call && pathFor(call), preview: event.preview,
      })
    }
  }
  return [...sources.values()].reverse()
}

export function collectContext(events: readonly TheatreEvent[], cursor: number, agent: string, requestIndex: number | undefined) {
  const limit = Math.max(0, Math.min(cursor, events.length))
  const agents = new Map([['main', 'Main agent']])
  const responseStarts = new Map<string, { index: number; previousInput?: string }>()
  const toolTitles = new Map<string, string>()
  const requests: ModelRequest[] = []
  let compaction: { before?: number; after?: number } | undefined
  let lastUsage: ModelRequest | undefined
  let model: string | undefined
  let previousInput: string | undefined
  let afterCompaction = false
  for (let index = 0; index < limit; index++) {
    const event = events[index]
    if (event.kind === 'subagent_start' && event.agent !== 'main') agents.set(event.agent, event.label || `Helper ${event.agent}`)
    if (!agents.has(event.agent)) agents.set(event.agent, `Helper ${event.agent.slice(0, 14)}`)
    if (event.agent !== agent) continue
    if (event.responseId && !responseStarts.has(event.responseId)) responseStarts.set(event.responseId, { index, previousInput })
    if (event.kind === 'prompt') previousInput = 'User prompt'
    if (event.kind === 'command') previousInput = `/${event.name}`
    if (event.kind === 'context') previousInput = event.label
    if (event.kind === 'tool_call') toolTitles.set(event.toolId, event.title)
    if (event.kind === 'tool_result') {
      const title = toolTitles.get(event.toolId)
      previousInput = title ? `${title} returned a result` : 'Tool result'
      toolTitles.delete(event.toolId)
    }
    if (event.kind === 'compact') {
      compaction = { before: lastUsage?.inputTotal }
      afterCompaction = true
      lastUsage = undefined
      previousInput = 'History compaction'
    }
    if (event.kind === 'usage') {
      const start = event.responseId ? responseStarts.get(event.responseId) : undefined
      const request = {
        ...requestMetrics(event), index, observedAt: event.recordedAt,
        number: requests.length + 1,
        model: event.model,
        sourceLimit: start?.index ?? index,
        previousInput: start ? start.previousInput : previousInput,
      }
      requests.push(request)
      lastUsage = request
      if (event.model) model = event.model
      if (compaction && afterCompaction) {
        compaction.after = request.inputTotal
        afterCompaction = false
      }
    }
  }
  const recentRequests = requests.slice(-MAX_REQUESTS).reverse()
  const selected = recentRequests.find((request) => request.index === requestIndex)
  const request = selected ?? requests.at(-1)
  return {
    agents: [...agents.entries()],
    requests: recentRequests,
    request,
    model: selected ? selected.model : model,
    compaction,
    sources: observedSources(events, selected?.sourceLimit ?? limit, agent),
  }
}
