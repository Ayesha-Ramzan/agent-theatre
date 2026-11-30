// Isometric office: flat 3D stations along two walls, soft shadows, and the
// agent's pixel character walking between them.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ToolCategory } from '../../../shared/events'
import { skinFor } from '../agents'
import type { Scene, Spot } from '../scene'
import { CATEGORY } from '../theme'
import { AgentNote, StationNote, type NoteTarget } from './Notes'
import { PixelAgent, spriteHeight } from './PixelAgent'
import { Prop } from './Props'

const W = 1200
const H = 640
const TW = 128 // tile width on screen
const TH = 64 // tile height on screen
const N = 8 // floor is N x N tiles
const O = { x: 600, y: 122 } // screen position of the back corner
const WALL = 120

type Pt = [number, number]
type StationId = Exclude<Spot, 'center' | 'other'>

/** floor coordinates (gx, gy) and height z → screen point */
const S = (gx: number, gy: number, z = 0): Pt => [O.x + ((gx - gy) * TW) / 2, O.y + ((gx + gy) * TH) / 2 - z]
const pts = (...p: Pt[]) => p.map((q) => q.join(',')).join(' ')

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16)
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt))))
  const r = f(n >> 16), g = f((n >> 8) & 255), b = f(n & 255)
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`
}

/** a box on the floor: top + the two faces that point at the viewer */
function Box({ x, y, w, d, h, z = 0, color, stroke = 'rgb(15 23 42 / 0.10)' }: { x: number; y: number; w: number; d: number; h: number; z?: number; color: string; stroke?: string }) {
  const b = [S(x, y, z), S(x + w, y, z), S(x + w, y + d, z), S(x, y + d, z)]
  const t = [S(x, y, z + h), S(x + w, y, z + h), S(x + w, y + d, z + h), S(x, y + d, z + h)]
  return (
    <g stroke={stroke} strokeWidth={1} strokeLinejoin="round">
      <polygon points={pts(b[3], b[2], t[2], t[3])} fill={shade(color, -0.06)} />
      <polygon points={pts(b[2], b[1], t[1], t[2])} fill={shade(color, -0.18)} />
      <polygon points={pts(...t)} fill={shade(color, 0.22)} />
    </g>
  )
}

/** a flat rectangle on the plane x = const (faces +x) */
const QuadX = ({ x, y0, y1, z0, z1, fill, stroke }: { x: number; y0: number; y1: number; z0: number; z1: number; fill: string; stroke?: string }) => (
  <polygon points={pts(S(x, y0, z0), S(x, y1, z0), S(x, y1, z1), S(x, y0, z1))} fill={fill} stroke={stroke} strokeWidth={stroke ? 1 : 0} />
)
/** a flat rectangle on the plane y = const (faces +y) */
const QuadY = ({ y, x0, x1, z0, z1, fill, stroke }: { y: number; x0: number; x1: number; z0: number; z1: number; fill: string; stroke?: string }) => (
  <polygon points={pts(S(x0, y, z0), S(x1, y, z0), S(x1, y, z1), S(x0, y, z1))} fill={fill} stroke={stroke} strokeWidth={stroke ? 1 : 0} />
)

const Shadow = ({ x, y, w, d }: { x: number; y: number; w: number; d: number }) => (
  <polygon points={pts(S(x - 0.05, y + 0.1), S(x + w + 0.15, y + 0.1), S(x + w + 0.15, y + d + 0.2), S(x - 0.05, y + d + 0.2))} fill="#0f172a" opacity={0.07} filter="url(#soft)" />
)

interface StationDef {
  /** footprint, used for shadow and depth */
  x: number
  y: number
  w: number
  d: number
  /** where the agent stands to use it */
  stand: Pt
  /** label anchor (floor coords + height) */
  label: [number, number, number]
  art: (c: { color: string; soft: string; active: boolean }) => ReactNode
}

const NEUTRAL = '#d8dde6'
const WOOD = '#d9b48f'

const STATIONS: Record<StationId, StationDef> = {
  skill: {
    x: 0.35, y: 0.35, w: 1.05, d: 1.05, stand: [1.95, 1.95], label: [1.15, 1.15, 62],
    art: ({ color, active }) => (
      <>
        {[0.55, 0.8, 1.05].map((gx, i) => (
          <g key={i} className={active ? 'iso-bob' : ''} style={{ animationDelay: `${i * 0.15}s` }}>
            <Box x={gx} y={0.6} w={0.12} d={0.55} h={34 + i * 6} z={34} color="#ffffff" />
            <QuadY y={1.15} x0={gx} x1={gx + 0.12} z0={50 + i * 6} z1={60 + i * 6} fill={color} />
          </g>
        ))}
        <Box x={0.35} y={0.35} w={1.05} d={1.05} h={38} color={shade(color, 0.35)} />
        <QuadY y={1.4} x0={0.45} x1={1.3} z0={14} z1={22} fill={shade(color, -0.1)} />
      </>
    ),
  },
  read: {
    x: 0.3, y: 1.7, w: 0.6, d: 1.45, stand: [1.65, 2.45], label: [0.6, 2.4, 132],
    art: ({ color }) => (
      <>
        <Box x={0.3} y={1.7} w={0.6} d={1.45} h={118} color="#f4f1ec" />
        {[0, 1, 2].map((row) => (
          <g key={row}>
            <QuadX x={0.9} y0={1.78} y1={3.07} z0={10 + row * 36} z1={40 + row * 36} fill="#e7e1d8" />
            {Array.from({ length: 9 }, (_, i) => {
              const y0 = 1.82 + i * 0.138
              const tall = [26, 22, 28, 24, 27, 20, 25, 28, 23][(i + row * 3) % 9]
              const tones = [color, shade(color, 0.45), '#94a3b8', shade(color, -0.2), '#e2b04a']
              return <QuadX key={i} x={0.905} y0={y0} y1={y0 + 0.11} z0={12 + row * 36} z1={12 + row * 36 + tall} fill={tones[(i + row) % tones.length]} />
            })}
          </g>
        ))}
      </>
    ),
  },
  plan: {
    x: 0.3, y: 3.55, w: 0.25, d: 1.25, stand: [1.55, 4.15], label: [0.45, 4.15, 120],
    art: ({ color }) => (
      <>
        <Box x={0.38} y={3.65} w={0.06} d={0.06} h={48} color={NEUTRAL} />
        <Box x={0.38} y={4.65} w={0.06} d={0.06} h={48} color={NEUTRAL} />
        <Box x={0.3} y={3.55} w={0.12} d={1.25} h={62} z={44} color="#ffffff" />
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <QuadX x={0.425} y0={3.72} y1={3.86} z0={88 - i * 17} z1={96 - i * 17} fill={i < 2 ? color : '#e5e7eb'} />
            <QuadX x={0.425} y0={3.95} y1={4.6 - i * 0.12} z0={90 - i * 17} z1={94 - i * 17} fill="#cbd5e1" />
          </g>
        ))}
      </>
    ),
  },
  write: {
    x: 0.3, y: 5.05, w: 0.95, d: 1.55, stand: [1.95, 5.85], label: [0.8, 5.8, 74],
    art: ({ color }) => (
      <>
        {[[0.35, 5.1], [1.12, 5.1], [0.35, 6.48], [1.12, 6.48]].map(([x, y], i) => (
          <Box key={i} x={x} y={y} w={0.08} d={0.08} h={36} color={shade(WOOD, -0.2)} />
        ))}
        <Box x={0.3} y={5.05} w={0.95} d={1.55} h={8} z={36} color={WOOD} />
        <polygon points={pts(S(0.5, 5.3, 44.5), S(1.0, 5.25, 44.5), S(1.05, 5.95, 44.5), S(0.55, 6.0, 44.5))} fill="#fff" stroke="#e2e8f0" />
        {[0, 1, 2].map((i) => (
          <polyline key={i} points={pts(S(0.62 + i * 0.1, 5.4, 45), S(0.66 + i * 0.1, 5.85, 45))} stroke="#cbd5e1" strokeWidth={1.5} />
        ))}
        <Box x={0.75} y={6.15} w={0.38} d={0.06} h={5} z={44} color={color} />
      </>
    ),
  },
  ask: {
    x: 1.8, y: 0.3, w: 0.5, d: 0.25, stand: [2.1, 1.45], label: [2.25, 0.45, 132],
    art: ({ color }) => (
      <>
        <Box x={2.0} y={0.35} w={0.08} d={0.08} h={78} color={NEUTRAL} />
        <polygon points={pts(S(2.04, 0.48, 118), S(2.4, 0.48, 96), S(2.04, 0.48, 74), S(1.68, 0.48, 96))} fill={color} stroke={shade(color, -0.25)} />
        <text {...textAt(S(2.04, 0.48, 96))} className="iso-glyph">?</text>
      </>
    ),
  },
  web: {
    x: 2.85, y: 0.05, w: 1.5, d: 0.55, stand: [3.6, 1.5], label: [3.6, 0.1, 116],
    art: ({ color }) => (
      <>
        <QuadY y={0.03} x0={2.85} x1={4.35} z0={34} z1={104} fill="#ffffff" stroke="#cbd5e1" />
        <QuadY y={0.04} x0={2.95} x1={4.25} z0={40} z1={98} fill="#dbeafe" />
        <QuadY y={0.05} x0={3.58} x1={3.62} z0={40} z1={98} fill="#ffffff" />
        <QuadY y={0.05} x0={2.95} x1={4.25} z0={67} z1={70} fill="#ffffff" />
        <Box x={3.35} y={0.25} w={0.45} d={0.35} h={26} color={NEUTRAL} />
        <circle cx={S(3.58, 0.42, 48)[0]} cy={S(3.58, 0.42, 48)[1]} r={19} fill={color} stroke={shade(color, -0.25)} />
        <ellipse cx={S(3.58, 0.42, 48)[0]} cy={S(3.58, 0.42, 48)[1]} rx={8} ry={19} fill="none" stroke="#fff" strokeOpacity={0.7} />
        <line x1={S(3.58, 0.42, 48)[0] - 19} y1={S(3.58, 0.42, 48)[1]} x2={S(3.58, 0.42, 48)[0] + 19} y2={S(3.58, 0.42, 48)[1]} stroke="#fff" strokeOpacity={0.7} />
      </>
    ),
  },
  terminal: {
    x: 4.65, y: 0.3, w: 1.4, d: 0.8, stand: [5.35, 1.85], label: [5.35, 0.6, 124],
    art: ({ active }) => (
      <>
        {[[4.7, 0.35], [5.92, 0.35], [4.7, 0.98], [5.92, 0.98]].map(([x, y], i) => (
          <Box key={i} x={x} y={y} w={0.08} d={0.08} h={36} color="#94a3b8" />
        ))}
        <Box x={4.65} y={0.3} w={1.4} d={0.8} h={8} z={36} color="#e2e8f0" />
        <Box x={5.3} y={0.5} w={0.12} d={0.12} h={16} z={44} color="#64748b" />
        <Box x={4.85} y={0.45} w={1.0} d={0.1} h={52} z={58} color="#334155" />
        <QuadY y={0.56} x0={4.9} x1={5.8} z0={63} z1={105} fill={active ? '#0b1220' : '#1e293b'} />
        {[0, 1, 2].map((i) => (
          <QuadY key={i} y={0.565} x0={4.98} x1={5.25 + (i === 1 ? 0.3 : 0.15)} z0={94 - i * 10} z1={98 - i * 10} fill={i === 0 ? '#4ade80' : '#94a3b8'} />
        ))}
        {active && <QuadY y={0.565} x0={4.98} x1={5.06} z0={64} z1={70} fill="#4ade80" />}
        <Box x={4.95} y={0.78} w={0.75} d={0.22} h={3} z={44} color="#cbd5e1" />
      </>
    ),
  },
  agent: {
    x: 6.1, y: 0.02, w: 0.85, d: 0.1, stand: [6.5, 1.4], label: [6.5, 0.05, 132],
    art: ({ color }) => (
      <>
        <QuadY y={0.03} x0={6.1} x1={6.95} z0={0} z1={112} fill={shade(color, -0.15)} />
        <QuadY y={0.05} x0={6.18} x1={6.87} z0={0} z1={104} fill={shade(color, 0.45)} />
        <QuadY y={0.06} x0={6.26} x1={6.79} z0={60} z1={96} fill={shade(color, 0.3)} />
        <QuadY y={0.06} x0={6.26} x1={6.79} z0={10} z1={52} fill={shade(color, 0.3)} />
        <circle cx={S(6.76, 0.06, 54)[0]} cy={S(6.76, 0.06, 54)[1]} r={3.5} fill="#e2b04a" />
      </>
    ),
  },
  mcp: {
    x: 5.5, y: 5.35, w: 0.75, d: 0.75, stand: [4.75, 6.4], label: [5.88, 5.72, 116],
    art: ({ color, active }) => (
      <>
        <Box x={5.5} y={5.35} w={0.75} d={0.75} h={98} color="#475569" />
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <QuadY y={6.105} x0={5.56} x1={6.19} z0={12 + i * 22} z1={28 + i * 22} fill="#334155" />
            <circle cx={S(5.66, 6.105, 20 + i * 22)[0]} cy={S(5.66, 6.105, 20 + i * 22)[1]} r={2.4} fill={active && i % 2 === 0 ? '#4ade80' : color} className={active ? 'iso-blink' : ''} style={{ animationDelay: `${i * 0.2}s` }} />
          </g>
        ))}
      </>
    ),
  },
}

function textAt([x, y]: Pt) {
  return { x, y: y + 7, textAnchor: 'middle' as const }
}

// spread the stations evenly along the walls (floor tiles moved per station)
const SPREAD: Record<StationId, Pt> = {
  skill: [0, 0],
  read: [0, 0.25],
  plan: [0, 0.6],
  write: [0, 0.95],
  ask: [0.2, 0],
  web: [0.35, 0],
  terminal: [0.6, 0],
  agent: [0.9, 0],
  mcp: [1.55, -1.95],
}

/** a station moved to its spot in the room, plus the screen offset for its art */
function placed(id: StationId) {
  const r = STATIONS[id]
  const [dx, dy] = SPREAD[id]
  return {
    ...r,
    x: r.x + dx,
    y: r.y + dy,
    stand: [r.stand[0] + dx, r.stand[1] + dy] as Pt,
    label: [r.label[0] + dx, r.label[1] + dy, r.label[2]] as [number, number, number],
    off: [((dx - dy) * TW) / 2, ((dx + dy) * TH) / 2] as Pt,
  }
}

/** decorative potted plant (not clickable) */
function Plant({ x, y }: { x: number; y: number }) {
  const [cx, cy] = S(x + 0.2, y + 0.2, 52)
  return (
    <g pointerEvents="none">
      <Shadow x={x} y={y} w={0.4} d={0.4} />
      <Box x={x} y={y} w={0.4} d={0.4} h={30} color="#e7d6c5" />
      <circle cx={cx - 10} cy={cy + 6} r={14} fill="#4f9d69" />
      <circle cx={cx + 10} cy={cy + 4} r={13} fill="#3f8a5a" />
      <circle cx={cx} cy={cy - 8} r={15} fill="#5fb07a" />
    </g>
  )
}

const ORDER = Object.keys(STATIONS) as StationId[]
const depth = (d: { x: number; y: number; w: number; d: number }) => d.x + d.w + d.y + d.d
const CENTER: Pt = [4.0, 4.0]
const HELPER_SPOTS: Pt[] = [[6.9, 2.3], [6.4, 2.8], [5.9, 3.3]]

function Tile({ gx, gy, fill, className }: { gx: number; gy: number; fill: string; className?: string }) {
  return <polygon className={className} points={pts(S(gx, gy), S(gx + 1, gy), S(gx + 1, gy + 1), S(gx, gy + 1))} fill={fill} />
}

/** soft highlight under a floor point */
function Glow({ at, color }: { at: Pt; color: string }) {
  const [gx, gy] = at
  return <polygon className="iso-glow" points={pts(S(gx - 0.8, gy - 0.8), S(gx + 0.8, gy - 0.8), S(gx + 0.8, gy + 0.8), S(gx - 0.8, gy + 0.8))} fill={color} />
}

function Room({ children }: { children: ReactNode }) {
  const tiles = []
  for (let gx = 0; gx < N; gx++) for (let gy = 0; gy < N; gy++) tiles.push(<Tile key={`${gx}-${gy}`} gx={gx} gy={gy} fill={(gx + gy) % 2 ? '#f3f5f8' : '#fafbfc'} />)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="stage-svg" role="img" aria-label="Agent Theatre office">
      <defs>
        <filter id="soft" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <linearGradient id="wall-l" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#eef1f6" />
          <stop offset="1" stopColor="#e5e9f0" />
        </linearGradient>
        <linearGradient id="wall-r" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f5f7fa" />
          <stop offset="1" stopColor="#edf0f5" />
        </linearGradient>
      </defs>
      <polygon points={pts(S(0, 0), S(0, N), S(0, N, WALL), S(0, 0, WALL))} fill="url(#wall-l)" />
      <polygon points={pts(S(0, 0), S(N, 0), S(N, 0, WALL), S(0, 0, WALL))} fill="url(#wall-r)" />
      <polyline points={pts(S(0, N, WALL), S(0, 0, WALL), S(N, 0, WALL))} fill="none" stroke="#dfe3ea" strokeWidth={2} />
      <g stroke="#e8ebf0" strokeWidth={1}>{tiles}</g>
      <polyline points={pts(S(0, N), S(0, 0), S(N, 0))} fill="none" stroke="#d5dae3" strokeWidth={2} />
      {children}
    </svg>
  )
}

function Label({ id, active, open }: { id: StationId; active: boolean; open: boolean }) {
  const d = placed(id)
  const [x, y] = S(d.label[0], d.label[1], d.label[2])
  const c = CATEGORY[id]
  const text = id === 'mcp' ? 'MCP servers' : c.station
  const w = text.length * 6.6 + 30
  return (
    <g className={`iso-label ${active ? 'is-active' : ''} ${open ? 'is-open' : ''}`} transform={`translate(${x},${y})`} style={{ ['--c' as string]: c.color }} pointerEvents="none">
      <rect x={-w / 2} y={-12} width={w} height={24} rx={12} />
      <circle cx={-w / 2 + 12} cy={0} r={3.5} />
      <text x={6} y={4} textAnchor="middle">{text}</text>
    </g>
  )
}

export function Stage({ scene, agentId }: { scene: Scene; agentId?: string }) {
  const skin = skinFor(agentId)
  const spot: Spot = scene.spot === 'other' ? 'mcp' : scene.spot
  const standAt = spot === 'center' ? CENTER : placed(spot).stand
  const [x, y] = S(...standAt)
  const prev = useRef<Pt>([x, y])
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

  const now = scene.current?.ts ?? 0
  const helpers = Object.values(scene.helpers).filter((h) => now - h.last < 12_000).slice(-3)
  const skillFresh = scene.skill && now - scene.skill.at < 5_000 && scene.step === 'act' && scene.category === 'skill'
  const px = 6
  const lift = spriteHeight(skin, px) + 26
  const working = scene.step === 'act' || scene.step === 'observe'
  const activeId = (id: StationId) => spot === id && working
  const agentDepth = standAt[0] + standAt[1]
  const behind = ORDER.filter((id) => depth(placed(id)) <= agentDepth)
  const front = ORDER.filter((id) => depth(placed(id)) > agentDepth)

  const station = (id: StationId) => {
    const d = STATIONS[id]
    const off = placed(id).off
    const c = CATEGORY[id]
    const active = activeId(id)
    return (
      <g
        key={id}
        className={`iso-station clickable ${active ? 'is-active' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`${id === 'mcp' ? 'MCP servers' : c.station}: what happens here`}
        onClick={(ev) => { ev.stopPropagation(); toggle(id) }}
        onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && (ev.preventDefault(), toggle(id))}
      >
        <g transform={`translate(${off[0]},${off[1]})`}>
          <Shadow x={d.x} y={d.y} w={d.w} d={d.d} />
          <g className="iso-art">{d.art({ color: c.color, soft: c.soft, active })}</g>
        </g>
      </g>
    )
  }

  const pos = (p: Pt) => ({ left: `${(p[0] / W) * 100}%`, top: `${(p[1] / H) * 100}%` })

  return (
    <div className="stage" onClick={() => setNote(null)}>
      <Room>
        <polygon className="iso-rug" points={pts(S(3.25, 3.25), S(4.75, 3.25), S(4.75, 4.75), S(3.25, 4.75))} fill={spot === 'center' ? '#fbe3d8' : '#f1ece6'} />
        {working && spot !== 'center' && <Glow at={standAt} color={CATEGORY[spot].soft} />}

        {behind.map(station)}

        {helpers.map((h, i) => {
          const [hx, hy] = S(...HELPER_SPOTS[i])
          return (
            <g key={h.id} className="helper-in" style={{ transform: `translate(${hx}px, ${hy}px)` }}>
              <PixelAgent skin={skin} px={3.4} crown={false} walking />
            </g>
          )
        })}

        <g
          className={`mascot-pos clickable ${note === 'agent' ? 'open' : ''}`}
          style={{ transform: `translate(${x}px, ${y}px)` }}
          role="button"
          tabIndex={0}
          aria-label={`${skin.name}: how I am working`}
          onClick={(ev) => { ev.stopPropagation(); toggle('agent') }}
          onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && (ev.preventDefault(), toggle('agent'))}
        >
          <rect x={-54} y={-spriteHeight(skin, px) - 8} width={108} height={spriteHeight(skin, px) + 14} fill="transparent" />
          <PixelAgent skin={skin} scene={scene} walking={walking} facing={facing} px={px} />
          {working && (
            <g transform={`scale(${facing},1) translate(0,38) scale(0.85)`}>
              <Prop category={scene.category} thinking={false} />
            </g>
          )}
        </g>

        {front.map(station)}

        <Plant x={2.4} y={7.25} />
        <Plant x={7.25} y={6.6} />

        {ORDER.map((id) => <Label key={id} id={id} active={activeId(id)} open={note === id} />)}

        {skillFresh && (() => {
          const [sx, sy] = S(0.9, 0.9, 80)
          return (
            <g className="flying-card" style={{ ['--tx' as string]: `${x - sx}px`, ['--ty' as string]: `${y - sy}px` }}>
              <g transform={`translate(${sx},${sy})`}>
                <rect x={-46} y={-20} width={92} height={40} rx={8} fill="#fff" stroke={CATEGORY.skill.color} strokeWidth={2} />
                <text y={5} textAnchor="middle" className="iso-card-text">{scene.skill!.name.slice(0, 14)}</text>
              </g>
            </g>
          )
        })()}
      </Room>

      <div className={`bubble mood-${scene.mood}`} style={pos([x, y - lift])} key={scene.bubble}>
        {scene.bubble}
      </div>

      {helpers.map((h, i) => {
        const [hx, hy] = S(...HELPER_SPOTS[i])
        return (
          <div key={h.id} className="helper-note" style={pos([hx + 40, hy - 44 - i * 6])}>
            <b>{skin.name} helper · {h.type ?? 'subagent'}</b>
            <i>{h.label}</i>
            <span>{h.doing}</span>
          </div>
        )
      })}
      {note && note !== 'agent' && (
        <StationNote id={note} scene={scene} at={S(...placed(note as StationId).label)} w={W} h={H} onClose={() => setNote(null)} />
      )}
      {note === 'agent' && <AgentNote scene={scene} skin={skin} at={[x, y - lift / 2]} w={W} h={H} onClose={() => setNote(null)} />}
    </div>
  )
}
