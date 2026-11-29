// Sticky notes that open when you click a station or the agent on the stage.

import type { ToolCategory } from '../../../shared/events'
import type { AgentSkin } from '../agents'
import { explain } from '../explain'
import type { Scene, Spot } from '../scene'
import { CATEGORY } from '../theme'

export type NoteTarget = Exclude<Spot, 'center'> | 'agent'

const PURPOSE: Record<ToolCategory, string> = {
  read: 'Claude reads your code here with Read, Grep and Glob. The model cannot see your disk, so it asks for files as text.',
  write: 'Changes happen here with Edit and Write. Each edit replaces an exact piece of text, so every change is explicit.',
  terminal: 'Shell commands run here: tests, builds, git. Whatever the command prints goes back to the model.',
  web: 'WebSearch, WebFetch and browser tools reach outside your machine. Page text comes back as context.',
  skill: 'Skills live here. Claude only sees a one-line description until a skill fits, then loads its full instructions.',
  agent: 'Helpers (sub-agents) leave through this door. Each gets its own fresh context and reports back a summary.',
  plan: 'The to-do list and plan mode live here. They keep long tasks on track.',
  ask: 'When a decision is really yours, Claude comes here and asks you instead of guessing.',
  mcp: 'MCP servers plug outside apps (GitHub, databases, Slack…) into Claude Code as extra tools.',
  other: 'Other tools that do not fit a station.',
}

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n))

function ago(from: number, now: number) {
  const s = Math.max(0, Math.round((now - from) / 1000))
  return s < 5 ? 'just now' : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`
}

/** Position a note beside a point (x, y in stage units), staying inside the stage. */
function place([x, y]: [number, number], w: number, h: number) {
  const right = x < w * 0.55
  return {
    left: `${(x / w) * 100}%`,
    top: `${Math.min(Math.max((y / h) * 100, 4), 62)}%`,
    transform: right ? 'translate(70px, -30%) rotate(-1.2deg)' : 'translate(calc(-100% - 70px), -30%) rotate(1.2deg)',
  }
}

function Shell({ at, w, h, color, onClose, children, label }: { at: [number, number]; w: number; h: number; color: string; onClose: () => void; children: React.ReactNode; label: string }) {
  return (
    <aside className="sticky-note" style={{ ...place(at, w, h), ['--c' as string]: color }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={label}>
      <button className="sticky-close" onClick={onClose} aria-label="Close note">×</button>
      {children}
    </aside>
  )
}

export function StationNote({ id, scene, at, w, h, onClose }: { id: Exclude<Spot, 'center'>; scene: Scene; at: [number, number]; w: number; h: number; onClose: () => void }) {
  const ids: ToolCategory[] = id === 'mcp' ? ['mcp', 'other'] : [id]
  const c = CATEGORY[id]
  const now = scene.current?.ts ?? Date.now()
  const active = ids.includes(scene.spot as ToolCategory) && (scene.step === 'act' || scene.step === 'observe')
  const last = ids.map((k) => scene.last[k]).filter(Boolean).sort((a, b) => b!.ts - a!.ts)[0]
  const count = ids.reduce((a, k) => a + (scene.counts[k] ?? 0), 0)
  return (
    <Shell at={at} w={w} h={h} color={c.color} onClose={onClose} label={`${c.station} note`}>
      <h4>{c.icon} {id === 'mcp' ? 'Toolbox (MCP)' : c.station}</h4>
      <p>{PURPOSE[id]}</p>
      <h5>Right now</h5>
      {active ? (
        <p className="now"><b>Working here:</b> {scene.bubble}</p>
      ) : last ? (
        <p>Last used {ago(last.ts, now)}: <code>{last.title}</code>{last.ok === false ? ' (it failed)' : ''}</p>
      ) : (
        <p>Not used yet in this session.</p>
      )}
      <p className="meta">Used {count} {count === 1 ? 'time' : 'times'} so far</p>
    </Shell>
  )
}

export function AgentNote({ scene, skin, at, w, h, onClose }: { scene: Scene; skin: AgentSkin; at: [number, number]; w: number; h: number; onClose: () => void }) {
  const { title, body } = explain(scene)
  const helpers = Object.values(scene.helpers).filter((x) => (scene.current?.ts ?? 0) - x.last < 12_000)
  return (
    <Shell at={at} w={w} h={h} color={skin.color} onClose={onClose} label={`${skin.name} note`}>
      <h4>👋 Hi, I'm {skin.name}</h4>
      <h5>What I'm doing</h5>
      <p className="now">{scene.bubble}</p>
      <p><b>{title}.</b> {body}</p>
      <h5>How I work</h5>
      <ul>
        <li>I think, use one tool, read the result, then decide the next move. This is loop <b>#{scene.iteration}</b> since your last prompt.</li>
        <li>I've made <b>{scene.totalTools}</b> tool calls in this session{scene.errors ? ` and recovered from ${scene.errors} errors` : ''}.</li>
        {scene.context > 0 && <li>I'm holding <b>{fmt(scene.context)}</b> tokens of context, and I re-read all of it on every step.</li>}
        {helpers.length > 0 && <li>{helpers.length} helper{helpers.length > 1 ? 's are' : ' is'} working for me right now.</li>}
      </ul>
      {scene.recent.length > 0 && (
        <>
          <h5>My last moves</h5>
          <ol>{scene.recent.map((r, i) => <li key={i}><code>{r}</code></li>)}</ol>
        </>
      )}
    </Shell>
  )
}
