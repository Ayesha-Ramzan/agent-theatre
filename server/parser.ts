// Turns raw Claude Code transcript lines (JSONL) into TheatreEvents.
//
// The transcript format is internal to Claude Code and may change between
// versions, so ALL knowledge of it lives in this one file.

import type { TheatreEvent, ToolCategory } from '../shared/events.js'

const MAX_INPUT = 1200
const MAX_PREVIEW = 600

type Raw = Record<string, any>

export function categorize(tool: string): ToolCategory {
  if (tool.startsWith('mcp__')) {
    return /browser|chrome|navigate|fetch|search/i.test(tool) ? 'web' : 'mcp'
  }
  const map: Record<string, ToolCategory> = {
    Read: 'read', Grep: 'read', Glob: 'read', LS: 'read', NotebookRead: 'read',
    Edit: 'write', Write: 'write', MultiEdit: 'write', NotebookEdit: 'write',
    Bash: 'terminal', BashOutput: 'terminal', KillShell: 'terminal', Monitor: 'terminal', TaskStop: 'terminal',
    WebSearch: 'web', WebFetch: 'web',
    Skill: 'skill',
    Agent: 'agent', Task: 'agent', SendMessage: 'agent', ListAgents: 'agent',
    TodoWrite: 'plan', EnterPlanMode: 'plan', ExitPlanMode: 'plan', TaskCreate: 'plan', TaskUpdate: 'plan',
    AskUserQuestion: 'ask',
  }
  return map[tool] ?? 'other'
}

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s)
const base = (p: string) => String(p ?? '').split('/').filter(Boolean).slice(-2).join('/')
const recordedPath = (value: unknown) => typeof value === 'string' && value ? short(value, 500) : undefined

/** A short, human label for a tool call, e.g. "Read App.tsx". */
export function titleFor(tool: string, input: Raw = {}): string {
  switch (tool) {
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return `${tool} ${base(input.file_path ?? input.notebook_path)}`
    case 'Bash':
      return `$ ${short(String(input.command ?? '').split('\n')[0], 70)}`
    case 'Grep':
      return `Search code for "${short(String(input.pattern ?? ''), 40)}"`
    case 'Glob':
      return `Find files ${short(String(input.pattern ?? ''), 50)}`
    case 'WebSearch':
      return `Web search: ${short(String(input.query ?? ''), 60)}`
    case 'WebFetch':
      return `Fetch ${short(String(input.url ?? ''), 60)}`
    case 'Skill':
      return `Use skill "${input.skill ?? '?'}"`
    case 'Agent':
    case 'Task':
      return `Send helper: ${short(String(input.description ?? input.subagent_type ?? 'subagent'), 60)}`
    case 'TodoWrite':
      return `Update to-do list (${(input.todos ?? []).length} items)`
    case 'AskUserQuestion':
      return `Ask you: ${short(String(input.questions?.[0]?.question ?? ''), 60)}`
    case 'ToolSearch':
      return `Load tools: ${short(String(input.query ?? ''), 50)}`
  }
  if (tool.startsWith('mcp__')) {
    const [, server, name] = tool.split('__')
    return `${server} → ${name}`
  }
  return tool
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((b: Raw) => (b?.type === 'text' ? b.text : b?.type === 'image' ? '[image]' : ''))
      .join('\n')
  }
  return ''
}

export interface ParseState {
  seenUsage: Set<string>
}

export const newState = (): ParseState => ({ seenUsage: new Set() })

export function parseLine(
  line: string,
  session: string,
  agent: string,
  state: ParseState,
): TheatreEvent[] {
  let o: Raw
  try {
    o = JSON.parse(line)
  } catch {
    return []
  }
  if (!o || typeof o !== 'object') return []
  const recordedAt = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : NaN
  const ts = Number.isFinite(recordedAt) ? recordedAt : Date.now()
  const uid = String(o.uuid ?? `${ts}`)
  const responseId = o.type === 'assistant' && typeof o.message?.id === 'string' ? o.message.id : undefined
  const ev = (i: number, e: Record<string, unknown>) =>
    ({ id: `${uid}:${i}`, ts, session, agent, ...(responseId ? { responseId } : {}), ...e }) as TheatreEvent
  const out: TheatreEvent[] = []

  switch (o.type) {
    case 'user': {
      const content = o.message?.content
      if (Array.isArray(content) && content.some((b: Raw) => b?.type === 'tool_result')) {
        content.forEach((b: Raw, i: number) => {
          if (b?.type !== 'tool_result') return
          const text = textOf(b.content)
          out.push(
            ev(i, {
              kind: 'tool_result',
              toolId: b.tool_use_id,
              ok: !b.is_error,
              size: text.length,
              preview: short(text, MAX_PREVIEW),
            }),
          )
        })
        return out
      }
      if (o.isMeta) return out
      const text = textOf(content).trim()
      if (!text) return out
      if (text.startsWith('[Request interrupted')) return [ev(0, { kind: 'interrupt' })]
      const cmd = text.match(/<command-name>\/?([^<]+)<\/command-name>/)
      if (cmd) {
        const args = text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? ''
        return [ev(0, { kind: 'command', name: cmd[1].trim(), args: short(args.trim(), 200) })]
      }
      // harness-injected wrappers (task notifications, local command output...)
      if (/^<(local-command|task-notification|system-reminder|bash-)/.test(text)) return out
      return [ev(0, { kind: 'prompt', text: short(text, 2000) })]
    }

    case 'assistant': {
      const m = o.message ?? {}
      const blocks: Raw[] = Array.isArray(m.content) ? m.content : []
      blocks.forEach((b, i) => {
        if (!b || typeof b !== 'object') return
        if (b.type === 'thinking' || b.type === 'redacted_thinking') {
          out.push(ev(i, { kind: 'thinking', ms: Number(o.thinkingDurationMs) || undefined }))
        } else if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          out.push(ev(i, { kind: 'text', text: short(b.text.trim(), 4000) }))
        } else if (b.type === 'tool_use' && typeof b.name === 'string') {
          const input = b.input ?? {}
          out.push(
            ev(i, {
              kind: 'tool_call',
              toolId: b.id,
              tool: b.name,
              category: categorize(b.name),
              title: titleFor(b.name, input),
              input: short(JSON.stringify(input, null, 1), MAX_INPUT),
              path: recordedPath(input.file_path ?? input.notebook_path ?? input.path),
            }),
          )
        }
      })
      // one API message can be split across several lines: count usage once
      if (m.usage && m.id && !state.seenUsage.has(m.id)) {
        state.seenUsage.add(m.id)
        const u = m.usage
        const counters = {
          input: u.input_tokens,
          cacheRead: u.cache_read_input_tokens,
          cacheWrite: u.cache_creation_input_tokens,
          output: u.output_tokens,
        }
        const reported = Object.entries(counters).flatMap(([key, value]) => Number.isSafeInteger(value) && value >= 0 ? [key] : [])
        out.push(
          ev(99, {
            kind: 'usage',
            ...Object.fromEntries(Object.entries(counters).map(([key, value]) => [key, reported.includes(key) ? value : 0])),
            reported,
            recordedAt: Number.isFinite(recordedAt) ? recordedAt : undefined,
            model: m.model,
          }),
        )
      }
      return out
    }

    case 'attachment': {
      const a: Raw = o.attachment ?? {}
      switch (a.type) {
        case 'skill_listing': {
          const n = String(a.content ?? '').split('\n').filter((l) => l.startsWith('- ')).length
          return [ev(0, { kind: 'context', source: 'skills', label: `${n} skills available`, detail: short(String(a.content ?? ''), 800) })]
        }
        case 'nested_memory':
          return [ev(0, { kind: 'context', source: 'memory', label: `Loaded ${base(a.path)}`, path: recordedPath(a.path), detail: short(String(a.content?.content ?? (typeof a.content === 'string' ? a.content : '')), 600) })]
        case 'hook_success':
          return [ev(0, { kind: 'context', source: 'hook', label: `Hook ran: ${a.hookName ?? a.hookEvent}` })]
        case 'file':
          return [ev(0, { kind: 'context', source: 'file', label: `Attached ${base(a.filename ?? a.path ?? 'file')}`, path: recordedPath(a.path ?? a.filename) })]
        case 'invoked_skills':
          return [ev(0, { kind: 'context', source: 'skill_loaded', label: 'Skill instructions loaded' })]
      }
      return out
    }

    case 'system': {
      if (o.subtype === 'turn_duration') return [ev(0, { kind: 'turn_end', ms: Number(o.durationMs) || 0 })]
      if (o.subtype === 'compact_boundary') return [ev(0, { kind: 'compact' })]
      return out
    }
  }
  return out
}
