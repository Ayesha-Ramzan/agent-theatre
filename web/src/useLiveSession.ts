import { useEffect, useRef, useState } from 'react'
import type { ServerMessage, SessionInfo, TheatreEvent } from '../../shared/events'

type LiveCallbacks = {
  onConnected: (connected: boolean) => void
  onSessions: (sessions: SessionInfo[]) => void
  onSession: (session: SessionInfo, backlog: TheatreEvent[]) => void
  onEvents: (events: TheatreEvent[]) => void
}

export function connectLiveSession(openSocket: () => WebSocket, initialFollowing: string, callbacks: LiveCallbacks) {
  let following = initialFollowing
  let latestId: string | undefined
  let activeId: string | undefined
  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  function requestFollow() {
    if (socket && socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify({ type: 'follow', session: following }))
    }
  }

  function connect() {
    const current = openSocket()
    socket = current
    latestId = undefined
    activeId = undefined
    const isCurrent = () => !stopped && socket === current

    current.onopen = () => {
      if (!isCurrent()) return
      callbacks.onConnected(true)
      if (following !== 'latest') requestFollow()
    }
    current.onclose = () => {
      if (!isCurrent()) return
      socket = undefined
      callbacks.onConnected(false)
      retry = setTimeout(connect, 1500)
    }
    current.onmessage = (event) => {
      if (!isCurrent()) return
      let message: ServerMessage
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      if (!message || typeof message !== 'object') return
      if (message.type === 'hello' || message.type === 'sessions') {
        latestId = message.sessions[0]?.id
        callbacks.onSessions(message.sessions)
      } else if (message.type === 'session') {
        // The server sends the latest backlog immediately, even when restoring a pinned session.
        const expectedId = following === 'latest' ? latestId : following
        if (message.session.id !== expectedId) return
        activeId = message.session.id
        callbacks.onSession(message.session, message.backlog)
      } else if (message.type === 'events' && activeId && (following === 'latest' || following === activeId)) {
        const events = message.events.filter((item) => item.session === activeId)
        if (events.length) callbacks.onEvents(events)
      }
    }
  }

  connect()
  return {
    follow(id: string) {
      following = id
      requestFollow()
    },
    close() {
      stopped = true
      clearTimeout(retry)
      socket?.close()
    },
  }
}

export function useLiveSession(
  enabled: boolean,
  onSession: LiveCallbacks['onSession'],
  onEvents: LiveCallbacks['onEvents'],
) {
  const [connected, setConnected] = useState(false)
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [following, setFollowing] = useState('latest')
  const desiredSession = useRef('latest')
  const connection = useRef<ReturnType<typeof connectLiveSession> | null>(null)

  useEffect(() => {
    if (!enabled) {
      setConnected(false)
      return
    }
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws'
    const live = connectLiveSession(() => new WebSocket(`${protocol}://${location.host}/live`), desiredSession.current, {
      onConnected: setConnected,
      onSessions: setSessions,
      onSession,
      onEvents,
    })
    connection.current = live
    return () => {
      connection.current = null
      live.close()
    }
  }, [enabled, onSession, onEvents])

  function follow(id: string) {
    desiredSession.current = id
    setFollowing(id)
    connection.current?.follow(id)
  }

  return { connected, sessions, following, follow }
}
