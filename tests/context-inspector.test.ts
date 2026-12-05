import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newState, parseLine } from '../server/parser.js'
import type { TheatreEvent } from '../shared/events.js'
import { StepBuilder, eventItem } from '../web/src/arch/logAdapter.js'
import { collectContext } from '../web/src/contextInspector.js'
import { getModelKnowledge } from '../web/src/modelKnowledge.js'

function readRecord() {
  const file = '/synthetic/project/src/example.ts'
  const line = JSON.stringify({
    type: 'assistant',
    uuid: 'a',
    timestamp: '2026-01-01T01:00:00Z',
    message: {
      id: 'response-a',
      model: 'claude-sonnet-4-6',
      content: [{ type: 'tool_use', id: 'read-a', name: 'Read', input: { extra: 'x'.repeat(1300), file_path: file } }],
      usage: { input_tokens: 11, cache_read_input_tokens: 30, output_tokens: 9 },
    },
  })
  return { file, line }
}

test('Claude parser preserves paths and response timing, and reports only present counters', () => {
  const { file, line } = readRecord()
  const [call, usage] = parseLine(line, 'synthetic', 'main', newState())
  assert.ok(call.kind === 'tool_call' && usage.kind === 'usage')
  assert.equal(call.path, file)
  assert.ok(!call.input.includes(file), 'the path is independently preserved when input is truncated')
  assert.equal(usage.responseId, call.responseId)
  assert.equal(usage.recordedAt, Date.parse('2026-01-01T01:00:00Z'))
  const { request } = collectContext([call, usage], 2, 'main', undefined)
  assert.deepEqual(request?.counts, { input: 11, cacheRead: 30, output: 9 })
  assert.equal(request?.inputTotal, undefined)
})

test('inspecting an earlier request includes preceding file content and excludes its own and future replies', () => {
  const { file, line } = readRecord()
  const state = newState()
  const first = parseLine(line, 'synthetic', 'main', state)
  const base = { session: 'synthetic', agent: 'main', ts: 2 }
  const events: TheatreEvent[] = [
    ...first,
    { ...base, id: 'read', kind: 'tool_result', toolId: 'read-a', ok: true, size: 17, preview: 'Actual file text' },
    { ...base, id: 'answer', responseId: 'response-b', kind: 'text', text: 'This request output' },
    { ...base, id: 'usage', responseId: 'response-b', kind: 'usage', input: 10, cacheRead: 60, cacheWrite: 5, output: 8 },
    { ...base, id: 'future', kind: 'prompt', text: 'Later prompt' },
  ]
  const snapshot = collectContext(events, events.length, 'main', 4)
  assert.equal(snapshot.request?.inputTotal, 75)
  assert.equal(snapshot.request?.previousInput, 'Read src/example.ts returned a result')
  assert.deepEqual(snapshot.sources.map(({ path, preview }) => [path, preview]), [[file, 'Actual file text']])
  const builder = new StepBuilder()
  for (const event of events) builder.feed(eventItem(event))
  assert.equal(builder.steps.find((step) => step.title === 'Assistant reply')?.contextCursor, 5)
  assert.deepEqual(builder.contextEvents, events)
})

test('helper output and context are scoped to the selected agent and compaction has no future usage', () => {
  const base = { session: 'synthetic', agent: 'main', ts: 1 }
  const events: TheatreEvent[] = [
    { ...base, id: 'main-before', kind: 'usage', input: 3, cacheRead: 90, cacheWrite: 7, output: 12 },
    { ...base, id: 'start', agent: 'helper-1', kind: 'subagent_start', label: 'Docs scout' },
    { ...base, id: 'helper', agent: 'helper-1', kind: 'text', text: 'Private helper context' },
    { ...base, id: 'call', kind: 'tool_call', toolId: 'task', category: 'agent', tool: 'Agent', title: 'Scout the docs', input: '{}' },
    { ...base, id: 'result', kind: 'tool_result', toolId: 'task', ok: true, size: 21, preview: 'Summary sent to main' },
    { ...base, id: 'compact', kind: 'compact' },
    { ...base, id: 'main-after', kind: 'usage', input: 5, cacheRead: 10, cacheWrite: 5, output: 1 },
  ]
  assert.deepEqual(collectContext(events, 5, 'main', undefined).sources.map((entry) => entry.preview), ['Summary sent to main'])
  const helper = collectContext(events, 6, 'helper-1', undefined)
  assert.deepEqual(helper.agents[1], ['helper-1', 'Docs scout'])
  assert.equal(helper.sources[0]?.preview, 'Private helper context')
  assert.deepEqual(collectContext(events, 6, 'main', undefined).compaction, { before: 100 })
  assert.deepEqual(collectContext(events, 7, 'main', undefined).compaction, { before: 100, after: 20 })
})

test('model knowledge matches identified versions without guessing an unversioned model cutoff', () => {
  assert.equal(getModelKnowledge('claude-sonnet-4-6')?.knowledge, 'Aug 2025')
  assert.equal(getModelKnowledge('claude-haiku-4-5-20251001')?.training, 'Jul 2025')
  assert.equal(getModelKnowledge('claude-sonnet'), undefined)
})
