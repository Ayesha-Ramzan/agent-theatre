import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import type { SessionInfo, TheatreEvent } from '../shared/events.js'
import { codexRolloutMetadata, geminiSessionMetadata, parseGeminiSession } from './providerParsers.js'

export const DEFAULT_CODEX_ROOT = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions')
export const DEFAULT_GEMINI_ROOT = join(process.env.GEMINI_CLI_HOME || homedir(), '.gemini', 'tmp')

export type ProviderRoots = { codex?: string; gemini?: string }
type Provider = 'codex' | 'gemini-cli'
export type ProviderSession = { session: SessionInfo; path: string }
const MAX_GEMINI_BYTES = 32 * 1024 * 1024

function entries(path: string) {
  try { return readdirSync(path, { withFileTypes: true }) } catch { return [] }
}

function fileInfo(path: string) {
  try {
    const stats = statSync(path)
    if (stats.isFile() && stats.size) return stats
  } catch { /* The agent may move or delete a session while it is being listed. */ }
}

function codexPaths(root: string) {
  const paths: string[] = []
  for (const year of entries(root)) {
    if (!year.isDirectory() || !/^\d{4}$/.test(year.name)) continue
    const y = join(root, year.name)
    for (const month of entries(y)) {
      if (!month.isDirectory() || !/^\d{2}$/.test(month.name)) continue
      const m = join(y, month.name)
      for (const day of entries(m)) {
        if (!day.isDirectory() || !/^\d{2}$/.test(day.name)) continue
        const d = join(m, day.name)
        for (const file of entries(d)) {
          if (file.isFile() && /^rollout-.*\.jsonl$/.test(file.name)) paths.push(join(d, file.name))
        }
      }
    }
  }
  return paths
}

function geminiPaths(root: string) {
  return entries(root).flatMap((project) => {
    if (!project.isDirectory()) return []
    const chats = join(root, project.name, 'chats')
    return entries(chats).filter((file) => file.isFile() && /^session-.*\.jsonl?$/.test(file.name)).map((file) => join(chats, file.name))
  })
}

function readMetadata(path: string, provider: Provider, size: number) {
  try {
    if (provider === 'gemini-cli' && path.endsWith('.json')) {
      if (size > MAX_GEMINI_BYTES) return
      return geminiSessionMetadata(readFileSync(path, 'utf8'))
    }
    const fd = openSync(path, 'r')
    try {
      const buffer = Buffer.alloc(Math.min(size, 256 * 1024))
      const length = readSync(fd, buffer, 0, buffer.length, 0)
      const text = buffer.subarray(0, length).toString('utf8')
      return provider === 'codex' ? codexRolloutMetadata(text) : geminiSessionMetadata(text)
    } finally {
      closeSync(fd)
    }
  } catch { /* Ignore sessions removed or being rewritten. */ }
}

const metadataCache = new Map<string, { mtime: number; size: number; value: ReturnType<typeof readMetadata> }>()
const geminiSnapshots = new Map<string, { signature: string; events: TheatreEvent[] }>()

function sameEvent(left: TheatreEvent, right: TheatreEvent) {
  if (left.id !== right.id || left.kind !== right.kind) return false
  const a = Object.entries(left)
  return a.length === Object.keys(right).length && a.every(([key, value]) => Object.is(value, right[key as keyof TheatreEvent]))
}

export function listProviderSessions(roots: ProviderRoots, limit: number): ProviderSession[] {
  const candidates: { path: string; provider: Provider; size: number; updated: number }[] = []
  function add(paths: string[], provider: Provider) {
    for (const path of paths) {
      const stats = fileInfo(path)
      if (stats && (provider !== 'gemini-cli' || stats.size <= MAX_GEMINI_BYTES)) {
        candidates.push({ path, provider, size: stats.size, updated: stats.mtimeMs })
      }
    }
  }
  if (roots.codex) add(codexPaths(roots.codex), 'codex')
  if (roots.gemini) add(geminiPaths(roots.gemini), 'gemini-cli')
  candidates.sort((a, b) => b.updated - a.updated)

  const seen = new Set<string>()
  const sessions: ProviderSession[] = []
  for (const { path, provider, size, updated } of candidates) {
    if (sessions.length >= limit) break
    const cached = metadataCache.get(path)
    const metadata = cached?.mtime === updated && cached.size === size ? cached.value : readMetadata(path, provider, size)
    if (metadataCache.size >= 1000 && !metadataCache.has(path)) metadataCache.clear()
    metadataCache.set(path, { mtime: updated, size, value: metadata })
    if (!metadata || !/^[\w-]+$/.test(metadata.id)) continue
    const id = `${provider}-${metadata.id}`
    if (seen.has(id)) continue
    seen.add(id)
    sessions.push({
      path,
      session: {
        id, agent: provider, size, updated,
        title: metadata.title?.slice(0, 120) || (provider === 'codex' ? 'Codex session' : 'Gemini session'),
        project: metadata.project || basename(path),
        projectFromLog: !!metadata.project,
        live: Date.now() - updated < 120_000,
      },
    })
  }
  return sessions
}

export class GeminiSessionTail {
  private signature = ''
  private current: TheatreEvent[] = []
  constructor(readonly id: string, readonly path: string) {}

  backlog() {
    this.pollUpdate()
    return this.current.slice(-4000)
  }

  pollUpdate(): { events: TheatreEvent[]; reset?: true } {
    const stats = fileInfo(this.path)
    if (!stats || stats.size > MAX_GEMINI_BYTES) return { events: [] }
    const signature = `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeMs}`
    if (signature === this.signature) return { events: [] }
    try {
      const key = `${this.id}:${this.path}`
      let snapshot = geminiSnapshots.get(key)
      if (snapshot?.signature !== signature) {
        const text = readFileSync(this.path, 'utf8')
        if (!geminiSessionMetadata(text)) return { events: [] }
        snapshot = { signature, events: parseGeminiSession(text, this.id) }
        if (geminiSnapshots.size >= 8 && !geminiSnapshots.has(key)) {
          const oldest = geminiSnapshots.keys().next().value
          if (oldest !== undefined) geminiSnapshots.delete(oldest)
        }
        geminiSnapshots.set(key, snapshot)
      }
      const { events } = snapshot
      const previous = this.current
      this.signature = signature
      this.current = events
      const appendOnly = previous.length <= events.length && previous.every((event, index) => sameEvent(event, events[index]))
      return appendOnly ? { events: events.slice(previous.length) } : { events: events.slice(-4000), reset: true }
    } catch {
      return { events: [] }
    }
  }
}
