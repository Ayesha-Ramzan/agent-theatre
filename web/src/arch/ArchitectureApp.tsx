import { FileJson, GraduationCap, Layers, Radio, Theater } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ServerMessage, SessionInfo } from '../../../shared/events'
import { skinFor } from '../agents'
import { AgentFace } from '../components/PixelAgent'
import Canvas from './Canvas'
import { eventItem, parseLog, StepBuilder, type LogFile } from './logAdapter'
import { GROUPS, type NodeId } from './model'
import { Controls, Inspector, LiveInput, LogInput, MiniTerminal, RequestAnatomy, SimulatorInput, TokenSpend } from './Panels'
import { PRESETS, simulate } from './scenarios'
import './arch.css'
import { usePlayer } from './usePlayer'

type Mode = 'sim' | 'log' | 'live'
const STATIC = import.meta.env.MODE === 'demo'
const MAX_BYTES = 80 * 1024 * 1024

export default function ArchitectureApp() {
  const [mode, setMode] = useState<Mode>('sim')
  const [selected, setSelected] = useState<NodeId | null>(null)
  const [summary, setSummary] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [anatomy, setAnatomy] = useState(false)
  const player = usePlayer()
  const skin = skinFor('claude-code')
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [following, setFollowing] = useState('latest')
  const [connected, setConnected] = useState(false)
  const [liveInfo, setLiveInfo] = useState('')
  const ws = useRef<WebSocket | null>(null)
  const { load, append } = player

  // live: follow a running session through the local server
  useEffect(() => {
    if (mode !== 'live') return
    let builder = new StepBuilder()
    let closed = false
    let retry: ReturnType<typeof setTimeout>
    const connect = () => {
      const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/live`)
      ws.current = sock
      sock.onopen = () => setConnected(true)
      sock.onclose = () => {
        setConnected(false)
        if (!closed) retry = setTimeout(connect, 1500)
      }
      sock.onmessage = (m) => {
        const msg = JSON.parse(m.data) as ServerMessage
        if (msg.type === 'hello' || msg.type === 'sessions') setSessions(msg.sessions)
        if (msg.type === 'session') {
          builder = new StepBuilder()
          for (const e of msg.backlog) builder.feed(eventItem(e))
          setLiveInfo(`Following “${msg.session.title}” in ${msg.session.project}`)
          load(builder.steps.slice(), true, true)
        }
        if (msg.type === 'events') {
          for (const e of msg.events) builder.feed(eventItem(e))
          append(builder.steps.slice())
        }
      }
    }
    connect()
    return () => {
      closed = true
      clearTimeout(retry)
      ws.current?.close()
      ws.current = null
    }
  }, [mode, load, append])

  function follow(id: string) {
    setFollowing(id)
    ws.current?.send(JSON.stringify({ type: 'follow', session: id }))
  }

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
      <header className="arch-header">
        <div className="arch-agent" title={`Agent: ${skin.name} by ${skin.maker}`}>
          <AgentFace skin={skin} size={40} />
          <div>
            <h1>{skin.name} <span>behind the scenes</span></h1>
            <p>Agent Theatre · simplified teaching model, not affiliated with Anthropic</p>
          </div>
        </div>
        <div className="arch-switch" role="tablist" aria-label="Mode">
          <button role="tab" aria-selected={mode === 'sim'} onClick={() => switchMode('sim')}><GraduationCap size={14} /> Interactive Simulator</button>
          <button role="tab" aria-selected={mode === 'log'} onClick={() => switchMode('log')}><FileJson size={14} /> Real Session Log</button>
          <button role="tab" aria-selected={mode === 'live'} onClick={() => switchMode('live')} disabled={STATIC} title={STATIC ? 'Run Agent Theatre locally to watch live sessions' : 'Watch a running Claude Code session'}><Radio size={14} /> Live Session</button>
        </div>
        <button className="arch-btn" aria-pressed={anatomy} onClick={() => setAnatomy((v) => !v)}><Layers size={14} /> What gets sent?</button>
        <a className="arch-btn" href="#stage"><Theater size={14} /> Cartoon Stage</a>
      </header>

      <div className="arch-panel flex flex-col gap-2.5 p-2.5">
        {mode === 'sim' ? (
          <SimulatorInput presets={PRESETS} onRun={(p) => player.load(simulate(p), true)} />
        ) : mode === 'log' ? (
          <LogInput onFiles={onFiles} onSample={onSample} summary={summary} error={error} busy={busy} />
        ) : (
          <LiveInput sessions={sessions} following={following} connected={connected} onFollow={follow} info={liveInfo} />
        )}
        <Controls player={player} />
      </div>

      <div className={`arch-main ${selected ? 'has-inspector' : ''}`}>
        <div className="arch-left">
          <MiniTerminal player={player} />
          <TokenSpend player={player} />
        </div>
        <section className="arch-panel arch-canvas">
          <Canvas step={player.step} visited={visited} selected={selected} waiting={player.waiting} speed={player.speed} onSelect={setSelected} />
          {player.step && <div className="arch-loop">Agentic loop #{player.step.loop}</div>}
          {anatomy && <RequestAnatomy onClose={() => setAnatomy(false)} />}
        </section>
        {selected && <Inspector id={selected} player={player} onClose={() => setSelected(null)} />}
      </div>
    </div>
  )
}
