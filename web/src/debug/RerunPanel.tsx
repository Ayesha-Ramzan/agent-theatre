// "Edit & re-run from here": edit one prompt step and start the agent headless with it.

import { useEffect, useState } from 'react'
import type { RunStep } from '../../../shared/runDebug'
import { previewRerun, startRerun, STATIC, type ForkRecord, type RerunPreview } from './api'

export function RerunPanel(props: {
  session: string
  step: RunStep
  enabled: boolean
  busy: boolean // another re-run is still going
  onStarted: (fork: ForkRecord) => void
  onClose: () => void
}) {
  const { session, step } = props
  const [text, setText] = useState(step.detail)
  const [history, setHistory] = useState(step.index > 0)
  const [preview, setPreview] = useState<RerunPreview | null>(null)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [copied, setCopied] = useState('')

  useEffect(() => {
    setText(step.detail)
    setHistory(step.index > 0)
  }, [step.id, step.detail, step.index])

  useEffect(() => {
    if (STATIC || !text.trim()) return setPreview(null)
    let live = true
    const t = setTimeout(() => {
      previewRerun(session, step.id, text, history)
        .then((p) => { if (live) { setPreview(p); setError('') } })
        .catch((e: Error) => { if (live) { setPreview(null); setError(e.message) } })
    }, 350)
    return () => { live = false; clearTimeout(t) }
  }, [session, step.id, text, history])

  async function run() {
    setStarting(true)
    setError('')
    try {
      props.onStarted(await startRerun(session, step.id, text, history))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setStarting(false)
    }
  }

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
    } catch {
      setCopied('')
    }
  }

  const unchanged = text.trim() === step.detail.trim() && !history
  const canRun = props.enabled && !props.busy && !starting && !!text.trim() && preview?.projectExists !== false

  return (
    <section className="dbg-card dbg-rerun" aria-label="Edit and re-run">
      <header>
        <h3>Edit &amp; re-run from step {step.index + 1}</h3>
        <button type="button" className="dbg-ghost" onClick={props.onClose} aria-label="Close editor">✕</button>
      </header>
      <label className="dbg-label" htmlFor="rerun-text">New prompt</label>
      <textarea id="rerun-text" value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={20000} />
      {step.index > 0 && (
        <label className="dbg-check">
          <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} />
          Include earlier turns as context
          <span className="dbg-tag warn" title="Headless agents cannot resume from the middle of a session. Earlier prompts and answers are replayed as plain text, but earlier tool results are not.">approximation</span>
        </label>
      )}
      <p className="muted">
        A new run starts in the original project folder with the agent’s default permissions. Its transcript is recorded like any other session and linked back here as a fork.
      </p>

      {STATIC ? (
        <p className="dbg-note">Re-runs need the local server: run <code>npx agent-theatre --allow-rerun</code>.</p>
      ) : preview && (
        <div className="dbg-preview">
          <div><span className="dbg-label">Command</span><code>{preview.command}</code></div>
          <div><span className="dbg-label">Folder</span><code>{preview.project}</code>{!preview.projectExists && <span className="dbg-tag err">missing</span>}</div>
          {!props.enabled && (
            <p className="dbg-note">
              Re-runs are off. Restart with <code>npx agent-theatre --allow-rerun</code> (or <code>npm run dev:rerun</code>), or copy the prompt and run the command yourself in that folder.
              <span className="dbg-row">
                <button type="button" onClick={() => void copy('prompt', preview.prompt)}>Copy prompt</button>
                <button type="button" onClick={() => void copy('command', preview.copyCommand)}>Copy command</button>
                <span role="status" className="muted">{copied && `Copied ${copied}.`}</span>
              </span>
            </p>
          )}
        </div>
      )}
      {error && <p className="dbg-error" role="alert">{error}</p>}
      <div className="dbg-row">
        <button type="button" className="dbg-primary" disabled={!canRun} onClick={() => void run()}>
          {starting ? 'Starting…' : props.busy ? 'Another re-run is going' : 'Re-run with this prompt'}
        </button>
        {unchanged && <span className="muted">Same prompt: useful to check whether the run is repeatable.</span>}
      </div>
    </section>
  )
}
