import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ToolCategory } from '../../../shared/events'
import type { Scene, Spot } from '../scene'
import { CATEGORY } from '../theme'
import { skinFor } from '../agents'
import { Prop } from './Props'
import { PixelAgent, spriteHeight } from './PixelAgent'
import { StationNote, AgentNote, type NoteTarget } from './Notes'

const INK = '#2b2118'
const W = 1000
const H = 560

// where each station's prop is drawn, and where the doodle stands to use it
const STATIONS: Record<Exclude<Spot, 'center'>, { prop: [number, number]; stand: [number, number] }> = {
  read: { prop: [115, 175], stand: [235, 250] },
  plan: { prop: [320, 100], stand: [345, 250] },
  skill: { prop: [500, 92], stand: [500, 245] },
  ask: { prop: [680, 100], stand: [655, 250] },
  web: { prop: [885, 175], stand: [765, 250] },
  write: { prop: [120, 440], stand: [245, 455] },
  mcp: { prop: [330, 470], stand: [390, 470] },
  other: { prop: [330, 470], stand: [390, 470] },
  terminal: { prop: [585, 470], stand: [480, 470] },
  agent: { prop: [885, 430], stand: [760, 455] },
}
const CENTER: [number, number] = [500, 370]

const s = { stroke: INK, strokeWidth: 2.6, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const }

function StationArt({ id, active }: { id: ToolCategory; active: boolean }) {
  const c = CATEGORY[id]
  const fill = active ? c.soft : '#fffdf8'
  const strong = active ? c.color : '#d8cdbd'
  switch (id) {
    case 'read':
      return (
        <g>
          <rect x={-62} y={-78} width={124} height={140} rx={4} fill={fill} {...s} />
          <path d="M-62,-30 L62,-30 M-62,18 L62,18" {...s} />
          {[-54, -40, -27, -12, 4, 18, 34].map((x, i) => (
            <rect key={i} x={x} y={-74 + (i % 3) * 4} width={12} height={40 - (i % 3) * 4} fill={i % 2 ? strong : '#fffdf8'} {...s} strokeWidth={2} />
          ))}
          {[-52, -36, -20, 10, 26, 42].map((x, i) => (
            <rect key={`b${i}`} x={x} y={-26 + (i % 2) * 6} width={13} height={40 - (i % 2) * 6} fill={i % 2 ? '#fffdf8' : strong} {...s} strokeWidth={2} />
          ))}
          <path d="M-48,58 L-48,62 M48,58 L48,62" {...s} />
        </g>
      )
    case 'write':
      return (
        <g>
          <path d="M-72,-6 L72,-6 L66,6 L-66,6 Z" fill={fill} {...s} />
          <path d="M-58,6 L-62,52 M58,6 L62,52 M-40,6 L-42,40 M40,6 L42,40" {...s} />
          <path d="M-40,-6 L-30,-34 L16,-30 L8,-6" fill="#fffdf8" {...s} />
          <path d="M-28,-24 L4,-22 M-30,-16 L0,-14" {...s} strokeWidth={1.6} />
          <g transform="translate(36,-20) rotate(60)">
            <rect x={-3} y={-18} width={6} height={28} fill={active ? '#f6c453' : '#fffdf8'} {...s} strokeWidth={2} />
          </g>
        </g>
      )
    case 'terminal':
      return (
        <g>
          <rect x={-54} y={-82} width={108} height={70} rx={6} fill={active ? INK : '#fffdf8'} {...s} />
          <text x={-42} y={-52} fontFamily="JetBrains Mono, monospace" fontSize={15} fill={active ? '#7ee2a8' : '#b9ad9c'}>
            {'$ _'}
          </text>
          <path d="M-36,-36 L10,-36 M-36,-26 L-4,-26" stroke={active ? '#7ee2a8' : '#d8cdbd'} strokeWidth={3} strokeLinecap="round" />
          <path d="M-8,-12 L-12,4 L12,4 L8,-12" fill="#fffdf8" {...s} />
          <rect x={-46} y={6} width={92} height={14} rx={3} fill={fill} {...s} />
        </g>
      )
    case 'web':
      return (
        <g>
          <rect x={-58} y={-62} width={116} height={110} rx={4} fill={active ? '#e9e2f8' : '#f4fbff'} {...s} />
          <path d="M0,-62 L0,48 M-58,-6 L58,-6" {...s} />
          <path d="M-46,-30 q6,-10 16,-4 q8,-8 16,2 q8,0 6,8 h-38 q-6,-2 0,-6" fill="#fff" {...s} strokeWidth={2} />
          <circle cx={30} cy={22} r={16} fill={active ? c.color : '#fffdf8'} {...s} />
          <path d="M14,22 L46,22 M30,6 Q20,22 30,38 Q40,22 30,6" fill="none" {...s} strokeWidth={1.8} />
          <path d="M-66,48 L66,48" {...s} strokeWidth={4} />
        </g>
      )
    case 'skill':
      return (
        <g>
          {[-20, 0, 20].map((r, i) => (
            <g key={i} transform={`translate(${(i - 1) * 22},-34) rotate(${r})`} className={active ? 'card-wiggle' : ''}>
              <rect x={-14} y={-22} width={28} height={40} rx={3} fill={i === 1 ? (active ? '#f6ecc8' : '#fffdf8') : '#fffdf8'} {...s} strokeWidth={2.2} />
              <path d="M0,-8 L3,-2 L9,-1 L4,3 L6,9 L0,5 L-6,9 L-4,3 L-9,-1 L-3,-2 Z" fill={active ? '#e0b83a' : '#e9dfcf'} stroke={INK} strokeWidth={1.4} />
            </g>
          ))}
          <path d="M-56,-20 L56,-20 L48,30 L-48,30 Z" fill={fill} {...s} />
          <path d="M-56,-20 L-70,-34 M56,-20 L70,-34" {...s} />
        </g>
      )
    case 'agent':
      return (
        <g>
          <path d="M-42,52 L-42,-74 Q0,-92 42,-74 L42,52" fill={fill} {...s} />
          <rect x={-30} y={-58} width={60} height={42} rx={3} fill="none" {...s} strokeWidth={1.8} />
          <rect x={-30} y={-6} width={60} height={44} rx={3} fill="none" {...s} strokeWidth={1.8} />
          <circle cx={30} cy={-2} r={4} fill={strong} {...s} strokeWidth={2} />
          <path d="M-60,52 L60,52" {...s} strokeWidth={4} />
        </g>
      )
    case 'plan':
      return (
        <g>
          <path d="M-30,50 L-14,-10 M30,50 L14,-10 M0,52 L0,-10" {...s} />
          <rect x={-50} y={-64} width={100} height={66} rx={4} fill={fill} {...s} />
          {[0, 1, 2].map((i) => (
            <g key={i} transform={`translate(-38,${-48 + i * 18})`}>
              <rect x={0} y={-6} width={11} height={11} rx={2} fill="#fffdf8" {...s} strokeWidth={1.8} />
              {i < 2 && <path d="M2,0 l3,3 l6,-8" fill="none" stroke={active ? c.color : INK} strokeWidth={2.4} strokeLinecap="round" />}
              <path d="M18,0 L66,0" {...s} strokeWidth={1.8} />
            </g>
          ))}
        </g>
      )
    case 'ask':
      return (
        <g>
          <path d="M0,52 L0,-30" {...s} strokeWidth={4} />
          <circle cx={0} cy={-56} r={30} fill={fill} {...s} />
          <text x={0} y={-42} textAnchor="middle" fontFamily="Caveat, cursive" fontWeight={700} fontSize={44} fill={active ? c.color : '#b9ad9c'}>
            ?
          </text>
          <path d="M-20,52 L20,52" {...s} strokeWidth={4} />
        </g>
      )
    default:
      return (
        <g>
          <path d="M-46,-14 L46,-14 L42,34 L-42,34 Z" fill={fill} {...s} />
          <path d="M-18,-14 L-18,-30 L18,-30 L18,-14" fill="none" {...s} strokeWidth={3} />
          <path d="M-46,4 L46,4" {...s} />
          <rect x={-6} y={-2} width={12} height={10} rx={2} fill={strong} {...s} strokeWidth={2} />
        </g>
      )
  }
}

const LABEL_Y: Partial<Record<ToolCategory, number>> = { read: 84, write: 72, terminal: 42, web: 70, skill: 52, agent: 74, plan: 72, ask: 74, mcp: 56 }

function Station({ id, active, open, onOpen }: { id: Exclude<Spot, 'center'>; active: boolean; open: boolean; onOpen: () => void }) {
  if (id === 'other') return null // shares the toolbox with mcp
  const [x, y] = STATIONS[id].prop
  const label = id === 'mcp' ? 'Toolbox (MCP)' : CATEGORY[id].station
  return (
    <g
      transform={`translate(${x},${y})`}
      className={`station clickable ${active ? 'active' : ''} ${open ? 'open' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={`${label}: what happens here`}
      onClick={(ev) => { ev.stopPropagation(); onOpen() }}
      onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && (ev.preventDefault(), onOpen())}
    >
      <circle r={88} fill="transparent" />
      {active && <circle r={92} fill={CATEGORY[id].soft} opacity={0.65} className="halo" />}
      <g filter="url(#sketch)">
        <StationArt id={id} active={active} />
      </g>
      <text y={LABEL_Y[id] ?? 70} textAnchor="middle" className="station-label" fill={active ? CATEGORY[id].color : '#8a7a66'}>
        {label}
      </text>
    </g>
  )
}

function Paper({ children }: { children: ReactNode }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="stage-svg" role="img" aria-label="Agent Theatre stage">
      <defs>
        <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
          <path d="M28,0 L0,0 0,28" fill="none" stroke="#efe5d4" strokeWidth="1" />
        </pattern>
        <filter id="sketch" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="1">
            <animate attributeName="seed" values="1;4;7;10" dur="0.9s" repeatCount="indefinite" calcMode="discrete" />
          </feTurbulence>
          <feDisplacementMap in="SourceGraphic" scale="2.6" />
        </filter>
      </defs>
      <rect width={W} height={H} fill="url(#grid)" />
      {children}
    </svg>
  )
}

export function Stage({ scene, agentId }: { scene: Scene; agentId?: string }) {
  const skin = skinFor(agentId)
  const [x, y] = scene.spot === 'center' ? CENTER : STATIONS[scene.spot].stand
  const prev = useRef<[number, number]>([x, y])
  const [walking, setWalking] = useState(false)
  const [facing, setFacing] = useState<1 | -1>(1)
  const [note, setNote] = useState<NoteTarget | null>(null)
  const toggle = (t: NoteTarget) => setNote((cur) => (cur === t ? null : t))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNote(null)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const [px, py] = prev.current
    if (px === x && py === y) return
    setFacing(x < px ? -1 : x > px ? 1 : facing)
    setWalking(true)
    prev.current = [x, y]
    const t = setTimeout(() => setWalking(false), 750)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y])

  // "now" is the current event's time, so replay looks right too
  const now = scene.current?.ts ?? 0
  const helpers = Object.values(scene.helpers)
    .filter((h) => now - h.last < 12_000)
    .slice(-3)
  const skillFresh = scene.skill && now - scene.skill.at < 5_000 && scene.step === 'act' && scene.category === 'skill'
  const lift = spriteHeight(skin) + 30
  const flipBubble = (y - lift) / H < 0.04

  return (
    <div className="stage" onClick={() => setNote(null)}>
      <Paper>
        {(Object.keys(STATIONS) as Exclude<Spot, 'center'>[]).map((id) => (
          <Station key={id} id={id} active={scene.spot === id || (id === 'mcp' && scene.spot === 'other')} open={note === id} onOpen={() => toggle(id)} />
        ))}

        {/* the little rug where the doodle thinks */}
        <ellipse cx={CENTER[0]} cy={CENTER[1] + 4} rx={74} ry={16} fill={scene.spot === 'center' ? '#fbe3d8' : '#f6eee2'} stroke="#e4d6c2" strokeWidth={2} strokeDasharray="6 6" />

        {helpers.map((h, i) => (
          <g key={h.id} className="helper-in" style={{ transform: `translate(${790 - i * 46}px, ${372 - i * 4}px)` }}>
            <PixelAgent skin={skin} px={3.6} crown={false} walking />
          </g>
        ))}

        <g
          className={`mascot-pos clickable ${note === 'agent' ? 'open' : ''}`}
          style={{ transform: `translate(${x}px, ${y}px)` }}
          role="button"
          tabIndex={0}
          aria-label={`${skin.name}: how I am working`}
          onClick={(ev) => { ev.stopPropagation(); toggle('agent') }}
          onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && (ev.preventDefault(), toggle('agent'))}
        >
          <rect x={-62} y={-spriteHeight(skin) - 10} width={124} height={spriteHeight(skin) + 16} fill="transparent" />
          <PixelAgent skin={skin} scene={scene} walking={walking} facing={facing} />
          {(scene.step === 'act' || scene.step === 'observe') && (
            <g transform={`scale(${facing},1) translate(6,34)`} filter="url(#sketch)">
              <Prop category={scene.category} thinking={false} />
            </g>
          )}
        </g>

        {skillFresh && (
          <g className="flying-card" style={{ ['--tx' as string]: `${x - 500}px`, ['--ty' as string]: `${y - 92}px` }}>
            <g transform="translate(500,92)">
              <rect x={-40} y={-24} width={80} height={48} rx={6} fill="#f6ecc8" stroke={INK} strokeWidth={2.4} />
              <text y={6} textAnchor="middle" fontFamily="Caveat, cursive" fontSize={18} fontWeight={700} fill={INK}>
                {scene.skill!.name.slice(0, 12)}
              </text>
            </g>
          </g>
        )}
      </Paper>

      <div
        className={`bubble ${flipBubble ? 'below' : ''} mood-${scene.mood}`}
        style={{ left: `${(x / W) * 100}%`, top: `${((flipBubble ? y + 20 : y - lift) / H) * 100}%` }}
        key={scene.bubble}
      >
        {scene.bubble}
      </div>

      {helpers.map((h, i) => (
        <div key={h.id} className="helper-note" style={{ left: `${((790 - i * 46) / W) * 100}%`, top: `${((300 - i * 58) / H) * 100}%` }}>
          <b>{skin.name} helper · {h.type ?? 'subagent'}</b>
          <i>{h.label}</i>
          <span>{h.doing}</span>
        </div>
      ))}
      {note && note !== 'agent' && (
        <StationNote id={note} scene={scene} at={STATIONS[note].prop} w={W} h={H} onClose={() => setNote(null)} />
      )}
      {note === 'agent' && <AgentNote scene={scene} skin={skin} at={[x, y - spriteHeight(skin) / 2]} w={W} h={H} onClose={() => setNote(null)} />}
    </div>
  )
}
