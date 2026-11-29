// Event sources (live websocket, replay, bundled demo) plus the "Director",
// which plays events one at a time so every step stays on stage long enough to see.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ServerMessage, SessionInfo, TheatreEvent } from '../../shared/events'
import { apply, dwell, emptyScene, type Scene } from './scene'

export type Mode = 'live' | 'replay' | 'demo'

const STATIC = import.meta.env.MODE === 'demo'

export function useTheatre() {
  const [mode, setMode] = useState<Mode>(STATIC ? 'demo' : 'live')
  const [connected, setConnected] = useState(false)
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [following, setFollowing] = useState<string>('latest')
  const [session, setSession] = useState<SessionInfo | null>(null)
  const [events, setEvents] = useState<TheatreEvent[]>([])
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(1)
  const ws = useRef<WebSocket | null>(null)

  // ---------------------------------------------------------- live source
  useEffect(() => {
    if (mode !== 'live') return
    let closed = false
    let retry: ReturnType<typeof setTimeout>

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      const sock = new WebSocket(`${proto}://${location.host}/live`)
      ws.current = sock
      sock.onopen = () => {
        setConnected(true)
        if (following !== 'latest') sock.send(JSON.stringify({ type: 'follow', session: following }))
      }
      sock.onclose = () => {
        setConnected(false)
        if (!closed) retry = setTimeout(connect, 1500)
      }
      sock.onmessage = (m) => {
        const msg = JSON.parse(m.data) as ServerMessage
        if (msg.type === 'hello' || msg.type === 'sessions') setSessions(msg.sessions)
        if (msg.type === 'session') {
          setSession(msg.session)
          setEvents(msg.backlog)
          // start "in the present": history is in the timeline, the stage shows now
          setCursor(msg.backlog.length)
        }
        if (msg.type === 'events') setEvents((prev) => [...prev, ...msg.events])
      }
    }
    connect()
    return () => {
      closed = true
      clearTimeout(retry)
      ws.current?.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  function follow(id: string) {
    setFollowing(id)
    ws.current?.send(JSON.stringify({ type: 'follow', session: id }))
  }

  // ---------------------------------------------------------- replay / demo
  async function replay(id: string) {
    const r = await fetch(`/api/sessions/${id}`)
    const data = await r.json()
    setMode('replay')
    setSession(data.session)
    setEvents(data.events)
    setCursor(0)
    setPlaying(true)
  }

  async function demo() {
    const r = await fetch(`${import.meta.env.BASE_URL}demo.json`)
    const data = await r.json()
    setMode('demo')
    setSession(data.session)
    setEvents(data.events)
    setCursor(0)
    setPlaying(true)
    setSpeed(1)
  }

  function goLive() {
    setEvents([])
    setCursor(0)
    setPlaying(true)
    setSpeed(1)
    setMode('live')
  }

  useEffect(() => {
    if (STATIC) demo()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------------------------------------------------------- director
  useEffect(() => {
    if (!playing || cursor >= events.length) {
      if (mode === 'demo' && cursor >= events.length && events.length) {
        const t = setTimeout(() => setCursor(0), 4000) // loop the demo
        return () => clearTimeout(t)
      }
      return
    }
    // skip over instant events (token usage) in one go
    let next = cursor
    while (next < events.length && dwell(events[next]) === 0) next++
    if (next > cursor) {
      setCursor(next)
      return
    }
    const lag = events.length - cursor
    const catchUp = mode === 'live' ? (lag > 30 ? 10 : lag > 8 ? 3 : 1) : 1
    const t = setTimeout(() => setCursor((c) => c + 1), dwell(events[cursor]) / speed / catchUp)
    return () => clearTimeout(t)
  }, [cursor, events, playing, speed, mode])

  // ---------------------------------------------------------- scene
  const memo = useRef<{ scene: Scene; upto: number; events: TheatreEvent[] }>({
    scene: emptyScene(),
    upto: 0,
    events: [],
  })
  const scene = useMemo(() => {
    const m = memo.current
    const sameStream = m.events === events || (events.length >= m.upto && m.events[0] === events[0])
    if (!sameStream || cursor < m.upto) {
      m.scene = emptyScene()
      m.upto = 0
    }
    for (let i = m.upto; i < cursor; i++) m.scene = apply(m.scene, events[i])
    m.upto = cursor
    m.events = events
    return m.scene
  }, [events, cursor])

  return {
    mode,
    connected,
    sessions,
    following,
    session,
    events,
    cursor,
    scene,
    playing,
    speed,
    staticBuild: STATIC,
    setPlaying,
    setSpeed,
    setCursor,
    follow,
    replay,
    demo,
    goLive,
  }
}
