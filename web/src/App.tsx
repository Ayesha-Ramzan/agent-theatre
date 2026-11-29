import { useState } from 'react'
import type { TheatreEvent } from '../../shared/events'
import { Details, Explainer, LoopDiagram, Stats, Timeline, TopBar } from './components/Panels'
import { Stage } from './components/Stage'
import { useTheatre } from './useTheatre'

export default function App() {
  const t = useTheatre()
  const [selected, setSelected] = useState<TheatreEvent | null>(null)
  const { scene } = t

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
            <span className="task-label">{t.mode === 'demo' ? 'Demo task' : 'Task'}</span>
            <p>{scene.prompt || (t.session ? `Watching “${t.session.title}”. Waiting for the next prompt…` : 'Waiting for Claude Code…')}</p>
            {t.mode === 'live' && !t.connected && <span className="warn">server offline: run `npx agent-theatre`</span>}
          </div>
          <Stage scene={scene} />
        </div>
        <aside className="side-col">
          <LoopDiagram scene={scene} />
          <Explainer scene={scene} />
          <Stats scene={scene} />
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

      {selected && <Details event={selected} events={t.events} onClose={() => setSelected(null)} />}

      <footer>
        Agent Theatre reads Claude Code's local transcripts on your machine. Nothing is uploaded. Not affiliated with Anthropic.
      </footer>
    </div>
  )
}
