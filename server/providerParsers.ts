import type { TheatreEvent, ToolCategory } from '../shared/events.js'
import { categorize } from './parser.js'

type RecordValue = Record<string, unknown>
type EventPayload<T extends TheatreEvent = TheatreEvent> =
  T extends TheatreEvent ? Omit<T, 'id' | 'ts' | 'session' | 'agent'> : never
type UsageTotals = { input: number; cacheRead: number; cacheWrite: number; output: number }

export interface ProviderMetadata {
  id: string
  project?: string
  title?: string
}

function record(value: unknown): RecordValue | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as RecordValue
}

function decode(line: string): RecordValue | undefined {
  try {
    return record(JSON.parse(line))
  } catch {
    return undefined
  }
}

const text = (value: unknown): string => typeof value === 'string' ? value : ''
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
const tokenCount = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0

function short(value: string, length: number): string {
  return value.length > length ? value.slice(0, length - 1) + '…' : value
}

function timestamp(value: unknown, fallback = 0): number {
  const parsed = Date.parse(text(value))
  return Number.isFinite(parsed) ? parsed : fallback
}

function parts(value: unknown, limit = 4000): string {
  if (typeof value === 'string') return short(value, limit)
  const values = Array.isArray(value) ? value : [value]
  let result = ''
  for (const part of values) {
    const item = record(part)
    const fragment = item?.thought === true ? '' : text(item?.text) || text(part)
    result += fragment.slice(0, limit - result.length + 1)
    if (result.length > limit) break
  }
  return short(result, limit)
}

function boundedJson(value: unknown, limit: number, depth = 0): unknown {
  if (typeof value === 'string') return short(value, limit)
  if (!value || typeof value !== 'object') return value
  if (depth >= 4) return '…'
  if (Array.isArray(value)) return value.slice(0, 8).map((item) => boundedJson(item, limit, depth + 1))
  const entries = Object.entries(value).slice(0, 8)
  return Object.fromEntries(entries.map(([key, item]) => [short(key, 100), boundedJson(item, limit, depth + 1)]))
}

function preview(value: unknown, limit: number): string {
  if (typeof value === 'string') return short(value, limit)
  if (value == null) return ''
  return short(JSON.stringify(boundedJson(value, limit)) ?? '', limit)
}

function emit(session: string, id: string, ts: number, payload: EventPayload): TheatreEvent {
  return { id, ts, session, agent: 'main', ...payload }
}

const toolAliases = new Map<string, ToolCategory>([
  ['shell_command', 'terminal'], ['run_shell_command', 'terminal'], ['exec_command', 'terminal'],
  ['write_stdin', 'terminal'], ['command_execution', 'terminal'],
  ['read_file', 'read'], ['read_many_files', 'read'], ['list_directory', 'read'],
  ['glob', 'read'], ['grep_search', 'read'], ['write_file', 'write'], ['replace', 'write'],
  ['apply_patch', 'write'], ['file_change', 'write'], ['google_web_search', 'web'],
  ['web_search', 'web'], ['web_fetch', 'web'], ['activate_skill', 'skill'],
  ['spawn_agent', 'agent'], ['collab_tool_call', 'agent'],
])

function toolCall(toolId: string, name: string, input: unknown, label?: string): EventPayload {
  const args = record(input) ?? (typeof input === 'string' ? decode(input) : undefined)
  const target = text(args?.file_path) || text(args?.path) || text(args?.command) || text(args?.cmd)
  return {
    kind: 'tool_call',
    toolId,
    tool: short(name, 180),
    category: toolAliases.get(name) ?? categorize(name),
    title: short(label || (target ? `${name} · ${target}` : name), 120),
    input: preview(input, 1200),
  }
}

function toolResult(toolId: string, value: unknown, ok: boolean): EventPayload {
  const result = preview(value, 600)
  return { kind: 'tool_result', toolId, ok, size: typeof value === 'string' ? value.length : result.length, preview: result }
}

export interface CodexRolloutState {
  line: number
  time: number
  paginated: boolean
  totals?: UsageTotals
  model?: string
}

export function newCodexRolloutState(): CodexRolloutState {
  return { line: 0, time: 0, paginated: false }
}

export function codexRolloutMetadata(input: string): ProviderMetadata | undefined {
  const [first] = input.split('\n', 1)
  const row = decode(first)
  const payload = record(row?.payload)
  const id = text(payload?.id) || text(payload?.session_id)
  if (row?.type !== 'session_meta' || !id) return
  return {
    id,
    project: text(payload?.cwd) || undefined,
    title: short(text(payload?.thread_name) || text(payload?.title), 120) || undefined,
  }
}

function codexUsage(info: unknown, state: CodexRolloutState): EventPayload[] {
  const total = record(record(info)?.total_token_usage)
  if (!total || typeof total.input_tokens !== 'number' || typeof total.output_tokens !== 'number') return []
  const input = tokenCount(total.input_tokens)
  const cacheRead = Math.min(input, tokenCount(total.cached_input_tokens))
  const cacheWrite = Math.min(input - cacheRead, tokenCount(total.cache_write_input_tokens))
  const next = { input: input - cacheRead - cacheWrite, cacheRead, cacheWrite, output: tokenCount(total.output_tokens) }
  const previous = state.totals
  if (previous && Object.keys(next).some((key) => next[key as keyof UsageTotals] < previous[key as keyof UsageTotals])) return []
  state.totals = next
  const delta = previous ? {
    input: next.input - previous.input,
    cacheRead: next.cacheRead - previous.cacheRead,
    cacheWrite: next.cacheWrite - previous.cacheWrite,
    output: next.output - previous.output,
  } : next
  if (!delta.input && !delta.cacheRead && !delta.cacheWrite && !delta.output) return []
  return [{ kind: 'usage', ...delta, model: state.model }]
}

function codexCompletedItem(raw: unknown): EventPayload[] {
  const item = record(raw)
  if (!item) return []
  const id = text(item.id)
  switch (item.type) {
    case 'UserMessage':
    case 'userMessage': {
      const content = parts(item.content, 2000)
      return content ? [{ kind: 'prompt', text: content }] : []
    }
    case 'AgentMessage':
    case 'agentMessage': {
      const content = parts(item.content)
      return content ? [{ kind: 'text', text: content }] : []
    }
    case 'Reasoning':
    case 'reasoning':
      return [{ kind: 'thinking' }]
    case 'CommandExecution':
    case 'commandExecution': {
      if (!id) return []
      const command = typeof item.command === 'string' ? item.command : list(item.command).filter((x) => typeof x === 'string').join(' ')
      const ok = item.status === 'completed' && (item.exit_code == null || item.exit_code === 0)
      return [toolCall(id, 'command_execution', command, command ? `$ ${command}` : undefined), toolResult(id, item.aggregated_output, ok)]
    }
    case 'McpToolCall':
    case 'mcpToolCall':
      return id ? [
        toolCall(id, `mcp__${text(item.server)}__${text(item.tool)}`, item.arguments),
        toolResult(id, item.result ?? item.error, item.status === 'completed'),
      ] : []
    case 'FileChange':
    case 'fileChange':
      return id ? [toolCall(id, 'file_change', item.changes), toolResult(id, '', item.status === 'completed')] : []
    case 'WebSearch':
    case 'webSearch':
      return id ? [toolCall(id, 'web_search', item.query), toolResult(id, '', true)] : []
    default:
      return []
  }
}

function codexPayload(row: RecordValue, payload: RecordValue, state: CodexRolloutState): EventPayload[] {
  // The canonical family differs by rollout mode. Reading model-facing
  // response messages too would show the same prompt and answer twice.
  switch (row.type) {
    case 'session_meta':
      state.paginated = payload.history_mode === 'paginated'
      return []
    case 'turn_context':
      state.model = text(payload.model) || undefined
      return []
    case 'compacted':
      return [{ kind: 'compact' }]
    case 'event_msg': {
      if (payload.type === 'token_count') return codexUsage(payload.info, state)
      if (payload.type === 'task_complete' && typeof payload.duration_ms === 'number' && Number.isFinite(payload.duration_ms) && payload.duration_ms >= 0) {
        return [{ kind: 'turn_end', ms: payload.duration_ms }]
      }
      if (payload.type === 'turn_aborted' && payload.reason === 'interrupted') return [{ kind: 'interrupt' }]
      if (state.paginated) return payload.type === 'item_completed' ? codexCompletedItem(payload.item) : []
      const message = text(payload.message)
      if (message && payload.type === 'user_message') return [{ kind: 'prompt', text: short(message, 2000) }]
      if (message && payload.type === 'agent_message') return [{ kind: 'text', text: short(message, 4000) }]
      return []
    }
    case 'response_item': {
      if (state.paginated) return []
      if (payload.type === 'reasoning') return [{ kind: 'thinking' }]
      const id = text(payload.call_id)
      if (!id) return []
      if (payload.type === 'function_call' || payload.type === 'custom_tool_call') {
        const name = text(payload.name)
        return name ? [toolCall(id, name, payload.arguments ?? payload.input)] : []
      }
      if (payload.type === 'function_call_output' || payload.type === 'custom_tool_call_output') {
        const output = payload.output
        const exitCode = text(output).match(/(?:^|\n)Process exited with code (-?\d+)(?:\n|$)/)?.[1]
        return [toolResult(id, output, record(output)?.success !== false && (exitCode == null || Number(exitCode) === 0))]
      }
      return []
    }
    default:
      return []
  }
}

export function parseCodexRolloutLine(line: string, session: string, state: CodexRolloutState): TheatreEvent[] {
  state.line++
  const row = decode(line)
  const payload = record(row?.payload)
  if (!row || !payload) return []
  state.time = timestamp(row.timestamp, state.time)
  return codexPayload(row, payload, state).map((event, index) => emit(session, `codex:${state.line}:${index}`, state.time, event))
}

function geminiMeta(meta: RecordValue): ProviderMetadata | undefined {
  const id = text(meta.sessionId)
  if (!id) return
  return {
    id,
    project: list(meta.directories).find((entry): entry is string => typeof entry === 'string' && entry.length > 0),
    title: short(text(meta.summary), 120) || undefined,
  }
}

export function geminiSessionMetadata(input: string): ProviderMetadata | undefined {
  const [first] = input.split('\n', 1)
  const meta = decode(first) ?? decode(input)
  return meta && geminiMeta(meta)
}

function putMessage(messages: Map<string, RecordValue>, raw: unknown) {
  const message = record(raw)
  const id = text(message?.id)
  if (message && id && typeof message.type === 'string') messages.set(id, message)
}

function applyGeminiPatch(messages: Map<string, RecordValue>, patch: RecordValue) {
  const updates = list(patch.updates).map(record).filter((item) => item !== undefined)
  for (const update of [patch, ...updates]) {
    const message = messages.get(text(update.id))
    if (!message) continue
    if ('content' in update) message.content = update.content
    const toolPatches = new Map(list(update.toolCalls).map((raw) => {
      const change = record(raw)
      return [text(change?.id), change] as const
    }))
    for (const raw of list(message.toolCalls)) {
      const tool = record(raw)
      const change = toolPatches.get(text(tool?.id))
      if (tool && change && 'result' in change) tool.result = change.result
    }
  }
  for (const id of list(patch.removeIds)) if (typeof id === 'string') messages.delete(id)
  const ordered = new Map<string, RecordValue>()
  for (const id of list(patch.orderIds)) {
    if (typeof id !== 'string') continue
    const message = messages.get(id)
    if (!message) continue
    ordered.set(id, message)
    messages.delete(id)
  }
  for (const [id, message] of ordered) messages.set(id, message)
}

function geminiSnapshot(input: string): Map<string, RecordValue> {
  const messages = new Map<string, RecordValue>()
  const whole = decode(input)
  if (whole) {
    if (geminiMeta(whole)) for (const message of list(whole.messages)) putMessage(messages, message)
    return messages
  }
  let recognized = false
  for (const line of input.split('\n')) {
    const row = decode(line)
    if (!row) continue
    if (geminiMeta(row)) {
      recognized = true
      for (const message of list(row.messages)) putMessage(messages, message)
    } else if (recognized) {
      const rewind = text(row.$rewindTo)
      const patch = record(row.$patch)
      const set = record(row.$set)
      if (rewind) {
        if (!messages.has(rewind)) messages.clear()
        else {
          let remove = false
          for (const id of messages.keys()) {
            if (id === rewind) remove = true
            if (remove) messages.delete(id)
          }
        }
      } else if (patch) applyGeminiPatch(messages, patch)
      else if (Array.isArray(set?.messages)) {
        messages.clear()
        for (const message of set.messages) putMessage(messages, message)
      } else putMessage(messages, row)
    }
  }
  return messages
}

const terminalStatuses = new Set(['success', 'error', 'cancelled'])

export function parseGeminiSession(input: string, session: string): TheatreEvent[] {
  const events: TheatreEvent[] = []
  const tools = new Set<string>()
  let last = 0
  for (const [id, message] of geminiSnapshot(input)) {
    last = timestamp(message.timestamp, last)
    const append = (suffix: string, payload: EventPayload, ts = last) =>
      events.push(emit(session, `gemini:${id}:${suffix}`, ts, payload))
    const content = parts(message.content, message.type === 'user' ? 2000 : 4000)
    if (message.type === 'user') {
      if (content) append('prompt', { kind: 'prompt', text: content })
      continue
    }
    if (message.type !== 'gemini') continue
    if (list(message.thoughts).length) append('thinking', { kind: 'thinking' })
    if (content) append('text', { kind: 'text', text: content })
    for (const raw of list(message.toolCalls)) {
      const tool = record(raw)
      const toolId = text(tool?.id)
      const name = text(tool?.name)
      if (!tool || !toolId || !name || tools.has(toolId)) continue
      tools.add(toolId)
      const ts = timestamp(tool.timestamp, last)
      const status = text(tool.status)
      append(`${toolId}:call`, toolCall(toolId, name, tool.args, text(tool.displayName) || undefined), ts)
      if (terminalStatuses.has(status)) append(`${toolId}:result`, toolResult(toolId, tool.result, status === 'success'), ts)
    }
    const tokens = record(message.tokens)
    if (tokens) {
      const prompt = tokenCount(tokens.input)
      const cacheRead = Math.min(prompt, tokenCount(tokens.cached))
      append('usage', {
        kind: 'usage',
        input: prompt - cacheRead + tokenCount(tokens.tool),
        cacheRead,
        cacheWrite: 0,
        output: tokenCount(tokens.output) + tokenCount(tokens.thoughts),
        model: text(message.model) || undefined,
      })
    }
  }
  return events
}
