// Edit-and-re-run: starts a coding agent headless with an edited prompt and links the new run
// (its own transcript, found by normal discovery) back to the step it was forked from.
//
// Safety: callers must opt in (`--allow-rerun`). Commands are spawned without a shell, the
// prompt goes through stdin or a single `--prompt=` argument, and no permission-bypass flags
// are ever added: each agent keeps its own default (non-interactive) permission rules.

import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'

export type RerunProvider = 'claude-code' | 'codex' | 'gemini-cli'
export const RERUN_PROVIDERS: RerunProvider[] = ['claude-code', 'codex', 'gemini-cli']

export const DEFAULT_STORE = join(homedir(), '.agent-theatre')
export const MAX_PROMPT = 20_000
const MAX_FORKS = 200
const TIMEOUT_MS = 15 * 60_000
const MAX_LINE = 1024 * 1024

export type ForkStatus = 'running' | 'done' | 'failed' | 'cancelled'

export interface ForkRecord {
  id: string
  parent: string // session id the run was forked from
  stepId: string
  stepIndex: number
  provider: RerunProvider
  project: string
  text: string // the edited prompt step
  history: boolean // earlier turns were replayed as context (approximate)
  command: string // display form, prompt elided
  child?: string // session id of the new run, as listed by /api/sessions
  status: ForkStatus
  error?: string
  exitCode?: number | null
  startedAt: number
  endedAt?: number
}

export interface Invocation {
  bin: string
  args: string[]
  stdin?: string
  display: string
}

export class RerunError extends Error {
  constructor(readonly code: number, message: string) {
    super(message)
  }
}

const DEFAULT_BINS: Record<RerunProvider, string> = { 'claude-code': 'claude', codex: 'codex', 'gemini-cli': 'gemini' }

/** The headless command for a provider. The prompt never becomes a separate flag-like argument. */
export function invocation(provider: RerunProvider, prompt: string, bins: Partial<Record<RerunProvider, string>> = {}): Invocation {
  const bin = bins[provider] ?? DEFAULT_BINS[provider]
  switch (provider) {
    case 'claude-code': {
      const args = ['-p', '--output-format', 'stream-json', '--verbose']
      return { bin, args, stdin: prompt, display: `${bin} ${args.join(' ')} < prompt` }
    }
    case 'codex': {
      const args = ['exec', '--json', '-']
      return { bin, args, stdin: prompt, display: `${bin} ${args.join(' ')} < prompt` }
    }
    case 'gemini-cli': {
      const args = ['--output-format', 'stream-json', `--prompt=${prompt}`]
      return { bin, args, display: `${bin} --output-format stream-json --prompt=<prompt>` }
    }
  }
}

/** The new run's session id, from the first lines a headless CLI prints. */
export function childSessionId(provider: RerunProvider, line: string): string | undefined {
  let o: Record<string, unknown>
  try {
    o = JSON.parse(line)
  } catch {
    return undefined
  }
  if (!o || typeof o !== 'object') return undefined
  let raw: unknown
  if (provider === 'claude-code' && o.type === 'system' && o.subtype === 'init') raw = o.session_id
  else if (provider === 'codex' && o.type === 'thread.started') raw = o.thread_id
  else if (provider === 'gemini-cli' && o.type === 'init') raw = o.session_id
  if (typeof raw !== 'string' || !/^[\w-]{1,200}$/.test(raw)) return undefined
  return provider === 'claude-code' ? raw : `${provider}-${raw}`
}

export function isDirectory(path: string) {
  try {
    return isAbsolute(path) && statSync(path).isDirectory()
  } catch {
    return false
  }
}

export interface StartRequest {
  parent: string
  stepId: string
  stepIndex: number
  provider: RerunProvider
  project: string
  text: string
  history: boolean
  prompt: string
}

const GRACE_MS = 5000
const MAX_ARG_BYTES = 100_000 // one argv entry is limited to 128 KiB on Linux

/** Single-quotes a value for a POSIX shell, so a pasted command runs nothing extra. */
export const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`

/** A command the user can paste into a shell to run the same re-run by hand. */
export function copyCommand(provider: RerunProvider, project: string, prompt: string, bins: Partial<Record<RerunProvider, string>> = {}) {
  const call = invocation(provider, prompt, bins)
  const cd = `cd ${shellQuote(project)} && `
  if (call.stdin !== undefined) return `${cd}printf '%s' ${shellQuote(call.stdin)} | ${[call.bin, ...call.args].map(shellQuote).join(' ')}`
  return cd + [call.bin, ...call.args].map(shellQuote).join(' ')
}

/** Kills the agent and every process it started (it leads its own process group). */
function killTree(child: ChildProcess, signal: NodeJS.Signals) {
  try {
    if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, signal)
    else child.kill(signal)
  } catch {
    child.kill(signal)
  }
}

// Agents must not outlive Agent Theatre: stop them when the process exits.
const managers = new Set<RerunManager>()
let exitHooked = false
function hookExit(manager: RerunManager) {
  managers.add(manager)
  if (exitHooked) return
  exitHooked = true
  process.once('exit', () => { for (const m of managers) m.stopAll('SIGKILL') })
}

type Job = { child: ChildProcess; finish: (status: ForkStatus, error?: string, exitCode?: number | null) => void }

export class RerunManager {
  private forks: ForkRecord[] = []
  // A job holds the slot until its process has really closed, not just until it was asked to stop.
  private running = new Map<string, Job>()
  private readonly file: string

  constructor(
    readonly storeDir = DEFAULT_STORE,
    private readonly bins: Partial<Record<RerunProvider, string>> = {},
    private readonly timeoutMs = TIMEOUT_MS,
  ) {
    this.file = join(storeDir, 'forks.json')
    this.forks = this.load().map((f) =>
      // a server restart loses its child processes: nothing is still running
      f.status === 'running' ? { ...f, status: 'failed', error: 'Agent Theatre stopped before the run finished.' } : f,
    )
    hookExit(this)
  }

  private load(): ForkRecord[] {
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf8'))
      return Array.isArray(data) ? data.filter((f) => f && typeof f.id === 'string' && typeof f.parent === 'string') : []
    } catch {
      return []
    }
  }

  list(): ForkRecord[] {
    return [...this.forks].reverse()
  }

  get(id: string) {
    return this.forks.find((f) => f.id === id)
  }

  preview(provider: RerunProvider, prompt: string) {
    return invocation(provider, prompt, this.bins).display
  }

  copyCommand(provider: RerunProvider, project: string, prompt: string) {
    return copyCommand(provider, project, prompt, this.bins)
  }

  start(req: StartRequest): ForkRecord {
    if (this.running.size) throw new RerunError(409, 'Another re-run is still going. Wait for it or cancel it first.')
    if (!isDirectory(req.project)) throw new RerunError(409, 'The original project folder no longer exists on this machine.')
    const call = invocation(req.provider, req.prompt, this.bins)
    if (call.args.some((arg) => Buffer.byteLength(arg) > MAX_ARG_BYTES)) {
      throw new RerunError(413, 'The prompt is too long for this agent’s command line. Shorten it or re-run without earlier turns.')
    }
    const record: ForkRecord = {
      id: `fork-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      parent: req.parent,
      stepId: req.stepId,
      stepIndex: req.stepIndex,
      provider: req.provider,
      project: req.project,
      text: req.text,
      history: req.history,
      command: call.display,
      status: 'running',
      startedAt: Date.now(),
    }

    let child: ChildProcess
    try {
      child = spawn(call.bin, call.args, {
        cwd: req.project,
        shell: false,
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
        env: process.env,
      })
    } catch (e) {
      throw new RerunError(500, `Could not start the agent: ${(e as Error).message}`)
    }
    this.forks.push(record)
    if (this.forks.length > MAX_FORKS) this.forks = this.forks.slice(-MAX_FORKS)
    this.save()

    let partial = ''
    let stderr = ''
    const finish = (status: ForkStatus, error?: string, exitCode?: number | null) => {
      if (record.status !== 'running') return
      clearTimeout(timer)
      record.status = status
      record.endedAt = Date.now()
      if (error) record.error = error.slice(0, 500)
      if (exitCode !== undefined) record.exitCode = exitCode
      this.save()
    }
    const release = () => {
      clearTimeout(timer)
      this.running.delete(record.id)
    }
    const timer = setTimeout(() => {
      finish('failed', `Timed out after ${Math.round(this.timeoutMs / 60000)} minutes.`)
      this.stop(record.id)
    }, this.timeoutMs)
    timer.unref()
    this.running.set(record.id, { child, finish })

    child.stdout!.setEncoding('utf8')
    child.stdout!.on('data', (chunk: string) => {
      if (record.child) return // id found: the transcript on disk is the record from here on
      const lines = (partial + chunk).split('\n')
      partial = (lines.pop() ?? '').slice(-MAX_LINE)
      for (const line of lines) {
        const id = childSessionId(req.provider, line)
        if (id) {
          record.child = id
          this.save()
          break
        }
      }
    })
    child.stderr!.setEncoding('utf8')
    child.stderr!.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000)
    })
    child.stdin!.on('error', () => { /* the agent may exit before reading stdin */ })
    child.stdin!.end(call.stdin ?? '')
    child.on('error', (e: NodeJS.ErrnoException) => {
      finish('failed', e.code === 'ENOENT' ? `"${call.bin}" was not found on PATH.` : e.message)
      if (child.pid === undefined) release() // never started: no 'close' will free the slot
    })
    child.on('close', (code) => {
      if (code === 0) finish('done', undefined, code)
      else finish('failed', stderr.trim() || `Exited with code ${code}.`, code)
      release()
    })
    return record
  }

  /** Asks the agent's process group to stop, then forces it after a grace period. */
  private stop(id: string, signal: NodeJS.Signals = 'SIGTERM') {
    const job = this.running.get(id)
    if (!job) return
    killTree(job.child, signal)
    if (signal !== 'SIGKILL') {
      setTimeout(() => { if (this.running.get(id) === job) killTree(job.child, 'SIGKILL') }, GRACE_MS).unref()
    }
  }

  cancel(id: string): ForkRecord | undefined {
    const job = this.running.get(id)
    if (job) {
      job.finish('cancelled')
      this.stop(id)
    }
    return this.get(id)
  }

  stopAll(signal: NodeJS.Signals = 'SIGTERM') {
    for (const [id, job] of this.running) {
      job.finish('cancelled', 'Agent Theatre stopped.')
      this.stop(id, signal)
    }
  }

  private save() {
    try {
      mkdirSync(this.storeDir, { recursive: true, mode: 0o700 })
      // Merge with the file so another Agent Theatre instance's forks are kept.
      const mine = new Set(this.forks.map((f) => f.id))
      const merged = [...this.load().filter((f) => !mine.has(f.id)), ...this.forks]
        .sort((a, b) => a.startedAt - b.startedAt)
        .slice(-MAX_FORKS)
      const tmp = `${this.file}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(merged, null, 1), { mode: 0o600 })
      renameSync(tmp, this.file)
    } catch {
      /* forks stay in memory if the store is not writable */
    }
  }
}
