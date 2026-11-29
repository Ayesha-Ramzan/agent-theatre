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
  const { steps, stats } = parseLog([{ name: 'sample-session.jsonl', text }])
  assert.equal(stats.bad, 0)
  assert.equal(stats.prompts, 2)
  assert.equal(stats.subagents, 1)
  const seen = new Set(steps.flatMap((s) => s.nodes))
  for (const n of ['prompt', 'claudemd', 'skills', 'api', 'thinking', 'permission', 'files', 'bash', 'mcp', 'subagents', 'posthooks', 'observer', 'compactor', 'checkpoints', 'response'] as const) {
    assert.ok(seen.has(n), n)
  }
  assert.ok(steps.some((s) => s.tokens > 20_000))
})

test('bad lines are skipped, not fatal', () => {
  const r = parseLog([{ name: 'x.jsonl', text: 'not json\nnull\n{"type":"user","message":{"content":"hi"}}\n' }])
  assert.equal(r.stats.bad, 2)
  assert.equal(r.steps.length, 1)
})
