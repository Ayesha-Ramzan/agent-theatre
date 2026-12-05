// Event sources (live websocket, replay, bundled demo) plus the "Director",
// which plays events one at a time so every step stays on stage long enough to see.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionInfo, TheatreEvent } from '../../shared/events'
import { apply, dwell, emptyScene, type Scene } from './scene'
import { useLiveSession } from './useLiveSession'

export type Mode = 'live' | 'replay' | 'demo'

const STATIC = import.meta.env.MODE === 'demo'

export function useTheatre() {
  const [mode, setMode] = useState<Mode>(STATIC ? 'demo' : 'live')
  const [session, setSession] = useState<SessionInfo | null>(null)
  const [events, setEvents] = useState<TheatreEvent[]>([])
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [sourceError, setSourceError] = useState('')
  const playbackRequest = useRef<AbortController | null>(null)

  // ---------------------------------------------------------- live source
  const acceptSession = useCallback((next: SessionInfo, backlog: TheatreEvent[]) => {
    setSession(next)
    setEvents(backlog)
    // History is in the timeline, and the stage starts in the present.
    setCursor(backlog.length)
  }, [])
  const acceptEvents = useCallback((incoming: TheatreEvent[]) => setEvents((prev) => [...prev, ...incoming]), [])
  const { connected, sessions, following, follow } = useLiveSession(mode === 'live', acceptSession, acceptEvents)

  // ---------------------------------------------------------- replay / demo
  const loadPlayback = useCallback(async (kind: 'replay' | 'demo', url: string) => {
    playbackRequest.current?.abort()
    const request = new AbortController()
    playbackRequest.current = request
    setSourceError('')
    try {
      const response = await fetch(url, { signal: request.signal })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json() as { session?: SessionInfo; events?: TheatreEvent[] } | null
      if (!data?.session || !Array.isArray(data.events)) throw new Error('Invalid session data')
      if (request.signal.aborted) return
      setMode(kind)
      setSession(data.session)
      setEvents(data.events)
      setCursor(0)
      setPlaying(true)
      if (kind === 'demo') setSpeed(1)
    } catch {
      if (request.signal.aborted) return
      setSourceError(kind === 'demo' ? 'Could not load the demo session.' : 'Could not load that session. Check that the local server is running and the session still exists.')
    }
  }, [])

  const replay = (id: string) => { if (id) void loadPlayback('replay', `/api/sessions/${encodeURIComponent(id)}`) }
  const demo = () => { void loadPlayback('demo', `${import.meta.env.BASE_URL}demo.json`) }

  function goLive() {
    playbackRequest.current?.abort()
    setSourceError('')
    if (mode === 'live') return
    setSession(null)
    setEvents([])
    setCursor(0)
    setPlaying(true)
    setSpeed(1)
    setMode('live')
  }

  useEffect(() => {
    if (STATIC) void loadPlayback('demo', `${import.meta.env.BASE_URL}demo.json`)
    return () => playbackRequest.current?.abort()
  }, [loadPlayback])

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
    sourceError,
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
