// The normalized event model shared by the server (parser) and the web UI.
// Raw Claude Code transcript entries are turned into these small, stable shapes.

export type ToolCategory =
  | 'read'
  | 'write'
  | 'terminal'
  | 'web'
  | 'skill'
  | 'agent'
  | 'plan'
  | 'ask'
  | 'mcp'
  | 'other'

interface Base {
  id: string
  ts: number // ms since epoch
  session: string
  agent: string // "main" or a subagent id
  responseId?: string // links entries emitted by the same model response
}

export type TheatreEvent = Base &
  (
    | { kind: 'prompt'; text: string }
    | { kind: 'command'; name: string; args: string }
    | { kind: 'interrupt' }
    | { kind: 'context'; source: 'skills' | 'memory' | 'hook' | 'file' | 'skill_loaded' | 'env'; label: string; detail?: string; path?: string }
    | { kind: 'thinking'; ms?: number }
    | {
        kind: 'tool_call'
        toolId: string
        tool: string
        category: ToolCategory
        title: string // short human label: "Read src/App.tsx"
        input: string // truncated JSON
        path?: string
      }
    | { kind: 'tool_result'; toolId: string; ok: boolean; size: number; preview: string }
    | { kind: 'text'; text: string }
    | { kind: 'usage'; input: number; cacheRead: number; cacheWrite: number; output: number; model?: string; recordedAt?: number; reported?: Array<'input' | 'cacheRead' | 'cacheWrite' | 'output'> }
    | { kind: 'compact' }
    | { kind: 'turn_end'; ms: number }
    | { kind: 'subagent_start'; label: string; agentType?: string }
  )

export type EventKind = TheatreEvent['kind']

export interface SessionInfo {
  id: string
  agent: string // which coding agent wrote it, e.g. "claude-code"
  project: string // cwd of the session
  title: string
  updated: number
  size: number
  live: boolean // written to in the last 2 minutes
  projectFromLog?: boolean // project came from the transcript itself, not guessed from a folder name
}

// server -> browser websocket messages
export type ServerMessage =
  | { type: 'hello'; following: string | null; sessions: SessionInfo[] }
  | { type: 'session'; session: SessionInfo; backlog: TheatreEvent[] }
  | { type: 'events'; events: TheatreEvent[] }
  | { type: 'sessions'; sessions: SessionInfo[] }

// browser -> server
export type ClientMessage = { type: 'follow'; session: string | 'latest' }
