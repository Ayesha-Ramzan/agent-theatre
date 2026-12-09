import type { RunStep } from '../../../shared/runDebug'
import { CATEGORY } from '../theme'

export const fmtTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

export function fmtMs(ms: number) {
  if (ms < 1000) return `${ms} ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)} s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${Math.round(s % 60)}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

const KIND: Record<RunStep['kind'], { label: string; color: string }> = {
  prompt: { label: 'Prompt', color: '#c2552d' },
  command: { label: 'Command', color: '#a84522' },
  context: { label: 'Context', color: '#0f8b8d' },
  thinking: { label: 'Think', color: '#8a8fa0' },
  tool: { label: 'Tool', color: '#5b6b7f' },
  answer: { label: 'Answer', color: '#2f6f4f' },
  interrupt: { label: 'Stop', color: '#d92d20' },
  compact: { label: 'Compact', color: '#7a6a58' },
  subagent: { label: 'Helper', color: '#c94a72' },
  turn_end: { label: 'Turn end', color: '#9aa1ad' },
}

/** Badge text and colour for a step. Tools use their category colour. */
export function badge(step: RunStep) {
  if (step.kind === 'tool' && step.category) return { label: CATEGORY[step.category].label, color: CATEGORY[step.category].color }
  return KIND[step.kind]
}

export function stepStatus(step: RunStep): 'error' | 'pending' | 'ok' | undefined {
  if (step.kind === 'interrupt' || step.ok === false) return 'error'
  if (step.pending) return 'pending'
  if (step.ok) return 'ok'
}

export const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000)
  return m < 1 ? 'now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`
}
