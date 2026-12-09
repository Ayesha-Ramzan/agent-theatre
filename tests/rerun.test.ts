import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { start } from '../server/server.js'
import { childSessionId, copyCommand, invocation, RerunManager } from '../server/rerun.js'

const line = (o: unknown) => JSON.stringify(o) + '\n'

function fixture(t: TestContext, opts: { allowRerun?: boolean; script?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-theatre-rerun-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'claude')
  const work = join(dir, 'work')
  mkdirSync(join(root, 'proj'), { recursive: true })
  mkdirSync(work)
  writeFileSync(
    join(root, 'proj', 'parent.jsonl'),
    line({ type: 'user', uuid: 'p1', cwd: work, timestamp: '2026-01-01T00:00:00Z', message: { content: 'Write a haiku' } }) +
      line({ type: 'assistant', uuid: 'a1', timestamp: '2026-01-01T00:00:01Z', message: { id: 'm1', content: [{ type: 'text', text: 'An old pond' }] } }) +
      line({ type: 'user', uuid: 'p2', timestamp: '2026-01-01T00:00:02Z', message: { content: 'Now a limerick' } }),
  )
  // A fake `claude -p`: echoes its stdin into a result line after the init line.
  const bin = join(dir, 'fake-claude.mjs')
  writeFileSync(bin, opts.script ?? `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
let input = ''
process.stdin.on('data', (c) => (input += c))
process.stdin.on('end', () => {
  writeFileSync(process.cwd() + '/stdin.txt', input)
  console.log(JSON.stringify({ type: 'system', subtype: 'init', session_id: 'child-123' }))
  console.log(JSON.stringify({ type: 'result', result: input }))
})
`)
  chmodSync(bin, 0o755)
  const store = join(dir, 'store')
  const server = start({ port: 0, host: '127.0.0.1', root, webDir: dir, providerRoots: {}, allowRerun: opts.allowRerun, rerunStore: store, rerunBins: { 'claude-code': bin } })
  t.after(() => server.close())
  return { dir, root, work, store, server, bin }
}

async function base(server: ReturnType<typeof start>) {
  if (!server.listening) await once(server, 'listening')
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

test('invocations never pass the prompt as a flag and never bypass permissions', () => {
  const tricky = '--dangerously-skip-permissions do it'
  for (const provider of ['claude-code', 'codex', 'gemini-cli'] as const) {
    const call = invocation(provider, tricky)
    assert.ok(!call.args.includes(tricky), provider)
    assert.ok(call.args.every((a) => !/dangerously|yolo|bypass/i.test(a) || a === `--prompt=${tricky}`), provider)
    assert.ok(!call.display.includes(tricky))
  }
  assert.equal(invocation('claude-code', tricky).stdin, tricky)
  assert.equal(invocation('codex', 'x').args.at(-1), '-')
})

test('child session ids are read from each provider’s first event', () => {
  assert.equal(childSessionId('claude-code', line({ type: 'system', subtype: 'init', session_id: 'abc-1' })), 'abc-1')
  assert.equal(childSessionId('codex', line({ type: 'thread.started', thread_id: 't-9' })), 'codex-t-9')
  assert.equal(childSessionId('gemini-cli', line({ type: 'init', session_id: 'g1' })), 'gemini-cli-g1')
  assert.equal(childSessionId('claude-code', line({ type: 'system', subtype: 'init', session_id: '../etc' })), undefined)
  assert.equal(childSessionId('claude-code', 'not json'), undefined)
})

test('re-runs are refused unless enabled, but the preview still shows the command', async (t) => {
  const { server } = fixture(t)
  const url = await base(server)
  const list = await (await fetch(`${url}/api/reruns`)).json()
  assert.equal(list.enabled, false)
  const session = await (await fetch(`${url}/api/sessions/parent`)).json()
  const prompts = session.events.filter((e: { kind: string }) => e.kind === 'prompt')
  const preview = await post(`${url}/api/reruns/preview`, { session: 'parent', stepId: prompts[1].id, text: 'Now a sonnet', history: true })
  assert.equal(preview.status, 200)
  const body = await preview.json()
  assert.match(body.command, /-p --output-format stream-json --verbose < prompt/)
  assert.equal(body.approximate, true)
  assert.match(body.prompt, /User: Write a haiku[\s\S]*You answered: An old pond[\s\S]*Now a sonnet$/)
  assert.equal((await post(`${url}/api/reruns`, { session: 'parent', stepId: prompts[1].id, text: 'x' })).status, 403)
})

test('re-run requests are validated and cross-site posts are rejected', async (t) => {
  const { server } = fixture(t, { allowRerun: true })
  const url = await base(server)
  const steps = (await (await fetch(`${url}/api/sessions/parent`)).json()).events
  const answer = steps.find((e: { kind: string }) => e.kind === 'text')
  const prompt = steps.find((e: { kind: string }) => e.kind === 'prompt')
  assert.equal((await post(`${url}/api/reruns`, { session: 'parent', stepId: answer.id, text: 'x' })).status, 400)
  assert.equal((await post(`${url}/api/reruns`, { session: '../x', stepId: prompt.id, text: 'x' })).status, 400)
  assert.equal((await post(`${url}/api/reruns`, { session: 'missing', stepId: prompt.id, text: 'x' })).status, 404)
  assert.equal((await post(`${url}/api/reruns`, { session: 'parent', stepId: prompt.id, text: '   ' })).status, 400)
  assert.equal((await post(`${url}/api/reruns`, { session: 'parent', stepId: prompt.id, text: 'x'.repeat(20_001) })).status, 413)
  assert.equal((await fetch(`${url}/api/reruns`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415)
  assert.equal((await post(`${url}/api/reruns`, { session: 'parent', stepId: prompt.id, text: 'x' }, { origin: 'http://evil.example' })).status, 403)
  assert.equal((await post(`${url}/api/reruns`, { session: 'parent', stepId: prompt.id, text: 'x' }, { 'sec-fetch-site': 'cross-site' })).status, 403)
})

test('an enabled re-run spawns the agent in the project, links the child session and persists the fork', async (t) => {
  const { server, work, store } = fixture(t, { allowRerun: true })
  const url = await base(server)
  const prompt = (await (await fetch(`${url}/api/sessions/parent`)).json()).events.find((e: { kind: string }) => e.kind === 'prompt')
  const started = await post(`${url}/api/reruns`, { session: 'parent', stepId: prompt.id, text: 'Write a haiku about rain' })
  assert.equal(started.status, 202)
  const fork = await started.json()
  assert.equal(fork.status, 'running')
  assert.equal(fork.parent, 'parent')
  let record = fork
  for (let i = 0; i < 100 && record.status === 'running'; i++) {
    await new Promise((r) => setTimeout(r, 30))
    record = (await (await fetch(`${url}/api/reruns`)).json()).forks.find((f: { id: string }) => f.id === fork.id)
  }
  assert.equal(record.status, 'done', record.error)
  assert.equal(record.child, 'child-123')
  assert.equal(readFileSync(join(work, 'stdin.txt'), 'utf8'), 'Write a haiku about rain')
  const saved = JSON.parse(readFileSync(join(store, 'forks.json'), 'utf8'))
  assert.equal(saved[0].child, 'child-123')
  assert.equal(new RerunManager(store).list()[0].id, fork.id)
})

test('a slow run blocks a second one until it is cancelled; a missing binary fails cleanly', async (t) => {
  const slow = `#!/usr/bin/env node
setTimeout(() => {}, 60_000)
`
  const { server, work } = fixture(t, { allowRerun: true, script: slow })
  const url = await base(server)
  const prompt = (await (await fetch(`${url}/api/sessions/parent`)).json()).events.find((e: { kind: string }) => e.kind === 'prompt')
  const first = await (await post(`${url}/api/reruns`, { session: 'parent', stepId: prompt.id, text: 'a' })).json()
  assert.equal((await post(`${url}/api/reruns`, { session: 'parent', stepId: prompt.id, text: 'b' })).status, 409)
  const cancelled = await (await post(`${url}/api/reruns/${first.id}/cancel`, {})).json()
  assert.equal(cancelled.status, 'cancelled')

  const manager = new RerunManager(join(work, 'store2'), { 'claude-code': join(work, 'no-such-binary') })
  const record = manager.start({ parent: 'p', stepId: 's', stepIndex: 0, provider: 'claude-code', project: work, text: 'x', history: false, prompt: 'x' })
  for (let i = 0; i < 100 && record.status === 'running'; i++) await new Promise((r) => setTimeout(r, 20))
  assert.equal(record.status, 'failed')
  assert.match(record.error ?? '', /not found/)
  assert.ok(existsSync(join(work, 'store2', 'forks.json')))
  assert.throws(() => manager.start({ parent: 'p', stepId: 's', stepIndex: 0, provider: 'claude-code', project: join(work, 'gone'), text: 'x', history: false, prompt: 'x' }), /no longer exists/)
})

test('copy commands are shell-quoted and long Gemini prompts are refused before spawning', (t) => {
  const prompt = "it's $(rm -rf ~) `x`\nline 2"
  const cmd = copyCommand('claude-code', '/tmp/a b/$(evil)', prompt)
  assert.equal(cmd, `cd '/tmp/a b/$(evil)' && printf '%s' 'it'\\''s $(rm -rf ~) \`x\`\nline 2' | 'claude' '-p' '--output-format' 'stream-json' '--verbose'`)
  assert.equal(copyCommand('gemini-cli', '/p', "a'b"), `cd '/p' && 'gemini' '--output-format' 'stream-json' '--prompt=a'\\''b'`)
  const dir = mkdtempSync(join(tmpdir(), 'agent-theatre-rerun-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const manager = new RerunManager(join(dir, 'store'))
  assert.throws(() => manager.start({ parent: 'p', stepId: 's', stepIndex: 0, provider: 'gemini-cli', project: dir, text: 'x', history: true, prompt: '界'.repeat(40_000) }), /too long/)
  assert.equal(manager.list().length, 0)
})

test('cancel stops the whole process tree and holds the slot until the agent has exited', { skip: process.platform === 'win32' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-theatre-rerun-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const bin = join(dir, 'stubborn.mjs')
  // ignores SIGTERM, and starts a grandchild that would outlive a single kill
  writeFileSync(bin, `#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
process.on('SIGTERM', () => {})
const kid = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
writeFileSync(process.cwd() + '/kid.pid', String(kid.pid))
setInterval(() => {}, 1000)
`)
  chmodSync(bin, 0o755)
  const manager = new RerunManager(join(dir, 'store'), { 'claude-code': bin })
  const record = manager.start({ parent: 'p', stepId: 's', stepIndex: 0, provider: 'claude-code', project: dir, text: 'x', history: false, prompt: 'x' })
  for (let i = 0; i < 100 && !existsSync(join(dir, 'kid.pid')); i++) await new Promise((r) => setTimeout(r, 30))
  const kid = Number(readFileSync(join(dir, 'kid.pid'), 'utf8'))
  manager.cancel(record.id)
  assert.equal(record.status, 'cancelled')
  const start = () => manager.start({ parent: 'p', stepId: 's', stepIndex: 0, provider: 'claude-code', project: dir, text: 'y', history: false, prompt: 'y' })
  assert.throws(start, /still going/) // the stubborn agent has not exited yet
  const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
  for (let i = 0; i < 100 && alive(kid); i++) await new Promise((r) => setTimeout(r, 100))
  assert.equal(alive(kid), false, 'grandchild was stopped with its group')
  for (let i = 0; i < 100; i++) {
    try { manager.cancel(start().id); break } catch { await new Promise((r) => setTimeout(r, 100)) }
  }
  assert.equal(manager.list()[0].text, 'y')
})

test('re-runs are refused when the transcript does not record its project folder', async (t) => {
  const { server, root } = fixture(t, { allowRerun: true })
  const url = await base(server)
  writeFileSync(join(root, 'proj', 'nocwd.jsonl'), line({ type: 'user', uuid: 'n1', timestamp: '2026-01-01T00:00:00Z', message: { content: 'Hi' } }))
  const prompt = (await (await fetch(`${url}/api/sessions/nocwd`)).json()).events[0]
  const res = await post(`${url}/api/reruns`, { session: 'nocwd', stepId: prompt.id, text: 'Hi again' })
  assert.equal(res.status, 409)
  assert.match((await res.json()).error, /does not record its project folder/)
})
