// Run Debugger (#debug): rewind a recorded run step by step, edit a prompt and re-run it,
// and compare two runs.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionInfo } from '../../../shared/events'
import { firstError, metrics, toSteps, type RunStep } from '../../../shared/runDebug'
import { skinFor } from '../agents'
import { cancelRerun, listForks, listRuns, loadRun, STATIC, type ForkRecord, type RunData } from './api'
import { Compare } from './Compare'
import { ago, badge, fmtMs, fmtTokens, stepStatus } from './format'
import { RerunPanel } from './RerunPanel'
import './debug.css'

type Tab = 'inspect' | 'compare'

function RunPicker({ label, value, runs, forks, onChange, allowNone }: {
  label: string
  value: string
  runs: SessionInfo[]
  forks?: ForkRecord[]
  onChange: (id: string) => void
  allowNone?: boolean
}) {
  const forkIds = new Set(forks?.flatMap((f) => (f.child ? [f.child] : [])))
  const listed = runs.some((r) => r.id === value)
  return (
    <label className="dbg-picker">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {allowNone && <option value="">Pick a run to compare…</option>}
        {!listed && value && <option value={value}>{value}</option>}
        {forkIds.size > 0 && (
          <optgroup label="Forks of run A">
            {runs.filter((r) => forkIds.has(r.id)).map((r) => <option key={r.id} value={r.id}>⑂ {r.title.slice(0, 60)} · {ago(r.updated)}</option>)}
          </optgroup>
        )}
        <optgroup label="Recorded runs">
          {runs.filter((r) => !forkIds.has(r.id)).map((r) => (
            <option key={r.id} value={r.id}>
              {r.live ? '● ' : ''}{skinFor(r.agent).name} · {r.title.slice(0, 50)} · {r.project.split('/').pop()} · {ago(r.updated)}
            </option>
          ))}
        </optgroup>
      </select>
    </label>
  )
}

function StepRow({ step, active, future, onSelect }: { step: RunStep; active: boolean; future: boolean; onSelect: () => void }) {
  const b = badge(step)
  const status = stepStatus(step)
  return (
    <li>
      <button
        type="button"
        className={`dbg-step ${active ? 'active' : ''} ${future ? 'future' : ''} ${status ?? ''}`}
        aria-current={active ? 'step' : undefined}
        onClick={onSelect}
        data-step={step.index}
      >
        <span className="dbg-num">{step.index + 1}</span>
        <span className="dbg-badge" style={{ ['--c' as string]: b.color }}>{b.label}</span>
        <span className="dbg-step-title">
          {step.agent !== 'main' && <span className="dbg-tag">helper</span>}
          {step.title}
        </span>
        {status === 'error' && <span className="dbg-tag err">{step.kind === 'interrupt' ? 'stopped' : 'error'}</span>}
        {status === 'pending' && <span className="dbg-tag">no result</span>}
        {step.editable && <span className="dbg-tag edit" title="You can edit this prompt and re-run">editable</span>}
        {step.tokensOut > 0 && <span className="dbg-tokens">{fmtTokens(step.tokensIn)}→{fmtTokens(step.tokensOut)}</span>}
      </button>
    </li>
  )
}

function Inspector({ step, steps, runStart, onEdit }: { step: RunStep; steps: RunStep[]; runStart: number; onEdit?: () => void }) {
  const state = metrics(steps, step.index + 1)
  const b = badge(step)
  return (
    <section className="dbg-card dbg-inspector" aria-label="Step details">
      <header>
        <h3>
          <span className="dbg-badge" style={{ ['--c' as string]: b.color }}>{b.label}</span> Step {step.index + 1} of {steps.length}
        </h3>
        <span className="muted">+{fmtMs(Math.max(0, step.ts - runStart))}{step.endTs > step.ts ? ` · took ${fmtMs(step.endTs - step.ts)}` : ''}</span>
      </header>
      <p className="dbg-title">{step.title}</p>
      {step.agent !== 'main' && <p className="muted">Run by helper agent <code>{step.agent}</code>.</p>}
      {step.detail && (
        <>
          <span className="dbg-label">{step.kind === 'tool' ? 'Input' : step.kind === 'prompt' ? 'Prompt' : step.kind === 'answer' ? 'Answer' : 'Detail'}</span>
          <pre className="dbg-pre">{step.detail}</pre>
        </>
      )}
      {step.kind === 'tool' && (
        <>
          <span className="dbg-label">Result {step.ok === false ? <span className="dbg-tag err">error</span> : step.pending ? <span className="dbg-tag">no result recorded</span> : <span className="dbg-tag ok">ok</span>}</span>
          <pre className={`dbg-pre ${step.ok === false ? 'err' : ''}`}>{step.output || (step.pending ? 'The run ended or was cut before this tool returned.' : '(empty)')}</pre>
          <p className="muted">Results are shortened previews, as recorded by Agent Theatre.</p>
        </>
      )}
      {step.tokensOut > 0 && <p className="muted">This model response read {fmtTokens(step.tokensIn)} tokens and wrote {fmtTokens(step.tokensOut)}.</p>}
      <div className="dbg-state" aria-label="Run state up to this step">
        <div><b>{state.toolCalls}</b><span>tool calls so far</span></div>
        <div className={state.errors ? 'bad' : ''}><b>{state.errors}</b><span>errors so far</span></div>
        <div><b>{fmtTokens(state.tokensIn + state.tokensOut)}</b><span>tokens so far</span></div>
        <div><b>{state.files.length}</b><span>files edited</span></div>
      </div>
      {onEdit && <button type="button" className="dbg-primary" onClick={onEdit}>✎ Edit &amp; re-run from here</button>}
    </section>
  )
}

function ForkList({ forks, onCompare, onCancel }: { forks: ForkRecord[]; onCompare: (id: string) => void; onCancel: (id: string) => void }) {
  if (!forks.length) return null
  return (
    <section className="dbg-card" aria-label="Re-runs of this run">
      <header><h3>Re-runs of this run</h3></header>
      <ul className="dbg-forks">
        {forks.map((f) => (
          <li key={f.id}>
            <span className={`dbg-tag ${f.status === 'done' ? 'ok' : f.status === 'running' ? '' : 'err'}`}>{f.status}</span>
            <span className="dbg-fork-text" title={f.text}>Step {f.stepIndex + 1}: “{f.text.slice(0, 80)}{f.text.length > 80 ? '…' : ''}”{f.history && ' · with earlier turns'}</span>
            {f.error && <span className="dbg-error">{f.error}</span>}
            {f.status === 'running' && <button type="button" onClick={() => onCancel(f.id)}>Cancel</button>}
            {f.child ? <button type="button" onClick={() => onCompare(f.child!)}>Compare</button> : f.status === 'running' && <span className="muted">waiting for the new session…</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function DebugApp() {
  const [runs, setRuns] = useState<SessionInfo[]>([])
  const [aId, setAId] = useState('')
  const [bId, setBId] = useState('')
  const [runA, setRunA] = useState<RunData | null>(null)
  const [runB, setRunB] = useState<RunData | null>(null)
  const [tab, setTab] = useState<Tab>('inspect')
  const [cursor, setCursor] = useState(0)
  const [editing, setEditing] = useState(false)
  const [forks, setForks] = useState<ForkRecord[]>([])
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState('')
  const listRef = useRef<HTMLOListElement>(null)

  const refreshRuns = useCallback(() => {
    listRuns().then((list) => {
      setRuns(list)
      setAId((current) => current || list[0]?.id || '')
    }).catch(() => setError('Could not list runs. Start the local server with npx agent-theatre (or npm run dev).'))
    listForks().then((f) => { setForks(f.forks); setEnabled(f.enabled) }).catch(() => {})
  }, [])
  useEffect(refreshRuns, [refreshRuns])

  useEffect(() => {
    if (!aId) return
    let live = true
    setRunA(null)
    loadRun(aId).then((data) => {
      if (!live) return
      setRunA(data)
      setCursor(Math.max(0, toSteps(data.events).length - 1))
      setEditing(false)
      setError('')
    }).catch((e: Error) => live && setError(`Could not load run A: ${e.message}`))
    return () => { live = false }
  }, [aId])

  useEffect(() => {
    if (!bId) return setRunB(null)
    let live = true
    loadRun(bId).then((data) => live && setRunB(data)).catch((e: Error) => live && setError(`Could not load run B: ${e.message}`))
    return () => { live = false }
  }, [bId])

  // While a re-run is going, poll its status; refresh the run list when it finishes.
  const running = forks.some((f) => f.status === 'running')
  useEffect(() => {
    if (!running || STATIC) return
    const t = setInterval(() => {
      listForks().then((f) => {
        setForks(f.forks)
        if (!f.forks.some((x) => x.status === 'running')) refreshRuns()
      }).catch(() => {})
    }, 1500)
    return () => clearInterval(t)
  }, [running, refreshRuns])

  const steps = useMemo(() => (runA ? toSteps(runA.events) : []), [runA])
  const step = steps[Math.min(cursor, steps.length - 1)]
  const errorAt = useMemo(() => firstError(steps), [steps])
  const runForks = forks.filter((f) => f.parent === aId)
  const total = metrics(steps)

  const seek = useCallback((i: number) => setCursor(Math.max(0, Math.min(steps.length - 1, i))), [steps.length])
  useEffect(() => setEditing(false), [cursor]) // the editor belongs to the step it was opened on

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tab !== 'inspect' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); seek(cursor - 1) }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); seek(cursor + 1) }
      if (e.key === 'Home') seek(0)
      if (e.key === 'End') seek(steps.length - 1)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [cursor, seek, steps.length, tab])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-step="${cursor}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [cursor, steps])

  function compareWith(id: string) {
    setBId(id)
    setTab('compare')
  }

  return (
    <div className="dbg">
      <header className="dbg-top">
        <div className="dbg-brand">
          <strong>Run Debugger</strong>
          <span>Rewind a recorded agent run, edit a prompt, re-run and compare.</span>
        </div>
        <RunPicker label="Run A" value={aId} runs={runs} onChange={(id) => { setAId(id); setTab('inspect') }} />
        <RunPicker label="Run B" value={bId} runs={runs.filter((r) => r.id !== aId)} forks={runForks} allowNone onChange={(id) => { setBId(id); if (id) setTab('compare') }} />
        <nav className="dbg-tabs" aria-label="Debugger view">
          <button type="button" className={tab === 'inspect' ? 'on' : ''} aria-pressed={tab === 'inspect'} onClick={() => setTab('inspect')}>Rewind</button>
          <button type="button" className={tab === 'compare' ? 'on' : ''} aria-pressed={tab === 'compare'} disabled={!runB} title={runB ? '' : 'Pick run B first'} onClick={() => setTab('compare')}>Compare</button>
          {!STATIC && <button type="button" onClick={refreshRuns} title="Reload the run list">↻</button>}
          <a href="#stage">Stage</a>
          <a href="#architecture">Architecture</a>
        </nav>
      </header>

      {error && <p className="dbg-error dbg-banner" role="alert">{error}</p>}
      {STATIC && <p className="dbg-note dbg-banner">Static demo: run B is a <b>synthetic</b> fork made for this page. Install Agent Theatre to debug your own runs.</p>}

      {tab === 'compare' && runA && runB ? (
        <Compare key={`${runA.session.id}:${runB.session.id}`} a={runA} b={runB} onPickStep={(i) => { seek(i); setTab('inspect') }} />
      ) : !runA ? (
        <p className="muted dbg-banner">{aId ? 'Loading run…' : 'No recorded runs found yet.'}</p>
      ) : !steps.length ? (
        <p className="muted dbg-banner">This run has no steps yet.</p>
      ) : (
        <>
          <section className="dbg-card dbg-scrub" aria-label="Timeline">
            <div className="dbg-row">
              <button type="button" onClick={() => seek(0)} aria-label="First step">⏮</button>
              <button type="button" onClick={() => seek(cursor - 1)} aria-label="Previous step">◀</button>
              <input type="range" min={0} max={steps.length - 1} value={cursor} aria-label="Step" onChange={(e) => seek(Number(e.target.value))} />
              <button type="button" onClick={() => seek(cursor + 1)} aria-label="Next step">▶</button>
              <button type="button" onClick={() => seek(steps.length - 1)} aria-label="Last step">⏭</button>
              <span className="dbg-pos">{cursor + 1} / {steps.length}</span>
              <button type="button" className={errorAt >= 0 ? 'dbg-danger' : ''} disabled={errorAt < 0} onClick={() => seek(errorAt)}>
                {errorAt >= 0 ? `⚠ Jump to first error (step ${errorAt + 1})` : 'No errors'}
              </button>
            </div>
            <div className="dbg-strip" aria-hidden>
              {steps.map((s) => (
                <span key={s.id} className={`${s.index <= cursor ? 'past' : ''} ${stepStatus(s) === 'error' ? 'err' : ''}`} style={{ ['--c' as string]: badge(s).color }} onClick={() => seek(s.index)} />
              ))}
            </div>
            <p className="muted">
              {runA.session.title} · {skinFor(runA.session.agent).name} · {total.toolCalls} tool calls · {total.errors} errors · {fmtTokens(total.tokensIn)} in / {fmtTokens(total.tokensOut)} out · {fmtMs(total.durationMs)}. Use ← → to step.
            </p>
          </section>

          <div className="dbg-split">
            <ol className="dbg-steps dbg-card" ref={listRef} aria-label="Steps">
              {steps.map((s) => <StepRow key={s.id} step={s} active={s.index === cursor} future={s.index > cursor} onSelect={() => { seek(s.index); setEditing(false) }} />)}
            </ol>
            <div className="dbg-side">
              {step && <Inspector step={step} steps={steps} runStart={steps[0].ts} onEdit={step.editable && !editing ? () => setEditing(true) : undefined} />}
              {step?.editable && editing && (
                <RerunPanel
                  session={runA.session.id}
                  step={step}
                  enabled={enabled}
                  busy={running}
                  onClose={() => setEditing(false)}
                  onStarted={(fork) => { setForks((all) => [fork, ...all]); setEditing(false) }}
                />
              )}
              <ForkList
                forks={runForks}
                onCompare={compareWith}
                onCancel={(id) => { void cancelRerun(id).then(() => listForks()).then((f) => setForks(f.forks)).catch(() => {}) }}
              />
            </div>
          </div>
        </>
      )}
      <footer className="dbg-foot">Runs are read from local transcripts and stay on this machine. Tool results are shortened previews; thinking text is not recorded.</footer>
    </div>
  )
}
