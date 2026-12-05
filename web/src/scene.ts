// Folds the event stream into "what's on stage right now".

import type { TheatreEvent, ToolCategory } from '../../shared/events'
import { CATEGORY } from './theme'

export type Step = 'idle' | 'prompt' | 'context' | 'think' | 'act' | 'observe' | 'answer'
export type Spot = ToolCategory | 'center'

export interface Helper {
  id: string
  label: string
  type?: string
  doing: string
  last: number
  steps: number
}

export interface Scene {
  step: Step
  spot: Spot
  category?: ToolCategory
  bubble: string
  mood: 'calm' | 'focus' | 'happy' | 'oops' | 'wait'
  iteration: number
  prompt: string
  answer: string
  counts: Record<string, number>
  totalTools: number
  errors: number
  context: number // tokens in the context window right now
  output: number // total output tokens
  model?: string
  helpers: Record<string, Helper>
  skill?: { name: string; at: number }
  compacts: number
  turns: number
  /** last few things the agent did, newest last */
  recent: string[]
  /** most recent use of each station */
  last: Partial<Record<ToolCategory, { title: string; ts: number; ok?: boolean }>>
  lastTurnMs?: number
  current?: TheatreEvent
}

export const emptyScene = (): Scene => ({
  step: 'idle',
  spot: 'center',
  bubble: 'Waiting for a prompt…',
  mood: 'calm',
  iteration: 0,
  prompt: '',
  answer: '',
  counts: {},
  totalTools: 0,
  errors: 0,
  context: 0,
  output: 0,
  helpers: {},
  compacts: 0,
  turns: 0,
  recent: [],
  last: {},
})

const sceneTools = new Map<string, { category: ToolCategory; title: string }>()

const short = (s: string, n = 64) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

export function apply(s: Scene, e: TheatreEvent, toolNames = sceneTools): Scene {
  const n: Scene = { ...s, current: e }

  // helper (subagent) activity: update the helper, keep the main doodle at the door
  if (e.agent !== 'main') {
    const h = n.helpers[e.agent] ?? { id: e.agent, label: 'Helper', doing: '', last: e.ts, steps: 0 }
    const helper = { ...h, last: e.ts }
    if (e.kind === 'subagent_start') {
      helper.label = e.label
      helper.type = e.agentType
      helper.doing = 'Getting started…'
    } else if (e.kind === 'tool_call') {
      helper.doing = e.title
      helper.steps += 1
    } else if (e.kind === 'thinking') helper.doing = 'Thinking…'
    else if (e.kind === 'text') helper.doing = 'Writing a report back'
    n.helpers = { ...n.helpers, [e.agent]: helper }
    if (e.kind === 'usage') return n
    n.spot = 'agent'
    n.step = 'act'
    n.category = 'agent'
    n.mood = 'wait'
    n.bubble = `Waiting for my helper: ${short(helper.label, 40)}`
    return n
  }

  switch (e.kind) {
    case 'prompt':
      return {
        ...n,
        step: 'prompt',
        spot: 'center',
        category: undefined,
        prompt: e.text,
        answer: '',
        iteration: 0,
        mood: 'focus',
        bubble: `New task! "${short(e.text, 70)}"`,
      }
    case 'command':
      return { ...n, step: 'prompt', spot: 'center', mood: 'focus', bubble: `Slash command: /${e.name}` }
    case 'interrupt':
      return { ...n, step: 'idle', spot: 'center', mood: 'oops', bubble: 'You stopped me. Waiting for what next.' }
    case 'context':
      return { ...n, step: 'context', spot: e.source === 'skills' || e.source === 'skill_loaded' ? 'skill' : 'center', mood: 'calm', bubble: `Packing context: ${short(e.label, 50)}` }
    case 'thinking':
      return { ...n, step: 'think', spot: 'center', category: undefined, mood: 'focus', bubble: e.ms ? `Thinking… (${(e.ms / 1000).toFixed(1)}s)` : 'Thinking…' }
    case 'tool_call': {
      toolNames.set(e.toolId, { category: e.category, title: e.title })
      const counts = { ...n.counts, [e.category]: (n.counts[e.category] ?? 0) + 1 }
      return {
        ...n,
        step: 'act',
        spot: e.category,
        category: e.category,
        counts,
        totalTools: n.totalTools + 1,
        iteration: n.iteration + 1,
        mood: 'focus',
        bubble: short(e.title, 70),
        recent: [...n.recent, e.title].slice(-4),
        last: { ...n.last, [e.category]: { title: e.title, ts: e.ts } },
        skill: e.category === 'skill' ? { name: e.title.match(/"(.+)"/)?.[1] ?? 'skill', at: e.ts } : n.skill,
      }
    }
    case 'tool_result': {
      const t = toolNames.get(e.toolId)
      const prev = t && n.last[t.category]
      return {
        ...n,
        last: prev ? { ...n.last, [t!.category]: { ...prev, ok: e.ok } } : n.last,
        step: 'observe',
        errors: n.errors + (e.ok ? 0 : 1),
        mood: e.ok ? 'calm' : 'oops',
        bubble: e.ok
          ? `Got ${e.size > 1000 ? `${(e.size / 1000).toFixed(1)}k chars` : `${e.size} chars`} back${t ? ` from ${CATEGORY[t.category].station}` : ''}`
          : 'Hmm, that failed. Let me look at the error.',
      }
    }
    case 'text':
      return { ...n, step: 'answer', spot: 'center', category: undefined, answer: e.text, mood: 'happy', bubble: short(e.text.replace(/[#*`_>]/g, ''), 90) }
    case 'usage':
      return { ...n, context: e.input + e.cacheRead + e.cacheWrite, output: n.output + e.output, model: e.model ?? n.model }
    case 'compact':
      return { ...n, compacts: n.compacts + 1, step: 'context', mood: 'calm', bubble: 'Memory was full, so I summarized the conversation.' }
    case 'turn_end':
      return { ...n, step: 'idle', spot: 'center', category: undefined, turns: n.turns + 1, lastTurnMs: e.ms, mood: 'happy', bubble: `Done in ${(e.ms / 1000).toFixed(0)}s. Your turn!` }
    case 'subagent_start':
      return n
  }
  return n
}

/** How long an event stays on stage (ms) at 1× speed. */
export function dwell(e: TheatreEvent): number {
  switch (e.kind) {
    case 'usage':
      return 0
    case 'tool_call':
      return 1100
    case 'tool_result':
      return 450
    case 'thinking':
      return 800
    case 'text':
      return 1500
    case 'prompt':
      return 1600
    case 'turn_end':
      return 1200
    default:
      return 500
  }
}
