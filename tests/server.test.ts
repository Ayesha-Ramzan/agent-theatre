import assert from 'node:assert/strict'
import { once } from 'node:events'
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { WebSocket } from 'ws'
import type { ServerMessage } from '../shared/events.js'
import { start } from '../server/server.js'
import { listSessions, SessionTail, sessionPath } from '../server/sessions.js'
import { GeminiSessionTail } from '../server/providerSessions.js'

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'agent-theatre-'))
  const project = join(root, 'project')
  mkdirSync(project)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, project, transcript: join(project, 'session.jsonl') }
}

const prompt = (content: string) => JSON.stringify({ type: 'user', message: { content } }) + '\n'

test('session discovery isolates configured roots and forgets removed files', (t) => {
  const first = fixture(t)
  const second = fixture(t)
  writeFileSync(first.transcript, prompt('First workspace'))
  assert.equal(listSessions(first.root)[0]?.id, 'session')
  assert.equal(sessionPath('session', first.root), first.transcript)
  assert.equal(sessionPath('session', second.root), undefined)
  writeFileSync(second.transcript, prompt('Second workspace'))
  assert.equal(sessionPath('session', second.root), second.transcript)
  assert.equal(sessionPath('session', first.root), first.transcript)
  rmSync(first.transcript)
  assert.equal(sessionPath('session', first.root), undefined)
  assert.equal(sessionPath('session', second.root), second.transcript)
})

test('a live tail preserves split UTF-8 and resumes after file replacement', (t) => {
  const { transcript, project } = fixture(t)
  const tail = new SessionTail('session', transcript)
  const content = 'Stage demo 🎭'
  const line = Buffer.from(prompt(content))
  const split = line.indexOf(Buffer.from('🎭')) + 2
  writeFileSync(transcript, line.subarray(0, split))
  assert.deepEqual(tail.poll(), [])
  appendFileSync(transcript, line.subarray(split))
  assert.deepEqual(tail.poll().flatMap((e) => e.kind === 'prompt' ? [e.text] : []), [content])
  assert.deepEqual(tail.poll(), [])

  renameSync(transcript, join(project, 'old-session.jsonl'))
  assert.deepEqual(tail.poll(), [])
  const replacement = 'A replacement transcript with a larger first record than the original'
  writeFileSync(transcript, prompt(replacement))
  assert.deepEqual(tail.poll().flatMap((e) => e.kind === 'prompt' ? [e.text] : []), [replacement])
})

test('the server serves session data to local clients and checks browser origins', { timeout: 5000 }, async (t) => {
  const { root, transcript } = fixture(t)
  writeFileSync(transcript, prompt('A synthetic theatre session'))
  const server = start({ host: '127.0.0.1', port: 0, root, webDir: root })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = `http://127.0.0.1:${address.port}`
  const live = `ws://127.0.0.1:${address.port}/live`
  try {
    const list = await fetch(`${base}/api/sessions`)
    assert.equal(list.status, 200)
    assert.equal(list.headers.get('cache-control'), 'no-store')
    assert.equal((await list.json())[0].id, 'session')

    const replay = await fetch(`${base}/api/sessions/session`, { headers: { origin: base } })
    assert.equal(replay.status, 200)
    assert.equal((await replay.json()).events[0].text, 'A synthetic theatre session')

    const denied = await fetch(`${base}/api/sessions`, { headers: { origin: 'https://example.invalid' } })
    assert.equal(denied.status, 403)
    assert.deepEqual(await denied.json(), { error: 'forbidden' })

    const rejectedSocket = new WebSocket(live, { origin: 'https://example.invalid' })
    const [error] = await once(rejectedSocket, 'error')
    assert.match(error.message, /403/)

    const socket = new WebSocket(live, { origin: base })
    try {
      const [data] = await once(socket, 'message')
      const hello = JSON.parse(String(data)) as ServerMessage
      assert.equal(hello.type, 'hello')
      assert.equal(hello.following, 'session')
    } finally {
      const closed = once(socket, 'close')
      socket.terminate()
      await closed
    }
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
})

test('Codex and Gemini appear with distinct identities and replay their local logs', { timeout: 5000 }, async (t) => {
  const { root, transcript } = fixture(t)
  writeFileSync(transcript, prompt('Claude fixture'))
  const codex = join(root, 'codex')
  const day = join(codex, '2026', '12', '06')
  mkdirSync(day, { recursive: true })
  const codexFile = join(day, 'rollout-fixture.jsonl')
  const timestamp = '2026-12-06T00:00:00Z'
  const codexRow = (type: string, payload: object) => JSON.stringify({ type, timestamp, payload }) + '\n'
  writeFileSync(codexFile, codexRow('session_meta', { id: 'example', cwd: '/synthetic/codex' }) +
    codexRow('event_msg', { type: 'user_message', message: 'Codex fixture' }))

  const gemini = join(root, 'gemini')
  const chats = join(gemini, 'project', 'chats')
  mkdirSync(chats, { recursive: true })
  const geminiFile = join(chats, 'session-fixture.jsonl')
  const geminiRow = (row: object) => JSON.stringify(row) + '\n'
  writeFileSync(geminiFile, geminiRow({ sessionId: 'example', projectHash: 'project', startTime: timestamp, directories: ['/synthetic/gemini'] }) +
    geminiRow({ id: 'message', type: 'user', timestamp, content: [{ text: 'Gemini fixture' }] }))

  const server = start({ host: '127.0.0.1', port: 0, root, webDir: root, providerRoots: { codex, gemini } })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = `http://127.0.0.1:${address.port}`
  try {
    const sessions = await fetch(`${base}/api/sessions`).then((response) => response.json())
    assert.deepEqual(new Set(sessions.map((session: { agent: string }) => session.agent)), new Set(['claude-code', 'codex', 'gemini-cli']))
    for (const [id, expected] of [['codex-example', 'Codex fixture'], ['gemini-cli-example', 'Gemini fixture']]) {
      const replay = await fetch(`${base}/api/sessions/${id}`).then((response) => response.json())
      assert.equal(replay.events[0].text, expected)
    }
    const tail = new SessionTail('codex-example', codexFile, 'codex')
    assert.equal(tail.backlog().length, 1)
    appendFileSync(codexFile, codexRow('event_msg', { type: 'agent_message', message: 'Codex live append' }))
    assert.ok(tail.poll().some((event) => event.kind === 'text' && event.text === 'Codex live append'))

    const geminiTail = new GeminiSessionTail('gemini-cli-example', geminiFile)
    assert.equal(geminiTail.backlog().length, 1)
    appendFileSync(geminiFile, geminiRow({ $patch: { id: 'message', content: [{ text: 'Gemini patched message' }] } }))
    const update = geminiTail.pollUpdate()
    assert.equal(update.reset, true)
    assert.ok(update.events.some((event) => event.kind === 'prompt' && event.text === 'Gemini patched message'))
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
})
