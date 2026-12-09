import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TheatreEvent } from '../shared/events.js'
import { diffLines, diffRuns, firstError, historyBefore, metrics, rerunPrompt, toSteps } from '../shared/runDebug.js'

let n = 0
type Payload = TheatreEvent extends infer T ? T extends TheatreEvent ? Omit<T, 'id' | 'ts' | 'session' | 'agent'> : never : never
const ev = (payload: Payload, extra: Partial<TheatreEvent> = {}): TheatreEvent =>
  ({ id: `e${n}`, ts: 1000 + n++ * 100, session: 's', agent: 'main', ...payload, ...extra }) as TheatreEvent

function run(prompt: string, readOk: boolean, answer: string) {
  return [
    ev({ kind: 'prompt', text: prompt }),
    ev({ kind: 'thinking', ms: 1200 }, { responseId: 'r1' }),
    ev({ kind: 'tool_call', toolId: 't1', tool: 'Read', category: 'read', title: 'Read src/a.ts', input: '{"file_path":"src/a.ts"}', path: 'src/a.ts' }, { responseId: 'r1' }),
    ev({ kind: 'usage', input: 100, cacheRead: 50, cacheWrite: 0, output: 20 }, { responseId: 'r1' }),
    ev({ kind: 'tool_result', toolId: 't1', ok: readOk, size: 10, preview: readOk ? 'export const a = 1' : 'ENOENT' }),
    ev({ kind: 'tool_call', toolId: 't2', tool: 'Edit', category: 'write', title: 'Edit src/a.ts', input: '{}', path: 'src/a.ts' }),
    ev({ kind: 'tool_result', toolId: 't2', ok: true, size: 2, preview: 'ok' }),
    ev({ kind: 'text', text: answer }),
    ev({ kind: 'turn_end', ms: 4000 }),
  ]
}

test('steps merge tool results, attach usage and keep prompts editable', () => {
  const steps = toSteps(run('Fix the bug', true, 'Done.\nAll good.'))
  assert.deepEqual(steps.map((s) => s.kind), ['prompt', 'thinking', 'tool', 'tool', 'answer', 'turn_end'])
  const read = steps[2]
  assert.equal(read.ok, true)
  assert.equal(read.output, 'export const a = 1')
  assert.equal(read.pending, false)
  assert.ok(read.endTs > read.ts)
  // usage with responseId r1 lands on the first step of that response (thinking)
  assert.equal(steps[1].tokensIn, 150)
  assert.equal(steps[1].tokensOut, 20)
  assert.equal(steps[0].editable, true)
  assert.equal(steps[2].editable, false)
})

test('a call without a result stays pending and a stray result still shows', () => {
  const steps = toSteps([
    ev({ kind: 'tool_call', toolId: 'x', tool: 'Bash', category: 'terminal', title: '$ ls', input: '{}' }),
    ev({ kind: 'tool_result', toolId: 'unknown', ok: false, size: 1, preview: 'boom' }),
  ])
  assert.equal(steps[0].pending, true)
  assert.equal(steps[1].title, 'Tool result')
  assert.equal(steps[1].ok, false)
})

test('metrics and first error describe the run up to a cursor', () => {
  const steps = toSteps(run('Fix', false, 'Could not read the file.'))
  assert.equal(firstError(steps), 2)
  const all = metrics(steps)
  assert.equal(all.toolCalls, 2)
  assert.equal(all.errors, 1)
  assert.deepEqual(all.files, ['src/a.ts'])
  assert.equal(all.answer, 'Could not read the file.')
  assert.equal(all.tokensIn, 150)
  assert.ok(all.durationMs > 0)
  const early = metrics(steps, 2)
  assert.equal(early.toolCalls, 0)
  assert.equal(early.errors, 0)
  assert.equal(firstError(toSteps(run('Fix', true, 'ok'))), -1)
})

test('history and re-run prompt replay earlier turns only', () => {
  const events = [...run('First task', true, 'First answer'), ...run('Second task', true, 'Second answer')]
  const steps = toSteps(events)
  const second = steps.findIndex((s) => s.kind === 'prompt' && s.detail === 'Second task')
  const history = historyBefore(steps, second)
  assert.deepEqual(history, [{ prompt: 'First task', answer: 'First answer' }])
  assert.equal(rerunPrompt('Edited', []), 'Edited')
  const prompt = rerunPrompt('Edited second task', history)
  assert.match(prompt, /\[Turn 1\] User: First task/)
  assert.match(prompt, /You answered: First answer/)
  assert.ok(prompt.endsWith('Edited second task'))
})

test('diff aligns runs and marks same, changed and added steps', () => {
  const a = run('Fix the bug', true, 'Done.\nAll good.')
  const b = [
    ...run('Fix the bug carefully', true, 'Done.\nTests pass.'),
  ]
  b.splice(6, 0, ev({ kind: 'tool_call', toolId: 't3', tool: 'Bash', category: 'terminal', title: '$ npm test', input: '{}' }), ev({ kind: 'tool_result', toolId: 't3', ok: true, size: 4, preview: 'pass' }))
  const diff = diffRuns(a, b)
  const statuses = diff.rows.map((r) => `${r.status}:${(r.a ?? r.b)!.kind}`)
  assert.deepEqual(statuses, ['changed:prompt', 'same:tool', 'same:tool', 'onlyB:tool', 'changed:answer'])
  assert.equal(diff.divergedAt, 0)
  assert.equal(diff.b.toolCalls, 3)
  assert.deepEqual(diff.answer, [
    { op: 'same', text: 'Done.' },
    { op: 'del', text: 'All good.' },
    { op: 'add', text: 'Tests pass.' },
  ])
})

test('identical runs have no divergence and an adjacent remove/add pair becomes one change', () => {
  const same = diffRuns(run('x', true, 'y'), run('x', true, 'y'))
  assert.equal(same.divergedAt, -1)
  assert.ok(same.rows.every((r) => r.status === 'same'))
  const a = [ev({ kind: 'tool_call', toolId: 'a', tool: 'Read', category: 'read', title: 'Read a', input: '' })]
  const b = [ev({ kind: 'tool_call', toolId: 'b', tool: 'Grep', category: 'read', title: 'Search', input: '' })]
  const rows = diffRuns(a, b).rows
  assert.deepEqual(rows.map((r) => r.status), ['changed'])
  assert.equal(rows[0].a?.tool, 'Read')
  assert.equal(rows[0].b?.tool, 'Grep')
  assert.deepEqual(diffLines('', 'a'), [{ op: 'add', text: 'a' }])
})

test('edited files are found from the tool input when the event has no path', () => {
  const steps = toSteps([ev({ kind: 'tool_call', toolId: 'w', tool: 'Write', category: 'write', title: 'Write a', input: '{\n "file_path": "src/new.ts",\n "content": "x"\n}' })])
  assert.deepEqual(metrics(steps).files, ['src/new.ts'])
})
