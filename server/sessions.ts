// Finds Claude Code sessions on disk and tails them (plus their subagents).

import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { StringDecoder } from 'node:string_decoder'
import type { SessionInfo, TheatreEvent } from '../shared/events.js'
import { newState, parseLine } from './parser.js'
import { newCodexRolloutState, parseCodexRolloutLine } from './providerParsers.js'

export const DEFAULT_ROOT = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects')
const LIVE_MS = 2 * 60_000
const MAX_BACKLOG = 4000
const MAX_CODEX_READ_BYTES = 8 * 1024 * 1024

function readBytes(fd: number, start: number, length: number): Buffer {
  const buf = Buffer.alloc(length)
  return buf.subarray(0, readSync(fd, buf, 0, length, start))
}

function readSlice(path: string, start: number, length: number): string {
  const fd = openSync(path, 'r')
  try {
    return readBytes(fd, start, length).toString('utf8')
  } finally {
    closeSync(fd)
  }
}

function entries(path: string): string[] {
  try {
    return readdirSync(path)
  } catch {
    return []
  }
}

function fileStats(path: string) {
  try {
    const stats = statSync(path)
    return stats.isFile() ? stats : undefined
  } catch {
    return undefined
  }
}

// ------------------------------------------------------------ discovery

const infoCache = new Map<string, { mtime: number; info: SessionInfo }>()

function describe(path: string, id: string, projectDir: string): SessionInfo | undefined {
  const st = fileStats(path)
  if (!st) return undefined
  const cached = infoCache.get(path)
  const live = Date.now() - st.mtimeMs < LIVE_MS
  if (cached && cached.mtime === st.mtimeMs) return { ...cached.info, live }

  let head: string
  let tail: string
  try {
    head = readSlice(path, 0, Math.min(st.size, 64 * 1024))
    const tailStart = Math.max(0, st.size - 512 * 1024)
    tail = readSlice(path, tailStart, st.size - tailStart)
  } catch {
    return undefined
  }

  const cwd = head.match(/"cwd":"((?:[^"\\]|\\.)*)"/)?.[1]
  let title = ''
  for (const re of [/"aiTitle":"((?:[^"\\]|\\.)*)"/g, /"lastPrompt":"((?:[^"\\]|\\.)*)"/g]) {
    const all = [...head.matchAll(re), ...tail.matchAll(re)]
    if (all.length) {
      title = all[all.length - 1][1]
      break
    }
  }
  const decodeField = (field: string) => {
    try {
      return JSON.parse(`"${field}"`) as string
    } catch {
      return field
    }
  }
  const info: SessionInfo = {
    id,
    agent: 'claude-code',
    project: cwd ? decodeField(cwd) : projectDir.replace(/-/g, '/'),
    projectFromLog: !!cwd,
    title: decodeField(title).slice(0, 120) || 'Untitled session',
    updated: st.mtimeMs,
    size: st.size,
    live,
  }
  infoCache.set(path, { mtime: st.mtimeMs, info })
  return info
}

const pathsByRoot = new Map<string, Map<string, string>>()

export function listSessions(root = DEFAULT_ROOT, limit = 60): SessionInfo[] {
  root = resolve(root)
  const found: { path: string; id: string; dir: string; mtime: number }[] = []
  for (const dir of entries(root)) {
    const d = join(root, dir)
    for (const f of entries(d)) {
      if (!f.endsWith('.jsonl')) continue
      const p = join(d, f)
      const st = fileStats(p)
      if (!st?.size) continue
      found.push({ path: p, id: f.slice(0, -6), dir, mtime: st.mtimeMs })
    }
  }
  found.sort((a, b) => b.mtime - a.mtime)
  const paths = new Map<string, string>()
  for (const f of found) {
    if (!paths.has(f.id)) paths.set(f.id, f.path)
  }
  pathsByRoot.set(root, paths)
  const sessions: SessionInfo[] = []
  for (const f of found) {
    if (sessions.length >= limit) break
    if (paths.get(f.id) !== f.path) continue
    const info = describe(f.path, f.id, f.dir)
    if (info) sessions.push(info)
  }
  return sessions
}

export function sessionPath(id: string, root = DEFAULT_ROOT): string | undefined {
  if (!/^[\w-]+$/.test(id)) return undefined
  root = resolve(root)
  const cached = pathsByRoot.get(root)?.get(id)
  if (cached && fileStats(cached)) return cached
  listSessions(root)
  return pathsByRoot.get(root)?.get(id)
}

// ------------------------------------------------------------ tailing

class FileTail {
  private offset = 0
  private partial = ''
  private skipPartial = false
  private fileId?: string
  private decoder = new StringDecoder('utf8')
  private parse: (line: string, session: string) => TheatreEvent[]
  constructor(
    readonly path: string,
    readonly agent: string,
    private readonly provider = 'claude-code',
  ) {
    this.parse = this.newParser()
  }

  private newParser() {
    if (this.provider === 'codex') {
      const state = newCodexRolloutState()
      return (line: string, session: string) => parseCodexRolloutLine(line, session, state)
    }
    const state = newState()
    return (line: string, session: string) => parseLine(line, session, this.agent, state)
  }

  read(session: string): TheatreEvent[] {
    let fd: number | undefined
    let chunk: Buffer
    try {
      fd = openSync(this.path, 'r')
      const stats = fstatSync(fd)
      if (!stats.isFile()) return []
      const fileId = `${stats.dev}:${stats.ino}`
      if (fileId !== this.fileId || stats.size < this.offset) {
        this.fileId = fileId
        this.offset = this.provider === 'codex' ? Math.max(0, stats.size - MAX_CODEX_READ_BYTES) : 0
        this.skipPartial = this.offset > 0
        this.partial = ''
        this.decoder = new StringDecoder('utf8')
        this.parse = this.newParser()
        if (this.skipPartial) {
          const prefix = readBytes(fd, 0, 256 * 1024).toString('utf8')
          const newline = prefix.indexOf('\n')
          if (newline >= 0) this.parse(prefix.slice(0, newline), session)
        }
      }
      if (stats.size === this.offset) return []
      const remaining = stats.size - this.offset
      chunk = readBytes(fd, this.offset, this.provider === 'codex' ? Math.min(remaining, MAX_CODEX_READ_BYTES) : remaining)
    } catch {
      return []
    } finally {
      if (fd !== undefined) closeSync(fd)
    }
    this.offset += chunk.length
    const lines = (this.partial + this.decoder.write(chunk)).split('\n')
    this.partial = lines.pop() ?? ''
    if (this.skipPartial && lines.length) {
      lines.shift()
      this.skipPartial = false
    }
    return lines.flatMap((line) => line.trim() ? this.parse(line, session) : [])
  }
}

/** Follows one session: the main transcript plus any subagent transcripts. */
export class SessionTail {
  private files = new Map<string, FileTail>()
  private announced = new Set<string>()

  constructor(
    readonly id: string,
    readonly path: string,
    private readonly provider = 'claude-code',
  ) {
    this.files.set(path, new FileTail(path, 'main', provider))
  }

  private discoverSubagents(): TheatreEvent[] {
    const dir = join(this.path.slice(0, -6), 'subagents')
    const out: TheatreEvent[] = []
    for (const f of entries(dir)) {
      if (!f.endsWith('.jsonl')) continue
      const p = join(dir, f)
      if (this.files.has(p) || !fileStats(p)) continue
      const agent = f.replace(/^agent-/, '').replace(/\.jsonl$/, '')
      this.files.set(p, new FileTail(p, agent))
      if (this.announced.has(agent)) continue
      this.announced.add(agent)
      let meta: Record<string, any> = {}
      try {
        const data = JSON.parse(readFileSync(p.replace(/\.jsonl$/, '.meta.json'), 'utf8'))
        if (data && typeof data === 'object') meta = data
      } catch {
        /* meta is optional */
      }
      let ts = Date.now()
      try {
        ts = Date.parse(JSON.parse(readSlice(p, 0, 64 * 1024).split('\n')[0]).timestamp) || ts
      } catch {
        /* use now */
      }
      out.push({
        id: `sub:${agent}`,
        ts: ts - 1,
        session: this.id,
        agent,
        kind: 'subagent_start',
        label: meta.description ?? 'Helper agent',
        agentType: meta.agentType,
      })
    }
    return out
  }

  /** New events since the last call, oldest first. */
  poll(): TheatreEvent[] {
    const events = this.provider === 'claude-code' ? this.discoverSubagents() : []
    for (const f of this.files.values()) events.push(...f.read(this.id))
    return events.sort((a, b) => a.ts - b.ts)
  }

  /** Everything so far (first call), capped to the most recent events. */
  backlog(): TheatreEvent[] {
    const all = this.poll()
    return all.length > MAX_BACKLOG ? all.slice(-MAX_BACKLOG) : all
  }
}
