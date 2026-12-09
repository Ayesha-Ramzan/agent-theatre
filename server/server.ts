// HTTP + WebSocket server. Binds to 127.0.0.1 only: transcripts never leave the machine.

import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import type { ClientMessage, ServerMessage } from '../shared/events.js'
import { listSessions, SessionTail, sessionPath, DEFAULT_ROOT } from './sessions.js'
import { GeminiSessionTail, listProviderSessions, type ProviderRoots, type ProviderSession } from './providerSessions.js'
import { historyBefore, rerunPrompt, toSteps } from '../shared/runDebug.js'
import { isDirectory, MAX_PROMPT, RERUN_PROVIDERS, RerunError, RerunManager, type RerunProvider } from './rerun.js'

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
  providerRoots?: ProviderRoots
  /** Lets the browser start headless agent re-runs. Off by default. */
  allowRerun?: boolean
  rerunStore?: string
  rerunBins?: Partial<Record<RerunProvider, string>>
}

const MAX_BODY = 64 * 1024

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return reject(new RerunError(415, 'Send JSON.'))
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new RerunError(413, 'Request is too large.'))
        req.destroy()
      } else chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (body && typeof body === 'object' && !Array.isArray(body)) resolve(body)
        else reject(new RerunError(400, 'Expected a JSON object.'))
      } catch {
        reject(new RerunError(400, 'Invalid JSON.'))
      }
    })
    req.on('error', reject)
  })
}

function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function isLoopbackHost(host: string | undefined) {
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host ?? '')
}

function isLocalRequest(req: IncomingMessage) {
  const { host, origin, 'sec-fetch-site': site } = req.headers
  // A dev proxy preserves the browser's Host. Keep native local clients working
  // while requiring browser requests to come from the page that serves the UI.
  return isLoopbackHost(host) && (!origin || origin === `http://${host}`) && site !== 'cross-site' && site !== 'same-site'
}

function serveStatic(webDir: string, req: IncomingMessage, res: ServerResponse) {
  let url: string
  try {
    url = decodeURIComponent((req.url ?? '/').split('?')[0])
  } catch {
    return json(res, 400, { error: 'invalid URL' })
  }
  let file = join(webDir, url)
  const fromWeb = relative(webDir, file)
  if (fromWeb === '..' || fromWeb.startsWith(`..${sep}`) || isAbsolute(fromWeb)) {
    return json(res, 403, { error: 'forbidden' })
  }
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
  function catalog(full = false): ProviderSession[] {
    const limit = full ? 500 : 60
    const claude = listSessions(root, limit).flatMap((session) => {
      const path = sessionPath(session.id, root)
      return path ? [{ session, path }] : []
    })
    const other = listProviderSessions(opts.providerRoots ?? {}, limit)
    return [...claude, ...other].sort((a, b) => b.session.updated - a.session.updated).slice(0, limit)
  }

  function makeTail(source: ProviderSession) {
    const { session, path } = source
    return session.agent === 'gemini-cli' ? new GeminiSessionTail(session.id, path) : new SessionTail(session.id, path, session.agent)
  }

  const reruns = new RerunManager(opts.rerunStore, opts.rerunBins)

  /** Validates a re-run request against the recorded session and returns everything needed to run it. */
  function planRerun(body: Record<string, unknown>) {
    const { session, stepId, text, history } = body
    if (typeof session !== 'string' || !/^[\w-]+$/.test(session)) throw new RerunError(400, 'Unknown session.')
    if (typeof stepId !== 'string' || !stepId) throw new RerunError(400, 'Pick a prompt step to edit.')
    if (typeof text !== 'string' || !text.trim()) throw new RerunError(400, 'The edited prompt is empty.')
    if (text.length > MAX_PROMPT) throw new RerunError(413, `Keep the prompt under ${MAX_PROMPT} characters.`)
    const source = catalog(true).find((s) => s.session.id === session)
    if (!source) throw new RerunError(404, 'Session not found.')
    const provider = source.session.agent as RerunProvider
    if (!RERUN_PROVIDERS.includes(provider)) throw new RerunError(400, 'This agent cannot be re-run.')
    const steps = toSteps(makeTail(source).backlog())
    const step = steps.find((s) => s.id === stepId)
    if (!step?.editable) throw new RerunError(400, 'Only prompts you typed can be edited and re-run.')
    if (!source.session.projectFromLog) throw new RerunError(409, 'This transcript does not record its project folder, so it cannot be re-run safely.')
    const turns = history === true ? historyBefore(steps, step.index) : []
    const prompt = rerunPrompt(text.trim(), turns)
    if (prompt.length > MAX_PROMPT * 4) throw new RerunError(413, 'The replayed history is too long. Re-run without earlier turns.')
    return { parent: session, stepId, stepIndex: step.index, provider, project: source.session.project, text: text.trim(), history: turns.length > 0, prompt }
  }

  async function rerunApi(req: IncomingMessage, res: ServerResponse, url: string) {
    try {
      if (url === '/api/reruns' && req.method === 'GET') return json(res, 200, { enabled: !!opts.allowRerun, forks: reruns.list() })
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
      if (url === '/api/reruns/preview') {
        const plan = planRerun(await readJson(req))
        return json(res, 200, {
          enabled: !!opts.allowRerun,
          provider: plan.provider,
          project: plan.project,
          projectExists: isDirectory(plan.project),
          command: reruns.preview(plan.provider, plan.prompt),
          copyCommand: reruns.copyCommand(plan.provider, plan.project, plan.prompt),
          prompt: plan.prompt,
          approximate: plan.history,
        })
      }
      if (url === '/api/reruns') {
        if (!opts.allowRerun) return json(res, 403, { error: 'Re-runs are off. Restart Agent Theatre with --allow-rerun to enable them.' })
        return json(res, 202, reruns.start(planRerun(await readJson(req))))
      }
      const cancel = url.match(/^\/api\/reruns\/(fork-[\w-]+)\/cancel$/)
      if (cancel) {
        const record = reruns.cancel(cancel[1])
        return record ? json(res, 200, record) : json(res, 404, { error: 'not found' })
      }
      return json(res, 404, { error: 'not found' })
    } catch (e) {
      if (e instanceof RerunError) return json(res, e.code, { error: e.message })
      return json(res, 500, { error: 'Re-run failed to start.' })
    }
  }

  const server = createServer((req, res) => {
    if (!isLoopbackHost(req.headers.host)) return json(res, 403, { error: 'forbidden' })
    const url = (req.url ?? '/').split('?')[0]
    if (url.startsWith('/api/') && !isLocalRequest(req)) {
      return json(res, 403, { error: 'forbidden' })
    }
    if (url === '/api/reruns' || url.startsWith('/api/reruns/')) return void rerunApi(req, res, url)
    if (url === '/api/sessions') return json(res, 200, catalog().map(({ session }) => session))
    const m = url.match(/^\/api\/sessions\/([\w-]+)$/)
    if (m) {
      const source = catalog(true).find(({ session }) => session.id === m[1])
      if (!source) return json(res, 404, { error: 'session not found' })
      return json(res, 200, { session: source.session, events: makeTail(source).backlog() })
    }
    serveStatic(opts.webDir, req, res)
  })

  const wss = new WebSocketServer({
    server,
    path: '/live',
    maxPayload: 4096,
    verifyClient: ({ req }, done) => done(isLocalRequest(req), 403, 'Forbidden'),
  })

  wss.on('connection', (ws: WebSocket) => {
    let mode: string = 'latest'
    let tail: ReturnType<typeof makeTail> | null = null
    let selected: ProviderSession | undefined
    let sources = catalog()
    const sessions = () => sources.map(({ session }) => session)
    const latest = () => sources[0]?.session.id ?? null

    const send = (msg: ServerMessage) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg))

    const follow = (id: string | null) => {
      if (!id || tail?.id === id) return
      const source = sources.find(({ session }) => session.id === id) ?? catalog(true).find(({ session }) => session.id === id)
      if (!source) return
      selected = source
      tail = makeTail(source)
      send({ type: 'session', session: source.session, backlog: tail.backlog() })
    }

    send({ type: 'hello', following: latest(), sessions: sessions() })
    follow(latest())

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data)) as ClientMessage
        if (msg?.type === 'follow' && typeof msg.session === 'string') {
          mode = msg.session
          follow(mode === 'latest' ? latest() : mode)
        }
      } catch {
        /* ignore bad input */
      }
    })

    const poll = setInterval(() => {
      if (!tail) return
      if (tail instanceof GeminiSessionTail) {
        const { events, reset } = tail.pollUpdate()
        if (reset && selected) send({ type: 'session', session: selected.session, backlog: events })
        else if (events.length) send({ type: 'events', events })
      } else {
        const events = tail.poll()
        if (events.length) send({ type: 'events', events })
      }
    }, POLL_MS)

    const refresh = setInterval(() => {
      sources = catalog()
      send({ type: 'sessions', sessions: sessions() })
      // in "latest" mode, jump to whichever session is being written to now
      if (mode === 'latest' && sources[0]?.session.live && latest() !== tail?.id) {
        follow(latest())
      }
    }, LIST_MS)

    ws.on('close', () => {
      clearInterval(poll)
      clearInterval(refresh)
    })
    ws.on('error', () => {
      // ws closes malformed connections and clears their polling on 'close'.
    })
  })

  server.on('close', () => reruns.stopAll())
  server.listen(opts.port, opts.host)
  return server
}
