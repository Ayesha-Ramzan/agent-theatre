import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  codexRolloutMetadata,
  geminiSessionMetadata,
  newCodexRolloutState,
  parseCodexRolloutLine,
  parseGeminiSession,
} from '../server/providerParsers.js'

const at = '2026-10-06T10:20:30.000Z'
const rollout = (type: string, payload: Record<string, unknown>) => JSON.stringify({ timestamp: at, type, payload })
const jsonl = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).join('\n')

test('legacy Codex rollouts show one message per role and use changes in reported tokens', () => {
  const header = rollout('session_meta', { id: 'codex-id', cwd: '/synthetic/repo' })
  const responseMessage = (role: string, message: string) =>
    rollout('response_item', { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text: message }] })
  const tokens = (total: number, cached: number, output: number) => rollout('event_msg', {
    type: 'token_count',
    info: { total_token_usage: { input_tokens: total, cached_input_tokens: cached, output_tokens: output } },
  })
  const rows = [
    header,
    rollout('turn_context', { model: 'fixture-model' }),
    responseMessage('user', 'Read the docs'),
    rollout('event_msg', { type: 'user_message', message: 'Read the docs' }),
    rollout('response_item', { type: 'function_call', name: 'exec_command', call_id: 'call-a', arguments: '{"cmd":"wc -l README.md"}' }),
    rollout('response_item', { type: 'function_call_output', call_id: 'call-a', output: 'Process exited with code 2\n' + 'x'.repeat(800) }),
    tokens(30, 10, 5),
    tokens(30, 10, 5),
    rollout('token_usage_record', { response_id: 'duplicate', usage: { input_tokens: 30, cached_input_tokens: 10, output_tokens: 5 } }),
    tokens(50, 18, 7),
    rollout('event_msg', { type: 'agent_message', message: 'Reviewed.' }),
    responseMessage('assistant', 'Reviewed.'),
    rollout('event_msg', { type: 'task_complete', duration_ms: 1500 }),
    'incomplete {',
  ]
  assert.deepEqual(codexRolloutMetadata(rows.join('\n')), { id: 'codex-id', project: '/synthetic/repo', title: undefined })
  const state = newCodexRolloutState()
  const events = rows.flatMap((line) => parseCodexRolloutLine(line, 'codex-id', state))
  assert.deepEqual(events.map(({ kind }) => kind), ['prompt', 'tool_call', 'tool_result', 'usage', 'usage', 'text', 'turn_end'])
  assert.equal(events[0].ts, Date.parse(at))
  assert.equal(new Set(events.map(({ id }) => id)).size, events.length)
  const call = events[1]
  const result = events[2]
  assert.ok(call.kind === 'tool_call' && result.kind === 'tool_result')
  assert.equal(call.category, 'terminal')
  assert.equal(call.toolId, result.toolId)
  assert.equal(result.ok, false)
  assert.equal(result.preview.length, 600)
  assert.ok(result.size > result.preview.length)
  assert.deepEqual(events.flatMap((event) => event.kind === 'usage' ? [[event.input, event.cacheRead, event.output, event.model]] : []), [
    [20, 10, 5, 'fixture-model'],
    [12, 8, 2, 'fixture-model'],
  ])
})

test('paginated Codex rollouts use completed protocol items in place of model-facing copies', () => {
  const completed = (item: Record<string, unknown>) => rollout('event_msg', { type: 'item_completed', thread_id: 'codex-paginated', item })
  const rows = [
    rollout('session_meta', { id: 'codex-paginated', history_mode: 'paginated' }),
    completed({ type: 'UserMessage', id: 'user-a', content: [{ type: 'text', text: 'Check the files' }] }),
    rollout('response_item', { type: 'function_call', name: 'exec_command', call_id: 'call-inner', arguments: '{}' }),
    completed({ type: 'CommandExecution', id: 'command-a', command: ['ls'], status: 'completed', exit_code: 0, aggregated_output: 'README.md' }),
    completed({ type: 'AgentMessage', id: 'agent-a', content: [{ type: 'Text', text: 'One file.' }] }),
  ]
  const state = newCodexRolloutState()
  const events = rows.flatMap((line) => parseCodexRolloutLine(line, 'codex-paginated', state))
  assert.deepEqual(events.map(({ kind }) => kind), ['prompt', 'tool_call', 'tool_result', 'text'])
  assert.equal(events[0].kind === 'prompt' && events[0].text, 'Check the files')
  assert.equal(events[3].kind === 'text' && events[3].text, 'One file.')
})

test('Gemini JSONL reconciles replacements, tool patches, checkpoints, rewinds and order', () => {
  const meta = { sessionId: 'gemini-id', projectHash: 'example', startTime: at, directories: ['/synthetic/project'], summary: 'Review notes' }
  const message = (id: string, type: string, content: unknown) => ({ id, type, timestamp: at, content })
  const user = message('user-a', 'user', [{ text: 'Read ' }, { text: 'the docs' }])
  const tool = { id: 'tool-1', name: 'read_file', args: { file_path: 'README.md' }, status: 'success', timestamp: at, result: 'old output' }
  const model = {
    ...message('model-a', 'gemini', 'Initial text'),
    thoughts: [{ subject: 'A summary' }],
    toolCalls: [tool],
    tokens: { input: 60, cached: 20, tool: 2, output: 5, thoughts: 3 },
    model: 'fixture-model',
  }
  const prefix = [meta, { $set: { messages: [user, model] } }, { ...model, content: 'New answer' }]
  const tail = [
    message('trash', 'user', 'This will rewind'),
    message('dropped', 'gemini', 'Discard this too'),
    { $rewindTo: 'trash' },
    message('user-b', 'user', 'Final question'),
    { $patch: { updates: [{ id: 'model-a', toolCalls: [{ id: 'tool-1', result: 'new output' }] }], orderIds: ['user-b', 'model-a'] } },
  ]
  const input = jsonl([...prefix, ...tail]) + '\nincomplete {'
  assert.deepEqual(geminiSessionMetadata(input), { id: 'gemini-id', project: '/synthetic/project', title: 'Review notes' })
  const events = parseGeminiSession(input, 'gemini-id')
  assert.deepEqual(events.map(({ kind }) => kind), ['prompt', 'prompt', 'thinking', 'text', 'tool_call', 'tool_result', 'usage'])
  assert.deepEqual(events.flatMap((event) => event.kind === 'prompt' || event.kind === 'text' ? [event.text] : []), ['Read the docs', 'Final question', 'New answer'])
  const result = events[5]
  const usage = events[6]
  assert.ok(result.kind === 'tool_result' && usage.kind === 'usage')
  assert.equal(result.preview, 'new output')
  assert.deepEqual([usage.input, usage.cacheRead, usage.cacheWrite, usage.output], [42, 20, 0, 8])
  const oldCall = parseGeminiSession(jsonl(prefix), 'gemini-id').find(({ kind }) => kind === 'tool_call')
  assert.equal(oldCall?.id, events[4].id)
})

test('Gemini recognizes pretty-printed legacy sessions and does not emit an active result', () => {
  const record = {
    sessionId: 'legacy-gemini',
    projectHash: 'hash',
    messages: [{
      id: 'one', timestamp: at, type: 'gemini', content: [{ thought: true, text: 'private thought' }, { text: 'Visible' }],
      toolCalls: [{ id: 'call', name: 'run_shell_command', status: 'executing', timestamp: at }],
    }],
  }
  const input = JSON.stringify(record, null, 2)
  assert.equal(geminiSessionMetadata(input)?.id, 'legacy-gemini')
  const events = parseGeminiSession(input, 'legacy-gemini')
  assert.deepEqual(events.map(({ kind }) => kind), ['text', 'tool_call'])
  assert.ok(events[0].kind === 'text' && events[0].text === 'Visible')
  assert.ok(events[1].kind === 'tool_call' && events[1].category === 'terminal')
  assert.deepEqual(parseGeminiSession(JSON.stringify({ messages: record.messages }), 'unknown'), [])
})
