import { FileJson, GraduationCap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { skinFor } from '../agents'
import { AgentFace } from '../components/PixelAgent'
import Canvas from './Canvas'
import { parseLog, type LogFile } from './logAdapter'
import { GROUPS, type NodeId } from './model'
import { Controls, Inspector, LogInput, MiniTerminal, SimulatorInput } from './Panels'
import { PRESETS, simulate } from './scenarios'
import './arch.css'
import { usePlayer } from './usePlayer'

type Mode = 'sim' | 'log'
const MAX_BYTES = 80 * 1024 * 1024

export default function ArchitectureApp() {
  const [mode, setMode] = useState<Mode>('sim')
  const [selected, setSelected] = useState<NodeId | null>(null)
  const [summary, setSummary] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const player = usePlayer()
  const skin = skinFor('claude-code')

  const visited = useMemo(() => new Set(player.steps.slice(0, player.index + 1).flatMap((s) => s.nodes)), [player.steps, player.index])

  function switchMode(m: Mode) {
    if (m === mode) return
    setMode(m)
    setSummary('')
    setError('')
    player.load([], false)
  }

  function openLog(files: LogFile[], label: string) {
    const { steps, stats } = parseLog(files)
    if (!steps.length) {
      setError('No Claude Code events found. Pick a session .jsonl from ~/.claude/projects/.')
      setSummary('')
      player.load([], false)
      return
    }
    setError('')
    setSummary(
      `${label}: ${stats.lines.toLocaleString()} lines · ${stats.prompts} prompts · ${stats.tools} tool calls · ${stats.subagents} sub-agents · ${stats.outputTokens.toLocaleString()} output tokens` +
        (stats.bad ? ` · ${stats.bad} unreadable lines skipped` : '') +
        (stats.truncated ? ` · showing the last ${steps.length.toLocaleString()} steps` : ''),
    )
    player.load(steps, true)
  }

  async function onFiles(list: File[]) {
    const files = list.filter((f) => f.name.endsWith('.jsonl'))
    if (!files.length) return setError('Please choose a .jsonl file.')
    if (files.reduce((a, f) => a + f.size, 0) > MAX_BYTES) return setError('Those files are over 80 MB. Try a smaller session.')
    setBusy(true)
    try {
      openLog(await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() }))), files.length === 1 ? files[0].name : `${files.length} files`)
    } catch (e) {
      setError(`Could not read the file: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  async function onSample() {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}sample-session.jsonl`)
      if (!r.ok) throw new Error(String(r.status))
      openLog([{ name: 'sample-session.jsonl', text: await r.text() }], 'Sample session')
    } catch {
      setError('Could not load the sample file.')
    }
  }

  return (
    <div
      className="arch-root"
      // a file dropped outside the drop zone must not make the browser navigate away
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); if (mode === 'log') onFiles([...e.dataTransfer.files]) }}
    >
      <header className="flex flex-wrap items-center gap-3">
        <div className="arch-agent" title={`Agent: ${skin.name} by ${skin.maker}`}>
          <AgentFace skin={skin} size={40} />
          <div>
            <h1 className="text-sm font-bold text-white">{skin.name} <span className="font-normal text-slate-400">behind the scenes</span></h1>
            <p className="text-[11px] text-slate-500">Agent Theatre · conceptual architecture, not affiliated with Anthropic</p>
          </div>
        </div>
        <div className="arch-switch" role="tablist" aria-label="Mode">
          <button role="tab" aria-selected={mode === 'sim'} onClick={() => switchMode('sim')}><GraduationCap size={14} /> Interactive Simulator</button>
          <button role="tab" aria-selected={mode === 'log'} onClick={() => switchMode('log')}><FileJson size={14} /> Real Session Log</button>
        </div>
        <a className="arch-btn" href="#stage">🎭 Cartoon Stage →</a>
      </header>

      <div className="arch-panel flex flex-col gap-2.5 p-2.5">
        {mode === 'sim' ? (
          <SimulatorInput presets={PRESETS} onRun={(p) => player.load(simulate(p), true)} />
        ) : (
          <LogInput onFiles={onFiles} onSample={onSample} summary={summary} error={error} busy={busy} />
        )}
        <Controls player={player} />
      </div>

      <div className="arch-main">
        <MiniTerminal player={player} />
        <section className="arch-panel arch-canvas">
          <Canvas step={player.step} visited={visited} selected={selected} waiting={player.waiting} speed={player.speed} onSelect={setSelected} />
          <div className="arch-legend">
            {Object.values(GROUPS).map((g) => (
              <span key={g.title}><i style={{ background: g.color }} />{g.title}</span>
            ))}
          </div>
          {player.step && <div className="arch-loop">agentic loop #{player.step.loop}</div>}
          {selected && <Inspector id={selected} player={player} onClose={() => setSelected(null)} />}
        </section>
      </div>
    </div>
  )
}
