// HTTP + WebSocket server. Binds to 127.0.0.1 only: transcripts never leave the machine.

import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import type { ClientMessage, ServerMessage, SessionInfo } from '../shared/events.js'
import { listSessions, SessionTail, sessionPath, DEFAULT_ROOT } from './sessions.js'

const POLL_MS = 400
const LIST_MS = 3000

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

export interface Options {
  port: number
  host: string
  root: string
  webDir: string
}

function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

function serveStatic(webDir: string, req: IncomingMessage, res: ServerResponse) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0])
  let file = normalize(join(webDir, url))
  if (!file.startsWith(webDir)) return json(res, 403, { error: 'forbidden' })
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(webDir, 'index.html')
  if (!existsSync(file)) {
    res.writeHead(200, { 'content-type': 'text/plain' })
    return res.end('Agent Theatre server is running. Build the UI with `npm run build` or use `npm run dev`.')
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(res)
}

export function start(opts: Options) {
  const root = opts.root || DEFAULT_ROOT

  const server = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]
    if (url === '/api/sessions') return json(res, 200, listSessions(root))
    const m = url.match(/^\/api\/sessions\/([\w-]+)$/)
    if (m) {
      const p = sessionPath(m[1], root)
      if (!p) return json(res, 404, { error: 'session not found' })
      const tail = new SessionTail(m[1], p)
      const session = listSessions(root, 500).find((s) => s.id === m[1])
      return json(res, 200, { session, events: tail.backlog() })
    }
    serveStatic(opts.webDir, req, res)
  })

  const wss = new WebSocketServer({ server, path: '/live' })

  wss.on('connection', (ws: WebSocket) => {
    let mode: string = 'latest'
    let tail: SessionTail | null = null
    let sessions: SessionInfo[] = listSessions(root)

    const send = (msg: ServerMessage) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg))

    const follow = (id: string | null) => {
      if (!id || tail?.id === id) return
      const p = sessionPath(id, root)
      if (!p) return
      tail = new SessionTail(id, p)
      const info = sessions.find((s) => s.id === id) ?? listSessions(root, 500).find((s) => s.id === id)!
      send({ type: 'session', session: info, backlog: tail.backlog() })
    }

    send({ type: 'hello', following: sessions[0]?.id ?? null, sessions })
    follow(sessions[0]?.id ?? null)

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data)) as ClientMessage
        if (msg.type === 'follow') {
          mode = msg.session
          follow(mode === 'latest' ? sessions[0]?.id ?? null : mode)
        }
      } catch {
        /* ignore bad input */
      }
    })

    const poll = setInterval(() => {
      if (!tail) return
      const events = tail.poll()
      if (events.length) send({ type: 'events', events })
    }, POLL_MS)

    const refresh = setInterval(() => {
      sessions = listSessions(root)
      send({ type: 'sessions', sessions })
      // in "latest" mode, jump to whichever session is being written to now
      if (mode === 'latest' && sessions[0] && sessions[0].id !== tail?.id && sessions[0].live) {
        follow(sessions[0].id)
      }
    }, LIST_MS)

    ws.on('close', () => {
      clearInterval(poll)
      clearInterval(refresh)
    })
  })

  server.listen(opts.port, opts.host)
  return server
}
