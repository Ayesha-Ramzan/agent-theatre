// Side-by-side diff of two runs: metrics, aligned steps and the final answers.

import { useMemo, useState } from 'react'
import { diffRuns, type DiffRow, type RunMetrics, type RunStep } from '../../../shared/runDebug'
import type { RunData } from './api'
import { badge, fmtMs, fmtTokens } from './format'

const STATUS: Record<DiffRow['status'], string> = { same: 'Same', changed: 'Changed', onlyA: 'Only in A', onlyB: 'Only in B' }

function Delta({ a, b, lowerIsBetter = true, format = String }: { a: number; b: number; lowerIsBetter?: boolean; format?: (n: number) => string }) {
  if (a === b) return <span className="muted">=</span>
  const better = lowerIsBetter ? b < a : b > a
  return <span className={better ? 'dbg-good' : 'dbg-bad'}>{b > a ? '+' : '−'}{format(Math.abs(b - a))}</span>
}

function MetricsTable({ a, b }: { a: RunMetrics; b: RunMetrics }) {
  const rows: Array<[string, number, number, ((n: number) => string)?]> = [
    ['Steps', a.steps, b.steps],
    ['Tool calls', a.toolCalls, b.toolCalls],
    ['Errors', a.errors, b.errors],
    ['Input tokens', a.tokensIn, b.tokensIn, fmtTokens],
    ['Output tokens', a.tokensOut, b.tokensOut, fmtTokens],
    ['Duration', a.durationMs, b.durationMs, fmtMs],
    ['Files edited', a.files.length, b.files.length],
  ]
  return (
    <table className="dbg-metrics">
      <thead><tr><th scope="col">Metric</th><th scope="col">Run A</th><th scope="col">Run B</th><th scope="col">Change</th></tr></thead>
      <tbody>
        {rows.map(([label, x, y, f]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{f ? f(x) : x}</td>
            <td>{f ? f(y) : y}</td>
            <td><Delta a={x} b={y} format={f} lowerIsBetter={label !== 'Files edited'} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Cell({ step }: { step?: RunStep }) {
  if (!step) return <div className="dbg-cell empty" />
  const b = badge(step)
  return (
    <div className="dbg-cell">
      <span className="dbg-badge" style={{ ['--c' as string]: b.color }}>{b.label}</span>
      <span className="dbg-cell-title">{step.title}</span>
      {step.ok === false && <span className="dbg-tag err">error</span>}
    </div>
  )
}

function Detail({ step }: { step?: RunStep }) {
  if (!step) return <div className="dbg-cell-detail muted">Not in this run.</div>
  return (
    <div className="dbg-cell-detail">
      {step.detail && <pre>{step.detail}</pre>}
      {step.output !== undefined && <pre className={step.ok === false ? 'err' : ''}>{step.output || '(no output)'}</pre>}
    </div>
  )
}

export function Compare({ a, b, onPickStep }: { a: RunData; b: RunData; onPickStep: (stepIndex: number) => void }) {
  const diff = useMemo(() => diffRuns(a.events, b.events), [a.events, b.events])
  const [hideSame, setHideSame] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const changed = diff.rows.filter((r) => r.status !== 'same').length
  const diverged = diff.divergedAt >= 0 ? diff.rows[diff.divergedAt] : undefined

  return (
    <div className="dbg-compare">
      <section className="dbg-card">
        <header><h3>Summary</h3></header>
        <p className="dbg-verdict">
          {diverged
            ? <>The runs diverge at row {diff.divergedAt + 1}: {STATUS[diverged.status].toLowerCase()} “{(diverged.a ?? diverged.b)!.title}”. {changed} of {diff.rows.length} rows differ.</>
            : <>The runs took the same steps with the same results.</>}
        </p>
        {diverged?.a && <button type="button" onClick={() => onPickStep(diverged.a!.index)}>Inspect that step in run A</button>}
        <MetricsTable a={diff.a} b={diff.b} />
      </section>

      <section className="dbg-card">
        <header>
          <h3>Steps side by side</h3>
          <label className="dbg-check"><input type="checkbox" checked={hideSame} onChange={(e) => setHideSame(e.target.checked)} /> Hide identical steps</label>
        </header>
        <div className="dbg-diff-head"><span /><span>Run A · {a.session.title}</span><span>Run B · {b.session.title}</span></div>
        <ol className="dbg-diff">
          {diff.rows.map((row, i) => (hideSame && row.status === 'same') ? null : (
            <li key={i} className={`dbg-diff-row ${row.status}`}>
              <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                <span className="dbg-diff-status" title={STATUS[row.status]}>{STATUS[row.status]}</span>
                <Cell step={row.a} />
                <Cell step={row.b} />
              </button>
              {open === i && (
                <div className="dbg-diff-detail">
                  <span />
                  <Detail step={row.a} />
                  <Detail step={row.b} />
                </div>
              )}
            </li>
          ))}
        </ol>
        <p className="muted">Steps are matched by kind and tool, in order. Thinking and turn markers are left out.</p>
      </section>

      <section className="dbg-card">
        <header><h3>Final answer</h3></header>
        {diff.answer.length ? (
          <pre className="dbg-linediff" aria-label="Line diff of the final answers">
            {diff.answer.map((l, i) => (
              <div key={i} className={l.op}><span aria-hidden>{l.op === 'add' ? '+' : l.op === 'del' ? '−' : ' '}</span>{l.text || ' '}</div>
            ))}
          </pre>
        ) : <p className="muted">Neither run gave a final answer.</p>}
      </section>
    </div>
  )
}
