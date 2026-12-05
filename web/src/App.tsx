import { useEffect, useRef, useState } from 'react'
import type { TheatreEvent } from '../../shared/events'
import { Details, Explainer, LoopDiagram, Stats, Timeline, TopBar } from './components/Panels'
import { Stage } from './components/Stage'
import { AgentFace } from './components/PixelAgent'
import { ContextInspector } from './components/ContextInspector'
import { skinFor } from './agents'
import { useTheatre } from './useTheatre'

export default function App() {
  const t = useTheatre()
  const [selected, setSelected] = useState<TheatreEvent | null>(null)
  const [contextSelection, setContextSelection] = useState<{ session?: string; cursor?: number; agent?: string }>()
  const [exporting, setExporting] = useState(false)
  const [exportStatus, setExportStatus] = useState('')
  const exportRequest = useRef<AbortController | null>(null)
  const { scene } = t
  const skin = skinFor(t.session?.agent)
  const claudeContext = !t.session || t.session.agent === 'claude-code'

  useEffect(() => () => exportRequest.current?.abort(), [])
  useEffect(() => setContextSelection(undefined), [t.session?.id])

  async function exportReplay() {
    if (exportRequest.current) return
    const request = new AbortController()
    exportRequest.current = request
    setExporting(true)
    setExportStatus('Preparing replay…')
    try {
      const { makeStageGif, downloadStageGif } = await import('./stageExport')
      const gif = await makeStageGif(t.events, t.session?.agent, t.speed, request.signal, (done, total) => {
        setExportStatus(`Rendering GIF frame ${done} of ${total}…`)
      })
      request.signal.throwIfAborted()
      downloadStageGif(gif)
      setExportStatus('GIF download started.')
    } catch {
      setExportStatus(request.signal.aborted ? 'GIF export cancelled.' : 'Could not create the replay GIF.')
    } finally {
      exportRequest.current = null
      setExporting(false)
    }
  }

  return (
    <div className="app">
      <TopBar
        mode={t.mode}
        connected={t.connected}
        sessions={t.sessions}
        session={t.session}
        following={t.following}
        playing={t.playing}
        speed={t.speed}
        cursor={t.cursor}
        total={t.events.length}
        staticBuild={t.staticBuild}
        onFollow={t.follow}
        onReplay={t.replay}
        onDemo={t.demo}
        onLive={t.goLive}
        onPlay={t.setPlaying}
        onSpeed={t.setSpeed}
        onSeek={(i) => {
          t.setCursor(i)
          t.setPlaying(false)
        }}
      />

      <main className="layout">
        <div className="main-col">
          <div className="task">
            <div className="performer" style={{ ['--c' as string]: skin.color, ['--cs' as string]: skin.soft }} title={`Agent: ${skin.name} by ${skin.maker}`}>
              <AgentFace skin={skin} size={38} />
              <div>
                <span>now performing</span>
                <b>{skin.name}</b>
                <small>by {skin.maker}</small>
              </div>
            </div>
            <span className="task-label">{t.mode === 'demo' ? 'Demo task' : 'Task'}</span>
            <p>{scene.prompt || (t.session ? `Watching “${t.session.title}”. Waiting for the next prompt…` : `Waiting for ${skin.name}…`)}</p>
            {t.mode === 'live' && !t.connected && <span className="warn">Server offline. Run npm run dev.</span>}
          </div>
          {t.sourceError && <p className="task" role="alert">{t.sourceError}</p>}
          <Stage scene={scene} agentId={t.session?.agent} />
          {(exporting || (t.mode !== 'live' && t.events.length > 0)) && (
            <div className="player">
              <button type="button" disabled={exporting} aria-describedby="gif-export-status" onClick={() => { void exportReplay() }}>Export replay GIF</button>
              {exporting && <button type="button" onClick={() => exportRequest.current?.abort()}>Cancel export</button>}
              <span className="muted" id="gif-export-status" role="status">
                {exportStatus || 'Exports the Stage with captions. Longer replays are condensed.'}
              </span>
            </div>
          )}
        </div>
        <aside className="side-col">
          <LoopDiagram scene={scene} />
          <Explainer scene={scene} />
          <Stats scene={scene} showContext={claudeContext} onInspectContext={claudeContext ? () => setContextSelection({ session: t.session?.id }) : undefined} />
        </aside>
      </main>

      <Timeline
        events={t.events}
        cursor={t.cursor}
        onSelect={setSelected}
        canSeek={t.mode !== 'live'}
        onSeek={(i) => {
          t.setCursor(i)
          t.setPlaying(false)
        }}
      />

      {selected && <Details
        event={selected}
        events={t.events}
        onClose={() => setSelected(null)}
        onInspectContext={claudeContext && t.events.includes(selected) ? () => {
          setContextSelection({ session: t.session?.id, cursor: t.events.indexOf(selected) + 1, agent: selected.agent })
          setSelected(null)
        } : undefined}
      />}

      {claudeContext && contextSelection && contextSelection.session === t.session?.id && (
        <ContextInspector events={t.events} cursor={contextSelection.cursor ?? t.cursor} initialAgent={contextSelection.agent} onClose={() => setContextSelection(undefined)} />
      )}

      <footer>
        Agent Theatre reads supported session transcripts locally. Session data and GIFs stay on your device.
      </footer>
    </div>
  )
}
