// Finds Claude Code sessions on disk and tails them (plus their subagents).

import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { SessionInfo, TheatreEvent } from '../shared/events.js'
import { newState, parseLine, type ParseState } from './parser.js'

export const DEFAULT_ROOT = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects')
const LIVE_MS = 2 * 60_000
const MAX_BACKLOG = 4000

function readSlice(path: string, start: number, length: number): string {
  const fd = openSync(path, 'r')
  try {
    const buf = Buffer.alloc(length)
    const n = readSync(fd, buf, 0, length, start)
    return buf.subarray(0, n).toString('utf8')
  } finally {
    closeSync(fd)
  }
}

// ------------------------------------------------------------ discovery

const infoCache = new Map<string, { mtime: number; info: SessionInfo }>()

function describe(path: string, id: string, projectDir: string): SessionInfo {
  const st = statSync(path)
  const cached = infoCache.get(path)
  const live = Date.now() - st.mtimeMs < LIVE_MS
  if (cached && cached.mtime === st.mtimeMs) return { ...cached.info, live }

  const head = readSlice(path, 0, Math.min(st.size, 64 * 1024))
  const tailStart = Math.max(0, st.size - 512 * 1024)
  const tail = readSlice(path, tailStart, st.size - tailStart)

  const cwd = head.match(/"cwd":"((?:[^"\\]|\\.)*)"/)?.[1]
  let title = ''
  for (const re of [/"aiTitle":"((?:[^"\\]|\\.)*)"/g, /"lastPrompt":"((?:[^"\\]|\\.)*)"/g]) {
    const all = [...tail.matchAll(re), ...head.matchAll(re)]
    if (all.length) {
      title = all[all.length - 1][1]
      break
    }
  }
  try {
    title = JSON.parse(`"${title}"`)
  } catch {
    /* keep raw */
  }
  const info: SessionInfo = {
    id,
    agent: 'claude-code',
    project: cwd ? JSON.parse(`"${cwd}"`) : projectDir.replace(/-/g, '/'),
    title: title.slice(0, 120) || 'Untitled session',
    updated: st.mtimeMs,
    size: st.size,
    live,
  }
  infoCache.set(path, { mtime: st.mtimeMs, info })
  return info
}

const pathById = new Map<string, string>()

export function listSessions(root = DEFAULT_ROOT, limit = 60): SessionInfo[] {
  if (!existsSync(root)) return []
  const found: { path: string; id: string; dir: string; mtime: number }[] = []
  for (const dir of readdirSync(root)) {
    const d = join(root, dir)
    let files: string[]
    try {
      files = readdirSync(d)
    } catch {
      continue
    }
    for (const f of files) {
      if (!f.endsWith('.jsonl')) continue
      const p = join(d, f)
      const st = statSync(p)
      if (st.size < 200) continue
      found.push({ path: p, id: f.slice(0, -6), dir, mtime: st.mtimeMs })
    }
  }
  found.sort((a, b) => b.mtime - a.mtime)
  return found.slice(0, limit).map((f) => {
    pathById.set(f.id, f.path)
    return describe(f.path, f.id, f.dir)
  })
}

export function sessionPath(id: string, root = DEFAULT_ROOT): string | undefined {
  if (!/^[\w-]+$/.test(id)) return undefined
  if (!pathById.has(id)) listSessions(root, 500)
  return pathById.get(id)
}

// ------------------------------------------------------------ tailing

class FileTail {
  offset = 0
  partial = ''
  state: ParseState = newState()
  constructor(
    readonly path: string,
    readonly agent: string,
  ) {}

  read(session: string): TheatreEvent[] {
    let size: number
    try {
      size = statSync(this.path).size
    } catch {
      return []
    }
    if (size < this.offset) {
      // file was rewritten: start over
      this.offset = 0
      this.partial = ''
    }
    if (size === this.offset) return []
    const chunk = readSlice(this.path, this.offset, size - this.offset)
    this.offset = size
    const lines = (this.partial + chunk).split('\n')
    this.partial = lines.pop() ?? ''
    return lines.flatMap((l) => (l.trim() ? parseLine(l, session, this.agent, this.state) : []))
  }
}

/** Follows one session: the main transcript plus any subagent transcripts. */
export class SessionTail {
  private files = new Map<string, FileTail>()
  private announced = new Set<string>()

  constructor(
    readonly id: string,
    readonly path: string,
  ) {
    this.files.set(path, new FileTail(path, 'main'))
  }

  private discoverSubagents(): TheatreEvent[] {
    const dir = join(this.path.slice(0, -6), 'subagents')
    if (!existsSync(dir)) return []
    const out: TheatreEvent[] = []
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.jsonl')) continue
      const p = join(dir, f)
      if (this.files.has(p)) continue
      const agent = f.replace(/^agent-/, '').replace(/\.jsonl$/, '')
      this.files.set(p, new FileTail(p, agent))
      if (this.announced.has(agent)) continue
      this.announced.add(agent)
      let meta: Record<string, any> = {}
      try {
        meta = JSON.parse(readFileSync(p.replace(/\.jsonl$/, '.meta.json'), 'utf8'))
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
    const events = this.discoverSubagents()
    for (const f of this.files.values()) events.push(...f.read(this.id))
    return events.sort((a, b) => a.ts - b.ts)
  }

  /** Everything so far (first call), capped to the most recent events. */
  backlog(): TheatreEvent[] {
    const all = this.poll()
    return all.length > MAX_BACKLOG ? all.slice(-MAX_BACKLOG) : all
  }
}
