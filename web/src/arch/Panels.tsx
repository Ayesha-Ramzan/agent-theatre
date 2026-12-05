import { motion } from 'framer-motion'
import { ChevronLeft, ChevronRight, Coins, FileUp, FlaskConical, Pause, Play, Radio, RotateCcw, ShieldAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { emptySpend, GROUPS, NODE_MAP, type NodeId, type Step } from './model'
import { COMPACT_AT } from './scenarios'
import type { usePlayer } from './usePlayer'
import type { SessionInfo } from '../../../shared/events'
import { skinFor } from '../agents'

const LAYERS: { group: keyof typeof GROUPS; name: string; note: string }[] = [
  { group: 'brain', name: 'Tool definitions', note: 'what the model may ask to run' },
  { group: 'brain', name: 'System prompt', note: 'Claude Code rules, written by Anthropic' },
  { group: 'memory', name: 'CLAUDE.md', note: 'your project instructions' },
  { group: 'memory', name: 'Memory + skill list', note: 'saved notes; skill names and descriptions' },
  { group: 'memory', name: 'Conversation so far', note: 'messages, tool calls and results' },
  { group: 'input', name: 'Your new prompt', note: 'what you just typed' },
]

/** What travels to the model in a single API call. */
export function RequestAnatomy({ onClose }: { onClose: () => void }) {
  return (
    <div className="arch-anatomy" role="dialog" aria-label="Inside one request">
      <header>
        <strong>Inside one API request</strong>
        <button className="arch-btn arch-btn-icon" onClick={onClose} aria-label="Close"><X size={14} /></button>
      </header>
      <p>All of this is sent together, again on every loop. The order below is simplified.</p>
      <ol>
        {LAYERS.map((l) => (
          <li key={l.name} style={{ ['--g' as string]: GROUPS[l.group].color }}>
            <b>{l.name}</b>
            <span>{l.note}</span>
          </li>
        ))}
      </ol>
      <p><b>Not sent:</b> what the model learned in training. That is already inside the model. It only sees your files if they are included or read by a tool.</p>
    </div>
  )
}
type Player = ReturnType<typeof usePlayer>

const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)))

export function Controls({ player, showContext, onInspectContext }: { player: Player; showContext: boolean; onInspectContext?: () => void }) {
  const { steps, index, playing, speed, waiting, step } = player
  const tokens = step?.tokens ?? 0
  const window = step?.window ?? 200_000
  const pct = Math.min(100, (tokens / window) * 100)
  const hot = pct > COMPACT_AT * 100
  const btn = 'arch-btn'
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex items-center gap-1.5">
        <button className={btn} onClick={player.reset} disabled={!steps.length} title="Reset"><RotateCcw size={15} /></button>
        <button className={btn} onClick={player.prev} disabled={index <= 0} title="Previous step"><ChevronLeft size={16} /></button>
        <button className={`${btn} arch-btn-primary`} onClick={playing ? player.pause : player.play} disabled={!steps.length || waiting} title={playing ? 'Pause' : 'Play'}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
          {playing ? 'Pause' : 'Play'}
        </button>
        <button className={btn} onClick={player.next} disabled={!steps.length || waiting || index >= steps.length - 1} title="Next step"><ChevronRight size={16} /></button>
        <button className={btn} onClick={() => player.setSpeed(speed === 1 ? 2 : 1)} title="Playback speed">{speed}x</button>
      </div>
      <div className="flex min-w-48 flex-1 items-center gap-2">
        <input type="range" className="flex-1 arch-range" min={0} max={Math.max(0, steps.length - 1)} value={Math.max(0, index)} onChange={(e) => player.seek(Number(e.target.value))} disabled={!steps.length} aria-label="Step" />
        <span className="w-24 text-right font-mono text-xs text-slate-500">{index + 1} / {steps.length}</span>
      </div>
      {showContext && <div className="w-64" title="Tokens in the context window">
        <div className="mb-1 flex justify-between text-[11px] text-slate-500">
          <span className="context-inspector-meter-label">
            Context window
            {onInspectContext && <button type="button" className="context-inspector-trigger" aria-haspopup="dialog" aria-label="Context Inspector" onClick={onInspectContext}>Inspect</button>}
          </span>
          <span className={`font-mono ${hot ? 'text-amber-700' : ''}`}>{k(tokens)} / {k(window)} · {pct.toFixed(0)}%</span>
        </div>
        <div className="relative h-2 overflow-hidden rounded-full bg-slate-200">
          <motion.div className="h-full rounded-full" animate={{ width: `${pct}%`, backgroundColor: hot ? '#d97706' : '#c2552d' }} transition={{ duration: 0.5 }} />
          <div className="absolute inset-y-0 w-px bg-rose-500" style={{ left: `${COMPACT_AT * 100}%` }} />
        </div>
      </div>}
    </div>
  )
}

export function MiniTerminal({ player, idleText = '$ claude' }: { player: Player; idleText?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const { steps, index, step, waiting } = player
  const shown = steps.slice(Math.max(0, index - 150), index + 1).flatMap((s) => s.terminal.map((l, i) => ({ ...l, key: `${s.id}-${i}` })))
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight })
  }, [index])
  return (
    <section className="arch-panel flex min-h-0 flex-col">
      <header className="flex items-center gap-1.5 border-b border-slate-200 px-3 py-2">
        <i className="size-2.5 rounded-full bg-rose-500" /><i className="size-2.5 rounded-full bg-amber-400" /><i className="size-2.5 rounded-full bg-emerald-500" />
        <span className="ml-2 text-xs text-slate-500">What you see in the CLI</span>
      </header>
      <div ref={ref} className="arch-term min-h-0 flex-1 overflow-y-auto p-3">
        {!shown.length && <p className="text-slate-500">{idleText}</p>}
        {shown.map((l) => (
          <p key={l.key} className={`term-${l.kind}`}>{l.kind === 'user' ? `> ${l.text}` : l.text}</p>
        ))}
      </div>
      {waiting && step?.gate && (
        <div className="border-t border-rose-200 bg-rose-50 p-3" role="alertdialog" aria-label="Permission request">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-rose-700"><ShieldAlert size={14} /> Permission required: {step.gate.tool}</p>
          <code className="mb-2.5 block break-all text-[11px] text-slate-700">{step.gate.detail}</code>
          <div className="flex gap-2">
            <button className="arch-btn flex-1 !border-emerald-400 !bg-emerald-600 !text-white" onClick={player.approve}>Approve Tool</button>
            <button className="arch-btn flex-1 !border-rose-300 !text-rose-700" onClick={player.deny}>Deny</button>
          </div>
        </div>
      )}
      <div className="border-t border-slate-200 p-3">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-orange-700">Meanwhile, on the backend</p>
        <p className="text-[13px] font-semibold text-slate-900">{step?.title ?? 'Idle'}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{step?.backend ?? 'Press Play to start.'}</p>
        {step?.inferred && <p className="mt-1 text-[11px] text-amber-700">Inferred: this stage is not recorded in the log.</p>}
        {step && !step.terminal.length && <p className="mt-1 text-[11px] text-slate-500">Nothing new appears in the terminal for this step.</p>}
        {index > 0 && (
          <ol className="arch-trail" aria-label="Recent moves">
            {steps.slice(Math.max(0, index - 5), index).map((s) => (
              <li key={s.id} style={{ ['--g' as string]: GROUPS[NODE_MAP[s.nodes[s.nodes.length - 1]].group].color }}>{s.title}</li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}

export function Inspector({ id, player, onClose }: { id: NodeId; player: Player; onClose: () => void }) {
  const def = NODE_MAP[id]
  const g = GROUPS[def.group]
  const { steps, index, step } = player
  // the current step if it touches this node, otherwise the latest earlier one that did
  let found: Step | undefined
  for (let i = index; i >= 0 && !found; i--) if (steps[i]?.nodes.includes(id)) found = steps[i]
  const json = found ? JSON.stringify(found.payload, null, 2) : ''
  return (
    <motion.aside initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} className="arch-inspector" aria-label="Node inspector">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: g.color }}>Stage {g.stage} · {g.title}</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">{def.label}</h2>
          <p className="text-xs text-slate-500">{def.sub}</p>
        </div>
        <button className="arch-btn arch-btn-icon" onClick={onClose} aria-label="Close inspector"><X size={15} /></button>
      </div>
      <h3>What it does</h3>
      <p>{def.what}</p>
      <h3>{found ? `${found.payloadLabel} · ${found === step ? 'current step' : `from step ${steps.indexOf(found) + 1}`}` : 'Payload'}</h3>
      {found ? <pre>{json}</pre> : <p className="!text-slate-500">This node has not been used yet in this run.</p>}
      <h3>Security role</h3>
      <p>{def.security}</p>
      <h3>Performance role</h3>
      <p>{def.performance}</p>
    </motion.aside>
  )
}

export function SimulatorInput({ presets, onRun }: { presets: { id: string; label: string }[]; onRun: (p: string) => void }) {
  const [text, setText] = useState('')
  return (
    <div className="flex flex-wrap items-center gap-2">
      {presets.map((p) => (
        <button key={p.id} className="arch-btn" onClick={() => onRun(p.label)}>{p.label}</button>
      ))}
      <form className="flex min-w-64 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onRun(text) }}>
        <input className="arch-input flex-1" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} list="slash" placeholder="Type your own prompt, or /review, /compact, /rewind…" />
        <datalist id="slash"><option value="/review" /><option value="/compact" /><option value="/rewind" /></datalist>
        <button className="arch-btn arch-btn-primary" disabled={!text.trim()}>Simulate</button>
      </form>
    </div>
  )
}

export function LogInput({ onFiles, onSample, summary, error, busy, codex }: {
  onFiles: (files: File[]) => void
  onSample: (source: 'claude-code' | 'codex') => void
  summary: string
  error: string
  busy: boolean
  codex: boolean
}) {
  const [over, setOver] = useState(false)
  return (
    <div
      className={`arch-drop ${over ? 'is-over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); onFiles([...e.dataTransfer.files]) }}
    >
      <label className="arch-btn arch-btn-primary cursor-pointer">
        <FileUp size={15} /> Choose .jsonl files
        <input type="file" accept=".jsonl" multiple className="sr-only" onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
      </label>
      <button className="arch-btn" title="Claude Code sample" onClick={() => onSample('claude-code')}><FlaskConical size={15} /> Load Sample .jsonl File</button>
      <button className="arch-btn" onClick={() => onSample('codex')}><FlaskConical size={15} /> Load Codex sample</button>
      <p className="min-w-48 flex-1 text-xs text-slate-500" role="status">
        {busy ? 'Reading…' : error ? <span className="text-rose-700">{error}</span> : summary || <>
          Open Claude Code session and subagent files from <code>~/.claude/projects/</code>, or a Codex CLI export from <code>codex exec --json</code>. Files stay in your browser.
        </>}
        {codex && summary && !busy && !error && <span className="mt-1 block">Codex events replay in file order. The export omits the original prompt and event timing.</span>}
      </p>
    </div>
  )
}

const TOOL_ROWS: { id: NodeId; label: string }[] = [
  { id: 'files', label: 'File reads & edits' },
  { id: 'bash', label: 'Terminal output' },
  { id: 'mcp', label: 'Web & MCP results' },
  { id: 'subagents', label: 'Sub-agent reports' },
  { id: 'skills', label: 'Skill instructions' },
]

/** Where the tokens go, up to the current step. */
export function TokenSpend({ player, source }: { player: Player; source: 'claude-code' | 'codex' | 'mixed' | 'live' }) {
  const s = player.step?.spend ?? emptySpend()
  const toolTotal = Object.values(s.tools).reduce((a, b) => a + (b ?? 0), 0)
  const claudeRows = [
    { label: 'Context re-read by the model', note: `${s.calls} requests · ${s.contextRead ? Math.round((s.cached / s.contextRead) * 100) : 0}% from cache`, value: s.contextRead, color: '#7c3aed' },
    { label: 'Model output', note: 'thinking, replies, tool calls', value: s.output, color: '#c2552d' },
    ...TOOL_ROWS.map((r) => ({ label: r.label, note: 'added to context (≈ chars / 4)', value: s.tools[r.id] ?? 0, color: GROUPS.tools.color })),
    { label: 'Sub-agents (own context)', note: 'their reads + output', value: s.subagents, color: '#0284c7' },
  ]
  const codexRows = [
    { label: 'Recorded input', note: 'includes cached input', value: s.contextRead, color: '#7c3aed' },
    { label: 'Cached input', note: 'already included in recorded input', value: s.cached, color: '#0284c7' },
    { label: 'Recorded output', note: 'output tokens in the export usage report', value: s.output, color: '#c2552d' },
  ]
  const rows = (source === 'codex' || source === 'live' ? codexRows : source === 'mixed' ? [] : claudeRows).filter((r) => r.value > 0)
  const max = Math.max(1, ...rows.map((r) => r.value))
  const top = [...TOOL_ROWS].sort((a, b) => (s.tools[b.id] ?? 0) - (s.tools[a.id] ?? 0))[0]
  return (
    <section className="arch-panel arch-spend" aria-label="Token spend">
      <header><Coins size={14} /> {source === 'claude-code' ? 'Where the tokens go' : 'Token usage'}</header>
      {!rows.length && <p className="text-xs text-slate-500">{source === 'codex'
        ? 'Usage appears after a recorded Codex turn completes.'
        : source === 'mixed' ? 'Open one log format to see its token breakdown.' : source === 'live' ? 'Waiting for a recorded usage report.' : 'Starts counting with the first model request.'}</p>}
      {source === 'codex' && rows.length > 0 && <p className="text-xs text-slate-500">Resumed exports can include usage from earlier turns.</p>}
      {rows.map((r) => (
        <div key={r.label} className="arch-spend-row">
          <div className="flex justify-between gap-2 text-[12px]"><span className="font-medium text-slate-800">{r.label}</span><span className="font-mono text-slate-600">{k(r.value)}</span></div>
          <div className="arch-spend-bar"><motion.i animate={{ width: `${(r.value / max) * 100}%` }} style={{ background: r.color }} /></div>
          <p className="text-[10.5px] text-slate-500">{r.note}</p>
        </div>
      ))}
      {source === 'claude-code' && s.calls > 1 && (
        <p className="arch-spend-tip">
          The biggest cost is re-reading the context: every loop sends the whole conversation again ({k(Math.round(s.contextRead / s.calls))} tokens per request on average).
          {toolTotal > 0 && s.tools[top.id] ? ` The largest new input comes from ${top.label.toLowerCase()}.` : ''}
        </p>
      )}
    </section>
  )
}

export function LiveInput({ sessions, following, connected, onFollow, info }: { sessions: SessionInfo[]; following: string; connected: boolean; onFollow: (id: string) => void; info: string }) {
  return (
    <div className="arch-drop">
      <span className={`arch-live ${connected ? 'is-on' : ''}`}><Radio size={14} /> {connected ? 'Live' : 'Connecting…'}</span>
      <select className="arch-input max-w-md flex-1" value={following} onChange={(e) => onFollow(e.target.value)} aria-label="Session to follow">
        <option value="latest">Follow the newest session automatically</option>
        {sessions.map((s) => (
          <option key={s.id} value={s.id}>{s.live ? '● ' : ''}{skinFor(s.agent).name} · {s.title.slice(0, 60)} · {s.project.split('/').pop()}</option>
        ))}
      </select>
      <p className="min-w-48 flex-1 text-xs text-slate-500">{connected ? info || 'Open a local coding-agent session to watch its recorded steps.' : 'Live mode needs the local Agent Theatre server.'}</p>
    </div>
  )
}
