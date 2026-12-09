import { Bug, FileJson, GraduationCap, Layers, Radio, Theater } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import type { SessionInfo, TheatreEvent } from '../../../shared/events'
import { skinFor } from '../agents'
import { AgentFace } from '../components/PixelAgent'
import { ContextInspector } from '../components/ContextInspector'
import { useLiveSession } from '../useLiveSession'
import Canvas from './Canvas'
import { eventItem, parseLog, StepBuilder, type LogFile, type ParsedLog } from './logAdapter'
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
  const [contextOpen, setContextOpen] = useState(false)
  const [logSource, setLogSource] = useState<ParsedLog['source']>('unknown')
  const [liveAgent, setLiveAgent] = useState('claude-code')
  const importRequest = useRef(0)
  const importedContext = useRef<TheatreEvent[]>([])
  const player = usePlayer()
  const codexLog = mode === 'log' && logSource === 'codex'
  const mixedLog = mode === 'log' && logSource === 'mixed'
  const providerLive = mode === 'live' && liveAgent !== 'claude-code'
  const claudeView = !codexLog && !mixedLog && !providerLive
  const skin = skinFor(mode === 'live' ? liveAgent : codexLog ? 'codex' : mixedLog ? 'agent' : 'claude-code')
  const [liveInfo, setLiveInfo] = useState('')
  const builder = useRef<{ player: StepBuilder; external: boolean; sessionId: string } | null>(null)
  const { load, append } = player

  const acceptSession = useCallback((session: SessionInfo, backlog: TheatreEvent[]) => {
    const next = new StepBuilder()
    const external = session.agent !== 'claude-code'
    for (const event of backlog) next.feed(eventItem(event, external))
    builder.current = { player: next, external, sessionId: session.id }
    setLiveAgent(session.agent)
    setLiveInfo(`Following “${session.title}” in ${session.project}`)
    load(next.steps.slice(), true, true)
  }, [load])
  const acceptEvents = useCallback((events: TheatreEvent[]) => {
    const current = builder.current
    if (!current) return
    for (const event of events) current.player.feed(eventItem(event, current.external))
    append(current.player.steps.slice())
  }, [append])
  const { sessions, following, connected, follow } = useLiveSession(mode === 'live', acceptSession, acceptEvents)

  const visited = useMemo(() => new Set(player.steps.slice(0, player.index + 1).flatMap((s) => s.nodes)), [player.steps, player.index])

  function switchMode(m: Mode) {
    if (m === mode) return
    importRequest.current++
    setMode(m)
    setSummary('')
    setError('')
    setBusy(false)
    setLogSource('unknown')
    setAnatomy(false)
    setContextOpen(false)
    importedContext.current = []
    setLiveInfo('')
    setLiveAgent('claude-code')
    player.load([], false)
  }

  function openLog(files: LogFile[], label: string) {
    const { steps, stats, source, contextEvents } = parseLog(files)
    importedContext.current = source === 'claude-code' ? contextEvents : []
    setLogSource(steps.length ? source : 'unknown')
    setAnatomy(false)
    setContextOpen(false)
    if (!steps.length) {
      setError('No supported events found. Choose a Claude Code session file or a Codex CLI export from codex exec --json.')
      setSummary('')
      player.load([], false)
      return
    }
    setError('')
    const format = source === 'codex' ? ' · Codex CLI' : source === 'mixed' ? ' · Claude Code + Codex CLI' : ''
    const prompts = source === 'claude-code' ? ` · ${stats.prompts} prompts` : ''
    const usage = source === 'claude-code' ? ` · ${stats.subagents} sub-agents · ${stats.outputTokens.toLocaleString()} output tokens` : ''
    setSummary(
      `${label}${format}: ${stats.lines.toLocaleString()} lines${prompts} · ${stats.tools} tool calls${usage}` +
        (stats.bad ? ` · ${stats.bad} unreadable lines skipped` : '') +
        (stats.truncated ? ` · showing the last ${steps.length.toLocaleString()} steps` : ''),
    )
    player.load(steps, true)
  }

  async function onFiles(list: File[]) {
    const files = list.filter((f) => f.name.endsWith('.jsonl'))
    if (!files.length) return setError('Please choose a .jsonl file.')
    if (files.reduce((a, f) => a + f.size, 0) > MAX_BYTES) return setError('Those files are over 80 MB. Try a smaller session.')
    const request = ++importRequest.current
    setBusy(true)
    try {
      const logs = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })))
      if (request === importRequest.current) openLog(logs, files.length === 1 ? files[0].name : `${files.length} files`)
    } catch (e) {
      if (request === importRequest.current) setError(`Could not read the file: ${(e as Error).message}`)
    } finally {
      if (request === importRequest.current) setBusy(false)
    }
  }

  async function onSample(source: 'claude-code' | 'codex') {
    const request = ++importRequest.current
    const filename = source === 'codex' ? 'sample-codex-session.jsonl' : 'sample-session.jsonl'
    setBusy(true)
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}${filename}`)
      if (!r.ok) throw new Error(String(r.status))
      const text = await r.text()
      if (request === importRequest.current) openLog([{ name: filename, text }], 'Sample session')
    } catch {
      if (request === importRequest.current) setError('Could not load the sample file.')
    } finally {
      if (request === importRequest.current) setBusy(false)
    }
  }

  const canInspectContext = claudeView && mode !== 'sim'
  const contextEvents = mode === 'live' ? builder.current?.player.contextEvents ?? [] : importedContext.current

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
            <h1>{mixedLog ? 'Agent Theatre' : skin.name} <span>{providerLive ? 'live session' : claudeView ? 'behind the scenes' : 'session replay'}</span></h1>
            <p>{claudeView ? 'Agent Theatre · simplified teaching model, not affiliated with Anthropic' : 'Recorded events on the reference diagram'}</p>
          </div>
        </div>
        <div className="arch-switch" role="tablist" aria-label="Mode">
          <button role="tab" aria-selected={mode === 'sim'} onClick={() => switchMode('sim')}><GraduationCap size={14} /> Interactive Simulator</button>
          <button role="tab" aria-selected={mode === 'log'} onClick={() => switchMode('log')}><FileJson size={14} /> Real Session Log</button>
          <button role="tab" aria-selected={mode === 'live'} onClick={() => switchMode('live')} disabled={STATIC} title={STATIC ? 'Run Agent Theatre locally to watch live sessions' : 'Watch a local coding-agent session'}><Radio size={14} /> Live Session</button>
        </div>
        {claudeView && <button className="arch-btn" aria-pressed={anatomy} onClick={() => setAnatomy((v) => !v)}><Layers size={14} /> What gets sent?</button>}
        <a className="arch-btn" href="#debug"><Bug size={14} /> Run Debugger</a>
        <a className="arch-btn" href="#stage"><Theater size={14} /> Cartoon Stage</a>
      </header>

      <div className="arch-panel flex flex-col gap-2.5 p-2.5">
        {mode === 'sim' ? (
          <SimulatorInput presets={PRESETS} onRun={(p) => player.load(simulate(p), true)} />
        ) : mode === 'log' ? (
          <LogInput onFiles={onFiles} onSample={onSample} summary={summary} error={error} busy={busy} codex={codexLog || mixedLog} />
        ) : (
          <LiveInput sessions={sessions} following={following} connected={connected} onFollow={follow} info={liveInfo} />
        )}
        <Controls player={player} showContext={claudeView} onInspectContext={canInspectContext ? () => setContextOpen(true) : undefined} />
      </div>
      {canInspectContext && contextOpen && (
        <ContextInspector
          key={mode === 'live' ? builder.current?.sessionId : importRequest.current}
          events={contextEvents}
          cursor={player.step?.contextCursor ?? 0}
          onClose={() => setContextOpen(false)}
        />
      )}

      <div className={`arch-main ${selected ? 'has-inspector' : ''}`}>
        <div className="arch-left">
          <MiniTerminal player={player} idleText={codexLog ? '$ codex exec --json' : mixedLog || providerLive ? 'Waiting for a recorded event.' : undefined} />
          <TokenSpend player={player} source={providerLive ? 'live' : codexLog ? 'codex' : mixedLog ? 'mixed' : 'claude-code'} />
        </div>
        <section className="arch-panel arch-canvas">
          <Canvas step={player.step} visited={visited} selected={selected} waiting={player.waiting} speed={player.speed} onSelect={setSelected} />
          {player.step && <div className="arch-loop">Agentic loop #{player.step.loop}</div>}
          {claudeView && anatomy && <RequestAnatomy onClose={() => setAnatomy(false)} />}
        </section>
        {selected && <Inspector id={selected} player={player} onClose={() => setSelected(null)} />}
      </div>
    </div>
  )
}
