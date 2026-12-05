import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseLog } from '../web/src/arch/logAdapter.js'
import { EDGES, NODE_MAP, NODES } from '../web/src/arch/model.js'
import { COMPACT_AT, denySteps, PRESETS, simulate, WINDOW } from '../web/src/arch/scenarios.js'

test('every edge joins two known nodes', () => {
  for (const e of EDGES) assert.ok(NODE_MAP[e.from] && NODE_MAP[e.to], e.id)
})

test('presets and slash commands only use real nodes and edges', () => {
  for (const p of [...PRESETS.map((x) => x.label), '/review', '/compact', '/rewind', 'run the CI pipeline', 'hello']) {
    const steps = simulate(p)
    assert.ok(steps.length > 1, p)
    for (const s of steps) {
      for (const n of s.nodes) assert.ok(NODE_MAP[n], `${p}: ${n}`)
      for (const id of s.edges) assert.ok(EDGES.some((e) => e.id === id), `${p}: ${id}`)
    }
  }
})

test('the three presets plus headless and slash runs reach every node', () => {
  const seen = new Set(
    [...PRESETS.map((x) => x.label), 'run the CI pipeline', 'explain the selected code', '/compact', '/rewind'].flatMap((p) => simulate(p).flatMap((s) => s.nodes)),
  )
  assert.deepEqual(NODES.map((n) => n.id).filter((id) => !seen.has(id)), [])
})

test('the refactor preset crosses 80% and compacts', () => {
  const steps = simulate(PRESETS[2].label)
  const i = steps.findIndex((s) => s.nodes.includes('compactor'))
  assert.ok(i > 0)
  assert.ok(steps[i - 1].tokens > WINDOW * COMPACT_AT)
  assert.ok(steps[i].tokens < steps[i - 1].tokens)
})

test('deny stops the tool and returns an error to the model', () => {
  const steps = simulate(PRESETS[0].label)
  const gate = steps.findIndex((s) => s.gate)
  const denied = denySteps(steps, gate)
  assert.deepEqual(denied[gate + 1].nodes, ['observer'])
  assert.ok(denied.slice(gate + 1).every((s) => !s.nodes.some((n) => ['files', 'bash', 'mcp', 'subagents', 'sandbox'].includes(n))))
  assert.equal(denied.at(-1)!.nodes[0], 'response')
})

test('the sample log parses into the expected stages', () => {
  const text = readFileSync(new URL('../web/public/sample-session.jsonl', import.meta.url), 'utf8')
  const { source, steps, stats } = parseLog([{ name: 'sample-session.jsonl', text }])
  assert.equal(source, 'claude-code')
  assert.equal(stats.bad, 0)
  assert.equal(stats.prompts, 2)
  assert.equal(stats.subagents, 1)
  const seen = new Set(steps.flatMap((s) => s.nodes))
  for (const n of ['prompt', 'claudemd', 'skills', 'api', 'thinking', 'permission', 'files', 'bash', 'mcp', 'subagents', 'posthooks', 'observer', 'compactor', 'checkpoints', 'response'] as const) {
    assert.ok(seen.has(n), n)
  }
  assert.ok(steps.some((s) => s.tokens > 20_000))
})

test('Codex export playback shows recorded actions and aggregate usage in file order', () => {
  const text = readFileSync(new URL('../web/public/sample-codex-session.jsonl', import.meta.url), 'utf8')
  const { source, steps, stats } = parseLog([{ name: 'sample-codex-session.jsonl', text }])
  assert.equal(source, 'codex')
  assert.equal(stats.prompts, 0)
  assert.equal(stats.tools, 1)
  assert.equal(stats.outputTokens, 90)
  assert.equal(steps[0].title, 'Codex turn started')
  assert.equal(steps.at(-1)?.title, 'Codex turn finished')
  assert.equal(steps.at(-1)?.spend.contextRead, 1400)
  assert.equal(steps.at(-1)?.spend.cached, 1100)
  assert.equal(steps.at(-1)?.tokens, 0)
  assert.ok(steps.some((step) => step.nodes.includes('bash')))
  assert.ok(steps.some((step) => step.nodes.includes('observer')))
  assert.ok(!steps.some((step) => step.nodes.includes('permission')))
})

test('combining Codex exports preserves file order and keeps usage reports separate', () => {
  const text = readFileSync(new URL('../web/public/sample-codex-session.jsonl', import.meta.url), 'utf8')
  const resumed = text.replace('1400', '2400').replace('1100', '1800')
  const { source, steps } = parseLog([
    { name: 'original.jsonl', text },
    { name: 'resumed.jsonl', text: resumed },
    {
      name: 'failed.jsonl',
      text: '{"type":"thread.started","thread_id":"failed"}\n{"type":"turn.failed","error":{"message":"Fixture failure"}}\n',
    },
  ])
  assert.equal(source, 'codex')
  assert.deepEqual(steps.filter((step) => step.title === 'Codex turn finished').map((step) => step.spend.contextRead), [1400, 2400])
  assert.ok(steps.filter((step) => step.title === 'Codex turn started').every((step) => step.spend.contextRead === 0))
  assert.equal(steps.at(-1)?.title, 'Codex error')
  assert.equal(steps.at(-1)?.spend.contextRead, 0)
})

test('bad lines are skipped, not fatal', () => {
  const r = parseLog([{ name: 'x.jsonl', text: 'not json\nnull\n{"type":"user","message":{"content":"hi"}}\n' }])
  assert.equal(r.stats.bad, 2)
  assert.equal(r.steps.length, 1)
})

test('malformed Codex-like records do not change a Claude log source', () => {
  const text = '{"type":"item.completed"}\n{"type":"error","message":"generic"}\n{"type":"user","message":{"content":"hi"}}\n'
  const { source, steps } = parseLog([{ name: 'claude.jsonl', text }])
  assert.equal(source, 'claude-code')
  assert.equal(steps.length, 1)
})

test('an imported message keeps valid blocks alongside malformed blocks', () => {
  const text = JSON.stringify({
    type: 'assistant',
    timestamp: '2026-01-01T00:00:00Z',
    message: {
      content: [null, { type: 'tool_use' }, { type: 'text', text: 12 }, { type: 'text', text: 'Done.' }],
    },
  })
  const { steps, stats } = parseLog([{ name: 'mixed.jsonl', text }])
  assert.equal(stats.tools, 0)
  assert.ok(steps.some((step) => step.nodes.includes('response')))
})

test('token spend grows, and live events build the same kind of steps', async () => {
  const { StepBuilder, eventItem } = await import('../web/src/arch/logAdapter.js')
  const steps = simulate(PRESETS[2].label)
  const last = steps.at(-1)!.spend
  assert.ok(last.calls > 3 && last.contextRead > last.output && (last.tools.files ?? 0) > 0 && last.subagents > 0)
  const b = new StepBuilder()
  const base = { session: 's', agent: 'main' }
  for (const e of [
    { ...base, id: '1', ts: 1, kind: 'prompt', text: 'hi' },
    { ...base, id: '2', ts: 2, kind: 'tool_call', toolId: 't', tool: 'Bash', category: 'terminal', title: '$ ls', input: '{}' },
    { ...base, id: '3', ts: 3, kind: 'usage', input: 5, cacheRead: 900, cacheWrite: 100, output: 50 },
    { ...base, id: '4', ts: 4, kind: 'tool_result', toolId: 't', ok: true, size: 400, preview: 'a' },
  ] as const) b.feed(eventItem(e as never))
  const s = b.steps.at(-1)!.spend
  assert.equal(s.calls, 1)
  assert.equal(s.contextRead, 1005)
  assert.equal(s.tools.bash, 100)
  assert.ok(b.steps.some((x) => x.nodes.includes('bash')))
})
