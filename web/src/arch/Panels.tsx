import { motion } from 'framer-motion'
import { ChevronLeft, ChevronRight, FileUp, FlaskConical, Pause, Play, RotateCcw, ShieldAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { GROUPS, NODE_MAP, type NodeId, type Step } from './model'
import { COMPACT_AT } from './scenarios'
import type { usePlayer } from './usePlayer'

type Player = ReturnType<typeof usePlayer>

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

export function Controls({ player }: { player: Player }) {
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
        <input type="range" className="flex-1 accent-sky-400" min={0} max={Math.max(0, steps.length - 1)} value={Math.max(0, index)} onChange={(e) => player.seek(Number(e.target.value))} disabled={!steps.length} aria-label="Step" />
        <span className="w-24 text-right font-mono text-xs text-slate-400">{index + 1} / {steps.length}</span>
      </div>
      <div className="w-64" title="Tokens in the context window">
        <div className="mb-1 flex justify-between text-[11px] text-slate-400">
          <span>Context window</span>
          <span className={`font-mono ${hot ? 'text-amber-300' : ''}`}>{k(tokens)} / {k(window)} · {pct.toFixed(0)}%</span>
        </div>
        <div className="relative h-2 overflow-hidden rounded-full bg-slate-800">
          <motion.div className="h-full rounded-full" animate={{ width: `${pct}%`, backgroundColor: hot ? '#f59e0b' : '#38bdf8' }} transition={{ duration: 0.5 }} />
          <div className="absolute inset-y-0 w-px bg-rose-400" style={{ left: `${COMPACT_AT * 100}%` }} />
        </div>
      </div>
    </div>
  )
}

export function MiniTerminal({ player }: { player: Player }) {
  const ref = useRef<HTMLDivElement>(null)
  const { steps, index, step, waiting } = player
  const shown = steps.slice(Math.max(0, index - 150), index + 1).flatMap((s) => s.terminal.map((l, i) => ({ ...l, key: `${s.id}-${i}` })))
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight })
  }, [index])
  return (
    <section className="arch-panel flex min-h-0 flex-col">
      <header className="flex items-center gap-1.5 border-b border-slate-800 px-3 py-2">
        <i className="size-2.5 rounded-full bg-rose-500" /><i className="size-2.5 rounded-full bg-amber-400" /><i className="size-2.5 rounded-full bg-emerald-500" />
        <span className="ml-2 text-xs text-slate-400">What you see in the CLI</span>
      </header>
      <div ref={ref} className="arch-term min-h-0 flex-1 overflow-y-auto p-3">
        {!shown.length && <p className="text-slate-500">$ claude</p>}
        {shown.map((l) => (
          <p key={l.key} className={`term-${l.kind}`}>{l.kind === 'user' ? `> ${l.text}` : l.text}</p>
        ))}
      </div>
      {waiting && step?.gate && (
        <div className="border-t border-rose-500/50 bg-rose-950/50 p-3" role="alertdialog" aria-label="Permission request">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-rose-200"><ShieldAlert size={14} /> Permission required: {step.gate.tool}</p>
          <code className="mb-2.5 block break-all text-[11px] text-slate-300">{step.gate.detail}</code>
          <div className="flex gap-2">
            <button className="arch-btn flex-1 !border-emerald-400 !bg-emerald-600 !text-white" onClick={player.approve}>Approve Tool</button>
            <button className="arch-btn flex-1 !border-rose-400 !text-rose-200" onClick={player.deny}>Deny</button>
          </div>
        </div>
      )}
      <div className="border-t border-slate-800 p-3">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-sky-400">Meanwhile, on the backend</p>
        <p className="text-[13px] font-semibold text-slate-100">{step?.title ?? 'Idle'}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{step?.backend ?? 'Press Play to start.'}</p>
        {step?.inferred && <p className="mt-1 text-[11px] text-amber-300">Inferred: this stage is not recorded in the log.</p>}
        {step && !step.terminal.length && <p className="mt-1 text-[11px] text-slate-500">Nothing new appears in the terminal for this step.</p>}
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
          <h2 className="mt-1 text-lg font-bold text-white">{def.label}</h2>
          <p className="text-xs text-slate-400">{def.sub}</p>
        </div>
        <button className="arch-btn !p-1.5" onClick={onClose} aria-label="Close inspector"><X size={15} /></button>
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

export function LogInput({ onFiles, onSample, summary, error, busy }: { onFiles: (f: File[]) => void; onSample: () => void; summary: string; error: string; busy: boolean }) {
  const [over, setOver] = useState(false)
  return (
    <div
      className={`arch-drop ${over ? 'is-over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); onFiles([...e.dataTransfer.files]) }}
    >
      <label className="arch-btn arch-btn-primary cursor-pointer">
        <FileUp size={15} /> Upload .jsonl
        <input type="file" accept=".jsonl" multiple className="sr-only" onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
      </label>
      <button className="arch-btn" onClick={onSample}><FlaskConical size={15} /> Load Sample .jsonl File</button>
      <p className="min-w-48 flex-1 text-xs text-slate-400">
        {error ? <span className="text-rose-300">{error}</span> : busy ? 'Reading…' : summary || 'Drop session files here (from ~/.claude/projects/). Add sub-agent files too if you like. They are read in your browser and never uploaded.'}
      </p>
    </div>
  )
}
