import { useEffect, useRef } from 'react'
import type { SessionInfo, TheatreEvent } from '../../../shared/events'
import { explain } from '../explain'
import type { Scene, Step } from '../scene'
import { CATEGORIES, CATEGORY } from '../theme'
import type { Mode } from '../useTheatre'
import { ExplanationLocaleSelect, useExplanationLocale } from './Notes'
import { skinFor } from '../agents'

// ------------------------------------------------------------ loop diagram

const NODES: { id: Step; label: string; x: number; y: number }[] = [
  { id: 'prompt', label: 'Prompt', x: 70, y: 34 },
  { id: 'context', label: 'Context', x: 70, y: 92 },
  { id: 'think', label: 'Think', x: 160, y: 150 },
  { id: 'act', label: 'Act', x: 222, y: 252 },
  { id: 'observe', label: 'Observe', x: 98, y: 252 },
  { id: 'answer', label: 'Answer', x: 270, y: 92 },
]

export function LoopDiagram({ scene }: { scene: Scene }) {
  const color = scene.step === 'act' && scene.category ? CATEGORY[scene.category].color : '#d9653b'
  const at = (id: Step) => NODES.find((n) => n.id === id)!
  const edge = (a: Step, b: Step, d: string) => {
    const hot =
      (scene.step === b && (a !== 'observe' || scene.iteration > 0)) ||
      (a === 'observe' && b === 'think' && scene.step === 'think' && scene.iteration > 0)
    return <path key={`${a}${b}`} d={d} className={`edge ${hot ? 'hot' : ''}`} markerEnd="url(#arrow)" />
  }
  const p = at('prompt'), c = at('context'), t = at('think'), a = at('act'), o = at('observe'), ans = at('answer')
  return (
    <section className="card loop">
      <header>
        <h3>The agent loop</h3>
        <span className="iter" title="Tool calls since your last prompt">
          loop #{scene.iteration}
        </span>
      </header>
      <svg viewBox="0 0 330 290">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
          </marker>
        </defs>
        <circle cx={160} cy={218} r={54} className="loop-ring" />
        <text x={160} y={214} textAnchor="middle" className="loop-count">
          {scene.iteration}
        </text>
        <text x={160} y={232} textAnchor="middle" className="loop-sub">
          tool calls
        </text>
        {edge('prompt', 'context', `M${p.x},${p.y + 14} L${c.x},${c.y - 14}`)}
        {edge('context', 'think', `M${c.x + 20},${c.y + 14} Q${c.x + 30},${t.y} ${t.x - 34},${t.y}`)}
        {edge('think', 'act', `M${t.x + 30},${t.y + 14} Q${a.x + 10},${t.y + 40} ${a.x + 6},${a.y - 15}`)}
        {edge('act', 'observe', `M${a.x - 34},${a.y + 4} L${o.x + 42},${o.y + 4}`)}
        {edge('observe', 'think', `M${o.x - 6},${o.y - 15} Q${o.x - 10},${t.y + 40} ${t.x - 30},${t.y + 14}`)}
        {edge('think', 'answer', `M${t.x + 34},${t.y - 6} Q${ans.x - 10},${t.y - 6} ${ans.x},${ans.y + 15}`)}
        {NODES.map((n) => {
          const active = scene.step === n.id
          const w = n.label.length * 8.6 + 26
          return (
            <g key={n.id} transform={`translate(${n.x},${n.y})`} className={`node ${active ? 'active' : ''}`} style={active ? { ['--c' as string]: color } : undefined}>
              <rect x={-w / 2} y={-14} width={w} height={28} rx={14} />
              <text y={5} textAnchor="middle">
                {n.label}
              </text>
            </g>
          )
        })}
      </svg>
    </section>
  )
}

// ------------------------------------------------------------ explainer

export function Explainer({ scene }: { scene: Scene }) {
  const locale = useExplanationLocale()
  const { title, body } = explain(scene, locale)
  return (
    <section className="card explainer" lang={locale}>
      <header>
        <p className="eyebrow">{locale === 'ur-Latn' ? 'Kya ho raha hai?' : "What's happening?"}</p>
        <ExplanationLocaleSelect />
      </header>
      <h3>{title}</h3>
      <p>{body}</p>
    </section>
  )
}

// ------------------------------------------------------------ stats

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n))

export function Stats({ scene, showContext = true, onInspectContext }: { scene: Scene; showContext?: boolean; onInspectContext?: () => void }) {
  const max = Math.max(1, ...Object.values(scene.counts))
  const window = scene.context > 200_000 ? 1_000_000 : 200_000
  const pct = Math.min(100, (scene.context / window) * 100)
  return (
    <section className="card stats">
      <header>
        <h3>Backstage numbers</h3>
        {scene.model && <span className="model">{scene.model.replace(/^claude-/, '')}</span>}
      </header>
      {showContext && <div className="meter" title="Tokens the model read on its latest step">
        <div className="meter-head">
          <span className="context-inspector-meter-label">
            Context window
            {onInspectContext && <button type="button" className="context-inspector-trigger" aria-haspopup="dialog" aria-label="Context Inspector" onClick={onInspectContext}>Inspect</button>}
          </span>
          <b>
            {fmt(scene.context)} / {fmt(window)}
          </b>
        </div>
        <div className="bar">
          <div style={{ width: `${pct}%` }} />
        </div>
      </div>}
      <div className="counts">
        {CATEGORIES.filter((c) => scene.counts[c]).map((c) => (
          <div key={c} className="count-row">
            <span>
              {CATEGORY[c].icon} {CATEGORY[c].label}
            </span>
            <div className="bar small">
              <div style={{ width: `${(scene.counts[c] / max) * 100}%`, background: CATEGORY[c].color }} />
            </div>
            <b>{scene.counts[c]}</b>
          </div>
        ))}
        {!scene.totalTools && <p className="muted">No tool calls yet.</p>}
      </div>
      <div className="mini-stats">
        <div>
          <b>{scene.totalTools}</b>
          <span>tool calls</span>
        </div>
        <div>
          <b>{fmt(scene.output)}</b>
          <span>tokens written</span>
        </div>
        <div>
          <b>{scene.errors}</b>
          <span>errors fixed</span>
        </div>
        <div>
          <b>{Object.keys(scene.helpers).length}</b>
          <span>helpers</span>
        </div>
      </div>
    </section>
  )
}

// ------------------------------------------------------------ timeline

export function chipOf(e: TheatreEvent): { icon: string; text: string; color: string } {
  switch (e.kind) {
    case 'prompt':
      return { icon: '💬', text: e.text, color: '#2b2118' }
    case 'command':
      return { icon: '⌘', text: `/${e.name}`, color: '#2b2118' }
    case 'interrupt':
      return { icon: '✋', text: 'Interrupted', color: '#b42318' }
    case 'context':
      return { icon: '📦', text: e.label, color: '#8a7a66' }
    case 'thinking':
      return { icon: '💭', text: e.ms ? `Think ${(e.ms / 1000).toFixed(1)}s` : 'Think', color: '#8a7a66' }
    case 'tool_call':
      return { icon: CATEGORY[e.category].icon, text: e.title, color: CATEGORY[e.category].color }
    case 'tool_result':
      return { icon: e.ok ? '✓' : '✗', text: e.ok ? `${fmt(e.size)} chars` : 'error', color: e.ok ? '#2f855a' : '#b42318' }
    case 'text':
      return { icon: '🗨️', text: e.text, color: '#d9653b' }
    case 'compact':
      return { icon: '🗜️', text: 'Context summarized', color: '#8a7a66' }
    case 'turn_end':
      return { icon: '🏁', text: `Turn done ${(e.ms / 1000).toFixed(0)}s`, color: '#2f855a' }
    case 'subagent_start':
      return { icon: '🧑‍🤝‍🧑', text: e.label, color: CATEGORY.agent.color }
    case 'usage':
      return { icon: '🔢', text: 'usage', color: '#8a7a66' }
  }
}

export function Timeline({
  events,
  cursor,
  onSelect,
  onSeek,
  canSeek,
}: {
  events: TheatreEvent[]
  cursor: number
  onSelect: (e: TheatreEvent) => void
  onSeek: (i: number) => void
  canSeek: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const visible = events.map((e, i) => ({ e, i })).filter(({ e }) => e.kind !== 'usage')
  const shown = visible.slice(-400)

  useEffect(() => {
    // scroll only the strip, never the page
    const strip = ref.current
    const el = strip?.querySelector<HTMLElement>('.chip.now')
    if (strip && el) strip.scrollTo({ left: el.offsetLeft - strip.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
  }, [cursor])

  return (
    <section className="timeline">
      <header>
        <h3>Timeline</h3>
        <span className="muted">
          {visible.filter(({ i }) => i < cursor).length} / {visible.length} steps · click a step for details
        </span>
      </header>
      <div className="strip" ref={ref}>
        {shown.length === 0 && <p className="muted">Events will appear here as Claude Code works.</p>}
        {shown.map(({ e, i }) => {
          const c = chipOf(e)
          const state = i < cursor - 1 ? 'past' : i === cursor - 1 ? 'now' : 'future'
          return (
            <button
              key={e.id}
              className={`chip ${state} ${e.agent !== 'main' ? 'sub' : ''}`}
              style={{ ['--c' as string]: c.color }}
              onClick={() => (canSeek && state === 'future' ? onSeek(i + 1) : onSelect(e))}
              title={c.text}
            >
              <span className="ic">{c.icon}</span>
              <span className="tx">{c.text.slice(0, 48)}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

// ------------------------------------------------------------ details drawer

export function Details({ event, events, onClose, onInspectContext }: { event: TheatreEvent; events: TheatreEvent[]; onClose: () => void; onInspectContext?: () => void }) {
  const c = chipOf(event)
  const result =
    event.kind === 'tool_call' ? events.find((e) => e.kind === 'tool_result' && e.toolId === event.toolId) : undefined
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <p className="eyebrow" style={{ color: c.color }}>
          {event.kind.replace('_', ' ')} · {event.agent === 'main' ? 'main agent' : `helper ${event.agent.slice(0, 6)}`}
        </p>
        <h3>
          {c.icon} {event.kind === 'tool_call' ? event.tool : c.text.slice(0, 80)}
        </h3>
        <p className="muted">{new Date(event.ts).toLocaleTimeString()}</p>
        {event.kind === 'tool_call' && (
          <>
            <h4>What Claude asked for</h4>
            <pre>{event.input}</pre>
            {result && result.kind === 'tool_result' && (
              <>
                <h4>
                  What came back {result.ok ? '' : '(error)'} · {fmt(result.size)} chars
                </h4>
                <pre>{result.preview || '(empty)'}</pre>
              </>
            )}
          </>
        )}
        {(event.kind === 'prompt' || event.kind === 'text') && <pre className="prose">{event.text}</pre>}
        {event.kind === 'tool_result' && <pre>{event.preview}</pre>}
        {event.kind === 'context' && event.detail && <pre>{event.detail}</pre>}
        {event.kind === 'thinking' && <p>The model's reasoning is private in the transcript. Only its timing is recorded.</p>}
        {onInspectContext && <button type="button" className="context-inspector-trigger" aria-haspopup="dialog" onClick={onInspectContext}>Inspect context at this step</button>}
      </aside>
    </div>
  )
}

// ------------------------------------------------------------ top bar

export function TopBar(props: {
  mode: Mode
  connected: boolean
  sessions: SessionInfo[]
  session: SessionInfo | null
  following: string
  playing: boolean
  speed: number
  cursor: number
  total: number
  staticBuild: boolean
  onFollow: (id: string) => void
  onReplay: (id: string) => void
  onDemo: () => void
  onLive: () => void
  onPlay: (p: boolean) => void
  onSpeed: (s: number) => void
  onSeek: (i: number) => void
}) {
  const { mode } = props
  const ago = (t: number) => {
    const m = Math.round((Date.now() - t) / 60000)
    return m < 1 ? 'now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`
  }
  return (
    <header className="topbar">
      <div className="brand">
        <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden>
          <polygon points="16,3 29,10 16,17 3,10" fill="#e9895f" />
          <polygon points="3,10 16,17 16,30 3,23" fill="#c2552d" />
          <polygon points="29,10 16,17 16,30 29,23" fill="#9c4322" />
        </svg>
        <div>
          <strong>Agent Theatre</strong>
          <span>an office view of what your agent does</span>
        </div>
      </div>

      <nav className="modes">
        {!props.staticBuild && (
          <button className={mode === 'live' ? 'on' : ''} onClick={props.onLive}>
            <span className={`dot ${props.connected && mode === 'live' ? 'live' : ''}`} /> Live
          </button>
        )}
        {!props.staticBuild && (
          <select
            value={mode === 'live' ? props.following : props.session?.id ?? ''}
            onChange={(e) => (mode === 'live' ? props.onFollow(e.target.value) : props.onReplay(e.target.value))}
            title={mode === 'live' ? 'Session to follow' : 'Session to replay'}
          >
            {mode === 'live' && <option value="latest">⚡ Follow newest session</option>}
            {mode !== 'live' && !props.sessions.some((s) => s.id === props.session?.id) && <option value="">Pick a session…</option>}
            {props.sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.live ? '● ' : ''}
                {skinFor(s.agent).name} · {s.title.slice(0, 42)} · {s.project.split('/').pop()} · {ago(s.updated)}
              </option>
            ))}
          </select>
        )}
        {!props.staticBuild && mode === 'live' && props.session && (
          <button onClick={() => props.onReplay(props.session!.id)} title="Replay this session from the start">
            ⟲ Replay
          </button>
        )}
        <button className={mode === 'demo' ? 'on' : ''} onClick={props.onDemo}>
          🎬 Demo
        </button>
        <a className="nav-link" href="#debug">Run Debugger</a>
        <a className="nav-link" href="#architecture">Architecture view →</a>
      </nav>

      {mode !== 'live' && (
        <div className="player">
          <button onClick={() => props.onPlay(!props.playing)} className="play">
            {props.playing ? '❚❚' : '▶'}
          </button>
          <input type="range" min={0} max={props.total} value={props.cursor} onChange={(e) => props.onSeek(Number(e.target.value))} />
          {[1, 2, 4, 8].map((s) => (
            <button key={s} className={props.speed === s ? 'on' : ''} onClick={() => props.onSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
      )}
    </header>
  )
}
