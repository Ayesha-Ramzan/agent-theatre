// Data access for the Run Debugger. Uses the local server, or bundled demo runs in the static build.

import type { SessionInfo, TheatreEvent } from '../../../shared/events'

export const STATIC = import.meta.env.MODE === 'demo'

export type ForkStatus = 'running' | 'done' | 'failed' | 'cancelled'
export interface ForkRecord {
  id: string
  parent: string
  stepId: string
  stepIndex: number
  provider: string
  project: string
  text: string
  history: boolean
  command: string
  child?: string
  status: ForkStatus
  error?: string
  startedAt: number
  endedAt?: number
}

export interface RerunPreview {
  enabled: boolean
  provider: string
  project: string
  projectExists: boolean
  command: string
  copyCommand: string // shell-quoted, ready to paste
  prompt: string
  approximate: boolean
}

export interface RunData { session: SessionInfo; events: TheatreEvent[] }

const DEMO_RUNS: Record<string, string> = { demo: 'demo.json', 'demo-fork': 'demo-fork.json' }

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${response.status}`)
  return body as T
}

const postJson = <T>(url: string, body: unknown) =>
  getJson<T>(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export async function listRuns(): Promise<SessionInfo[]> {
  if (STATIC) return Promise.all(Object.keys(DEMO_RUNS).map(async (id) => (await loadRun(id)).session))
  return getJson<SessionInfo[]>('/api/sessions')
}

export async function loadRun(id: string): Promise<RunData> {
  const url = STATIC ? `${import.meta.env.BASE_URL}${DEMO_RUNS[id] ?? 'demo.json'}` : `/api/sessions/${encodeURIComponent(id)}`
  const data = await getJson<Partial<RunData>>(url)
  if (!data.session || !Array.isArray(data.events)) throw new Error('Invalid run data')
  return data as RunData
}

/** Forks of runs, newest first. The static build links its synthetic fork to the demo. */
export async function listForks(): Promise<{ enabled: boolean; forks: ForkRecord[] }> {
  if (STATIC) {
    return {
      enabled: false,
      forks: [{
        id: 'fork-demo', parent: 'demo', stepId: 'demo-0', stepIndex: 0, provider: 'claude-code', project: '~/my-react-app',
        text: 'Add a dark mode toggle to the settings page. Respect the system theme and make sure the tests pass.',
        history: false, command: 'claude -p --output-format stream-json --verbose < prompt', child: 'demo-fork',
        status: 'done', startedAt: 0,
      }],
    }
  }
  return getJson('/api/reruns')
}

export const previewRerun = (session: string, stepId: string, text: string, history: boolean) =>
  postJson<RerunPreview>('/api/reruns/preview', { session, stepId, text, history })

export const startRerun = (session: string, stepId: string, text: string, history: boolean) =>
  postJson<ForkRecord>('/api/reruns', { session, stepId, text, history })

export const cancelRerun = (id: string) => postJson<ForkRecord>(`/api/reruns/${encodeURIComponent(id)}/cancel`, {})
