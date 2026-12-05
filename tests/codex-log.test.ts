import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isCodexRecord, newCodexState, parseCodexRecord } from '../web/src/arch/codexLog.js'

const item = (type: string, fields: Record<string, unknown>) => ({ type, item: fields })

test('Codex command lifecycle uses one call and result in file order with bounded output', () => {
  const state = newCodexState('file-one')
  const command = { id: 'item_0', type: 'command_execution', command: 'printf example' }
  const output = 'x'.repeat(900)
  const finished = item('item.completed', { ...command, status: 'completed', exit_code: 2, aggregated_output: output })
  const rows = [
    { type: 'thread.started', thread_id: 'example-thread' },
    { type: 'turn.started' },
    item('item.started', { ...command, status: 'in_progress' }),
    item('item.updated', { ...command, aggregated_output: 'draft' }),
    finished,
    finished,
    item('item.completed', { id: 'item_1', type: 'agent_message', text: 'Here is the result.' }),
  ]
  const events = rows.flatMap((row, index) => parseCodexRecord(row, state, index + 1))
  assert.deepEqual(events.map(({ kind, ts }) => [kind, ts]), [['tool_call', 3], ['tool_result', 5], ['text', 7]])
  const [call, result, message] = events
  assert.equal(call.session, 'example-thread')
  assert.ok(call.kind === 'tool_call' && result.kind === 'tool_result' && message.kind === 'text')
  assert.equal(call.category, 'terminal')
  assert.equal(call.toolId, result.toolId)
  assert.equal(result.ok, false)
  assert.equal(result.size, 900)
  assert.equal(result.preview.length, 600)
  assert.equal(message.text, 'Here is the result.')
})

test('Codex usage removes overlapping cache counts and reports once per invocation', () => {
  const state = newCodexState()
  const usage = (input: number, output: number) => ({
    type: 'turn.completed',
    usage: { input_tokens: input, cached_input_tokens: 60, cache_write_input_tokens: 10, output_tokens: output, reasoning_output_tokens: 4 },
  })
  const thread = parseCodexRecord({ type: 'thread.started', thread_id: 'example-thread' }, state, 1)
  assert.deepEqual(thread, [])
  const [first] = parseCodexRecord(usage(100, 12), state, 2)
  assert.ok(first.kind === 'usage')
  assert.deepEqual([first.input, first.cacheRead, first.cacheWrite, first.output], [30, 60, 10, 12])
  assert.deepEqual(parseCodexRecord(usage(100, 12), state, 3), [])
  parseCodexRecord({ type: 'thread.started', thread_id: 'example-thread' }, state, 4)
  const [next] = parseCodexRecord({
    type: 'turn.completed',
    usage: { input_tokens: 115, cached_input_tokens: 70, output_tokens: 18 },
  }, state, 5)
  assert.ok(next.kind === 'usage')
  assert.deepEqual([next.input, next.cacheRead, next.cacheWrite, next.output], [45, 70, 0, 18])
  assert.deepEqual(parseCodexRecord(usage(100, 12), state, 6), [])
  assert.deepEqual(parseCodexRecord(usage(115, 18), state, 7), [])
})

test('Codex skips malformed records and represents tools reported only at completion', () => {
  const state = newCodexState('file-three')
  assert.equal(isCodexRecord(null), false)
  assert.equal(isCodexRecord({ type: 'assistant' }), false)
  assert.equal(isCodexRecord({ type: 'error', message: 'Unknown provenance' }), false)
  assert.equal(isCodexRecord({ type: 'item.completed' }), false)
  assert.equal(isCodexRecord({ type: 'turn.completed' }), false)
  assert.equal(isCodexRecord(item('item.completed', { id: 'message', type: 'agent_message' })), true)
  assert.deepEqual(parseCodexRecord({ type: 'item.completed', item: null }, state, 1), [])
  assert.deepEqual(parseCodexRecord(item('item.completed', { id: 'missing-type' }), state, 2), [])
  const [call, result] = parseCodexRecord(item('item.completed', {
    id: 'change',
    type: 'file_change',
    changes: [null, { path: 'README.md', kind: 'update' }],
    status: 'failed',
  }), state, 3)
  assert.ok(call.kind === 'tool_call' && result.kind === 'tool_result')
  assert.equal(call.category, 'write')
  assert.equal(call.input, 'README.md')
  assert.equal(call.toolId, result.toolId)
  assert.equal(result.ok, false)
  const [reasoning] = parseCodexRecord(item('item.completed', {
    id: 'thought', type: 'reasoning', text: 'A summary from the log.',
  }), state, 4)
  assert.equal(reasoning.kind, 'thinking')
  assert.equal('text' in reasoning, false)
})
