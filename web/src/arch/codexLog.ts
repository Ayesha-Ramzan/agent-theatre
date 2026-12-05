import type { TheatreEvent, ToolCategory } from '../../../shared/events'

type JsonRecord = Record<string, unknown>
type EventPayload<T extends TheatreEvent = TheatreEvent> =
  T extends TheatreEvent ? Omit<T, 'id' | 'ts' | 'session' | 'agent'> : never
type Usage = EventPayload<Extract<TheatreEvent, { kind: 'usage' }>>

type CodexState = {
  source: string
  session: string
  segment: number
  started: Set<string>
  completed: Set<string>
  reportedUsage: boolean
}

function asRecord(value: unknown): JsonRecord | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as JsonRecord
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function truncate(value: string, limit: number): string {
  return value.length > limit ? value.slice(0, limit - 1) + '…' : value
}

export function isCodexRecord(raw: unknown): boolean {
  const value = asRecord(raw)
  switch (value?.type) {
    case 'thread.started':
      return Boolean(asText(value.thread_id))
    case 'turn.started':
      return true
    case 'turn.completed': {
      const usage = asRecord(value.usage)
      return Boolean(usage && normalizeUsage(usage))
    }
    case 'turn.failed':
      return Boolean(asText(asRecord(value.error)?.message))
    case 'item.started':
    case 'item.updated':
    case 'item.completed': {
      const item = asRecord(value.item)
      return Boolean(item && asText(item.id) && asText(item.type))
    }
    default:
      return false
  }
}

export function newCodexState(source = 'codex-upload'): CodexState {
  return { source, session: source, segment: 0, started: new Set(), completed: new Set(), reportedUsage: false }
}

function normalizeUsage(raw: JsonRecord): Usage | undefined {
  const { input_tokens: total, output_tokens: output } = raw
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0 ||
      typeof output !== 'number' || !Number.isSafeInteger(output) || output < 0) return
  const cacheRead = Math.min(total, count(raw.cached_input_tokens))
  const cacheWrite = Math.min(total - cacheRead, count(raw.cache_write_input_tokens))
  return {
    kind: 'usage',
    input: total - cacheRead - cacheWrite,
    cacheRead,
    cacheWrite,
    output,
  }
}

type Tool = {
  name: string
  category: ToolCategory
  title: string
  input: string
  output?: string
  status?: string
}

function toolFromItem(item: JsonRecord): Tool | undefined {
  switch (item.type) {
    case 'command_execution': {
      const command = asText(item.command)
      if (!command) return
      const exitCode = typeof item.exit_code === 'number' ? item.exit_code : undefined
      const status = asText(item.status)
      return {
        name: 'command_execution',
        category: 'terminal',
        title: '$ ' + truncate(command.split('\n', 1)[0], 80),
        input: command,
        output: asText(item.aggregated_output),
        status: exitCode !== undefined && exitCode !== 0 ? 'failed' : status,
      }
    }
    case 'file_change': {
      const changes = Array.isArray(item.changes) ? item.changes : []
      const paths = changes.slice(0, 8).map((change) => asText(asRecord(change)?.path)).filter(Boolean)
      return {
        name: 'file_change',
        category: 'write',
        title: 'File changes' + (paths[0] ? ` · ${truncate(paths[0], 80)}` : ''),
        input: paths.map((path) => truncate(path, 160)).join('\n'),
        status: asText(item.status),
      }
    }
    case 'mcp_tool_call': {
      const server = asText(item.server)
      const tool = asText(item.tool)
      if (!server || !tool) return
      const contents = asRecord(item.result)?.content
      const first = Array.isArray(contents) ? asRecord(contents[0]) : undefined
      return {
        name: truncate(`mcp__${server}__${tool}`, 160),
        category: 'mcp',
        title: truncate(`${server} → ${tool}`, 120),
        input: '',
        output: asText(asRecord(item.error)?.message) || asText(first?.text),
        status: asText(item.status),
      }
    }
    case 'web_search': {
      const query = asText(item.query)
      return { name: 'web_search', category: 'web', title: query ? `Web search · ${truncate(query, 80)}` : 'Web search', input: query }
    }
    case 'collab_tool_call': {
      const tool = asText(item.tool)
      return { name: 'collab_tool_call', category: 'agent', title: tool ? `Subagents · ${truncate(tool, 80)}` : 'Subagents', input: asText(item.prompt), status: asText(item.status) }
    }
  }
}

export function parseCodexRecord(raw: unknown, state: CodexState, line: number): TheatreEvent[] {
  const record = asRecord(raw)
  if (!record) return []

  const event = (payload: EventPayload, index = 0): TheatreEvent => ({
    id: `${state.source}:${line}:${index}`,
    // The JSON stream has no wall-clock timestamp. Replay uses file order.
    ts: line,
    session: state.session,
    agent: 'main',
    ...payload,
  })

  if (record.type === 'thread.started') {
    const session = asText(record.thread_id)
    if (session) {
      state.session = session
      state.segment++
      state.started.clear()
      state.completed.clear()
      state.reportedUsage = false
    }
    return []
  }

  if (record.type === 'turn.completed') {
    // A single exec invocation reports one aggregate at completion, without a
    // baseline for any earlier invocation of the same thread.
    if (state.reportedUsage) return []
    const usage = asRecord(record.usage)
    const normalized = usage && normalizeUsage(usage)
    if (!normalized) return []
    state.reportedUsage = true
    return [event(normalized)]
  }

  const completed = record.type === 'item.completed'
  if (!completed && record.type !== 'item.started') return []
  const item = asRecord(record.item)
  const id = asText(item?.id)
  if (!item || !id || state.completed.has(id)) return []

  if (item.type === 'agent_message' || item.type === 'reasoning') {
    const text = asText(item.text)
    if (!completed || !text.trim()) return []
    state.completed.add(id)
    return item.type === 'reasoning' ? [event({ kind: 'thinking' })] : [event({ kind: 'text', text: truncate(text, 4000) })]
  }

  const tool = toolFromItem(item)
  if (!tool) return []
  const toolId = `${state.source}:${state.segment}:${id}`
  const events: TheatreEvent[] = []
  if (!state.started.has(id)) {
    state.started.add(id)
    events.push(event({
      kind: 'tool_call',
      toolId,
      tool: tool.name,
      category: tool.category,
      title: tool.title,
      input: truncate(tool.input, 1200),
    }))
  }
  if (completed) {
    state.completed.add(id)
    const output = tool.output ?? ''
    events.push(event({
      kind: 'tool_result',
      toolId,
      ok: tool.status !== 'failed' && tool.status !== 'declined',
      size: output.length,
      preview: truncate(output || (tool.status === 'declined' ? 'Call declined' : ''), 600),
    }, 1))
  }
  return events
}
