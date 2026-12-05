import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { TheatreEvent } from '../../../shared/events'
import { collectContext } from '../contextInspector'
import { getModelKnowledge, modelDocs } from '../modelKnowledge'
import './contextInspector.css'

interface Props {
  events: readonly TheatreEvent[]
  cursor: number
  initialAgent?: string
  onClose: () => void
}

const showNumber = (value: number | undefined) => value?.toLocaleString() ?? 'Unavailable'
const showTime = (value: number | undefined) => value === undefined ? 'Time unavailable' : new Date(value).toLocaleTimeString()

export function ContextInspector({ events, cursor, initialAgent = 'main', onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const agentSelectId = useId()
  const requestSelectId = useId()
  const [agent, setAgent] = useState(initialAgent)
  const [requestIndex, setRequestIndex] = useState<number>()
  const snapshot = useMemo(() => collectContext(events, cursor, agent, requestIndex), [events, cursor, agent, requestIndex])
  const { request, model, compaction, sources, agents } = snapshot
  const profile = getModelKnowledge(model)
  const requestValue = snapshot.requests.some((entry) => entry.index === requestIndex) ? requestIndex : ''

  useEffect(() => {
    const dialog = ref.current
    const previous = document.activeElement
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  return (
    <dialog ref={ref} className="context-inspector" aria-labelledby="context-inspector-title" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header className="context-inspector-header">
        <h2 id="context-inspector-title">Context Inspector</h2>
        <button type="button" className="context-inspector-trigger" onClick={onClose}>Close</button>
      </header>
      <div className="context-inspector-body">
        <div className="context-inspector-control">
          <label htmlFor={agentSelectId}>Agent</label>
          <select id={agentSelectId} value={agents.some(([id]) => id === agent) ? agent : 'main'} onChange={(event) => { setAgent(event.target.value); setRequestIndex(undefined) }}>
            {agents.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>

        <section>
          <h3>Model request timeline</h3>
          {request ? <>
            <div className="context-inspector-control">
              <label htmlFor={requestSelectId}>Request to inspect</label>
              <select id={requestSelectId} value={requestValue} onChange={(event) => setRequestIndex(event.target.value ? Number(event.target.value) : undefined)}>
                <option value="">Latest at playback position</option>
                {snapshot.requests.map((entry) => (
                  <option key={entry.index} value={entry.index}>Request {entry.number} · {showTime(entry.observedAt)}</option>
                ))}
              </select>
            </div>
            <p><span className="context-inspector-status">Recorded</span> Request {request.number} usage · {showTime(request.observedAt)}</p>
            {request.previousInput && <p>Last observed input event before the response: {request.previousInput}.</p>}
            <p><span className="context-inspector-status">Estimated</span> Context was used before this response. The log does not timestamp when the model began reading it.</p>
            <dl className="context-inspector-metrics">
              <div><dt>Fresh input</dt><dd>{showNumber(request.counts.input)}</dd></div>
              <div><dt>Cache read</dt><dd>{showNumber(request.counts.cacheRead)}</dd></div>
              <div><dt>Cache write</dt><dd>{showNumber(request.counts.cacheWrite)}</dd></div>
              <div><dt>Output</dt><dd>{showNumber(request.counts.output)}</dd></div>
              <div><dt>Total input</dt><dd>{showNumber(request.inputTotal)}</dd></div>
            </dl>
          </> : <p><span className="context-inspector-status">Unavailable</span> No request usage has been recorded at this step.</p>}
        </section>

        <section>
          <h3>Observed context sources</h3>
          <p>Recent transcript entries {requestValue === '' ? 'through this playback step' : 'before the selected response'}. The full request payload and cache contents are unavailable.</p>
          {sources.length ? <div className="context-inspector-sources">
            {sources.map((source) => (
              <details key={source.id}>
                <summary><span>{source.title}</span><small>{source.kind} · Recorded</small></summary>
                {source.path && <code>{source.path}</code>}
                {source.preview ? <pre>{source.preview}</pre> : <p>Preview unavailable</p>}
              </details>
            ))}
          </div> : <p>No source entries have been recorded for this agent at this step.</p>}
        </section>

        <section>
          <h3>Compaction</h3>
          {compaction ? <>
            <p><span className="context-inspector-status">Recorded</span> History compaction. Values are total input of the nearest recorded requests.</p>
            <dl className="context-inspector-metrics">
              <div><dt>Before</dt><dd>{showNumber(compaction.before)}</dd></div>
              <div><dt>After</dt><dd>{showNumber(compaction.after)}</dd></div>
            </dl>
          </> : <p>No compaction recorded for this agent at this step.</p>}
        </section>

        <section>
          <h3>Model Knowledge</h3>
          <p>Claude learns general knowledge during Anthropic training. It uses conversation, files and other runtime inputs for the current task.</p>
          <dl className="context-inspector-metrics">
            <div><dt>Recorded model</dt><dd>{profile?.name ?? model ?? 'Unavailable'}</dd></div>
            <div><dt>Published knowledge cutoff</dt><dd>{profile?.knowledge ?? 'Unavailable'}</dd></div>
            <div><dt>Published training cutoff</dt><dd>{profile?.training ?? 'Unavailable'}</dd></div>
          </dl>
          <p><a href={profile?.docsUrl ?? modelDocs} target="_blank" rel="noreferrer">Anthropic model documentation</a></p>
        </section>
      </div>
    </dialog>
  )
}
