import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ServerMessage, SessionInfo, TheatreEvent } from '../shared/events.js'
import { connectLiveSession } from '../web/src/useLiveSession.js'

class MockSocket {
  readonly OPEN = 1
  readyState = 0
  sent: string[] = []
  onopen?: () => void
  onclose?: () => void
  onmessage?: (event: { data: string }) => void

  open() {
    this.readyState = this.OPEN
    this.onopen?.()
  }

  close() {
    this.readyState = 3
    this.onclose?.()
  }

  send(data: string) {
    assert.equal(this.readyState, this.OPEN)
    this.sent.push(JSON.parse(data).session)
  }

  message(data: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(data) })
  }
}

const latest: SessionInfo = { id: 'new', agent: 'claude-code', project: '/demo', title: 'New session', updated: 2, size: 200, live: true }
const pinned: SessionInfo = { ...latest, id: 'pinned', title: 'Pinned session', updated: 1 }

function prompt(session: SessionInfo, id: string): TheatreEvent {
  return { id, ts: 1, session: session.id, agent: 'main', kind: 'prompt', text: id }
}

function testClient(initialFollowing = 'latest') {
  const sockets: MockSocket[] = []
  const sessions: string[] = []
  const events: string[] = []
  const connected: boolean[] = []
  const client = connectLiveSession(() => {
    const socket = new MockSocket()
    sockets.push(socket)
    return socket as unknown as WebSocket
  }, initialFollowing, {
    onConnected: (value) => connected.push(value),
    onSessions: () => {},
    onSession: (session) => sessions.push(session.id),
    onEvents: (batch) => events.push(...batch.map((event) => event.id)),
  })
  return { client, sockets, sessions, events, connected }
}

function hello(socket: MockSocket) {
  socket.message({ type: 'hello', following: latest.id, sessions: [latest, pinned] })
  socket.message({ type: 'session', session: latest, backlog: [] })
}

test('a selection made while connecting is sent once and ignores the default backlog', () => {
  const { client, sockets: [socket], sessions, events } = testClient()
  try {
    client.follow(pinned.id)
    assert.deepEqual(socket.sent, [])
    socket.open()
    hello(socket)
    socket.message({ type: 'events', events: [prompt(latest, 'old')] })
    socket.message({ type: 'session', session: pinned, backlog: [] })
    socket.message({ type: 'events', events: [prompt(pinned, 'current')] })
    assert.deepEqual(socket.sent, [pinned.id])
    assert.deepEqual(sessions, [pinned.id])
    assert.deepEqual(events, ['current'])
  } finally {
    client.close()
  }
})

test('a pin persists through reconnect and messages from the previous socket are ignored', (t) => {
  const timers = t.mock.method(globalThis, 'setTimeout', () => undefined)
  const { client, sockets, sessions, events, connected } = testClient(pinned.id)
  try {
    const first = sockets[0]
    first.open()
    hello(first)
    first.message({ type: 'session', session: pinned, backlog: [] })
    first.close()
    first.message({ type: 'events', events: [prompt(pinned, 'before reconnect')] })
    assert.equal(timers.mock.callCount(), 1)
    const retry = timers.mock.calls[0].arguments[0] as () => void
    retry()
    const second = sockets[1]
    second.open()
    hello(second)
    first.message({ type: 'session', session: pinned, backlog: [] })
    second.message({ type: 'session', session: pinned, backlog: [] })
    second.message({ type: 'events', events: [prompt(pinned, 'after reconnect')] })
    assert.deepEqual(connected, [true, false, true])
    assert.deepEqual(second.sent, [pinned.id])
    assert.deepEqual(sessions, [pinned.id, pinned.id])
    assert.deepEqual(events, ['after reconnect'])
    client.close()
    assert.equal(timers.mock.callCount(), 1)
    assert.equal(sockets.length, 2)
  } finally {
    client.close()
  }
})

test('newest mode follows server changes and ignores a pending stale session response', () => {
  const { client, sockets: [socket], sessions, events } = testClient()
  try {
    socket.open()
    hello(socket)
    client.follow(pinned.id)
    client.follow('latest')
    socket.message({ type: 'session', session: pinned, backlog: [] })
    socket.message({ type: 'events', events: [prompt(pinned, 'stale')] })
    socket.message({ type: 'session', session: latest, backlog: [] })
    const newer = { ...latest, id: 'newer', updated: 3 }
    socket.message({ type: 'sessions', sessions: [newer, latest, pinned] })
    socket.message({ type: 'session', session: newer, backlog: [] })
    socket.message({ type: 'events', events: [prompt(newer, 'newest')] })
    assert.deepEqual(socket.sent, [pinned.id, 'latest'])
    assert.deepEqual(sessions, [latest.id, latest.id, newer.id])
    assert.deepEqual(events, ['newest'])
  } finally {
    client.close()
  }
})
