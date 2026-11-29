// "Scribble": an original doodle mascot drawn with plain SVG.
// Origin (0,0) is between the feet. Everything is drawn upward (negative y).

import type { ToolCategory } from '../../../shared/events'
import type { Scene } from '../scene'

const INK = '#2b2118'

function Mouth({ mood }: { mood: Scene['mood'] }) {
  switch (mood) {
    case 'happy':
      return <path d="M-10,-47 Q0,-34 10,-47 Z" fill="#c0392b" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
    case 'focus':
      return <path d="M-6,-45 Q0,-43 6,-45" fill="none" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
    case 'oops':
      return <path d="M-9,-43 q3,-4 6,0 q3,4 6,0 q3,-4 6,0" fill="none" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
    case 'wait':
      return <ellipse cx={0} cy={-44} rx={3.5} ry={4.5} fill="none" stroke={INK} strokeWidth={2.5} />
    default:
      return <path d="M-7,-46 Q0,-40 7,-46" fill="none" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
  }
}

/** Small prop held in the right hand, depending on what the doodle is doing. */
function Prop({ category, thinking }: { category?: ToolCategory; thinking: boolean }) {
  if (thinking || !category) return null
  const s = { stroke: INK, strokeWidth: 2.5, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const }
  switch (category) {
    case 'read':
      return (
        <g transform="translate(60,-72) rotate(-12)">
          <path d="M-16,-10 L0,-6 L16,-10 L16,12 L0,16 L-16,12 Z" fill="#dcebf8" {...s} />
          <path d="M0,-6 L0,16" {...s} />
          <path d="M-12,-2 L-4,0 M-12,4 L-4,6 M4,0 L12,-2 M4,6 L12,4" {...s} strokeWidth={1.5} />
        </g>
      )
    case 'write':
      return (
        <g transform="translate(58,-74) rotate(35)">
          <rect x={-4} y={-22} width={8} height={34} fill="#f6c453" {...s} />
          <path d="M-4,12 L0,22 L4,12 Z" fill="#fbe3d8" {...s} />
          <rect x={-4} y={-28} width={8} height={6} fill="#f19aa6" {...s} />
        </g>
      )
    case 'terminal':
      return (
        <g transform="translate(58,-62)">
          <rect x={-18} y={-12} width={36} height={22} rx={3} fill="#2b2118" {...s} />
          <text x={-12} y={4} fontFamily="JetBrains Mono, monospace" fontSize={11} fill="#7ee2a8">{'>_'}</text>
        </g>
      )
    case 'web':
      return (
        <g transform="translate(60,-76) rotate(-20)">
          <circle cx={0} cy={0} r={11} fill="#e9e2f8" {...s} />
          <path d="M8,8 L20,20" {...s} strokeWidth={4} />
        </g>
      )
    case 'skill':
      return (
        <g transform="translate(60,-78) rotate(10)">
          <rect x={-12} y={-16} width={24} height={32} rx={3} fill="#f6ecc8" {...s} />
          <path d="M0,-7 L3,-1 L9,0 L4,4 L6,10 L0,6 L-6,10 L-4,4 L-9,0 L-3,-1 Z" fill="#e0b83a" stroke={INK} strokeWidth={1.5} />
        </g>
      )
    case 'agent':
      return (
        <g transform="translate(58,-80)">
          <path d="M-10,0 L10,-10 L10,10 Z" fill="#f8dde6" {...s} />
          <path d="M14,-6 q6,6 0,12 M18,-10 q10,10 0,20" fill="none" {...s} strokeWidth={2} />
        </g>
      )
    case 'plan':
      return (
        <g transform="translate(60,-74) rotate(8)">
          <rect x={-13} y={-17} width={26} height={34} rx={3} fill="#d5efef" {...s} />
          <path d="M-7,-6 l3,3 l5,-6 M-7,4 l3,3 l5,-6" fill="none" {...s} strokeWidth={2} />
        </g>
      )
    case 'ask':
      return (
        <text x={50} y={-70} fontFamily="Caveat, cursive" fontSize={42} fontWeight={700} fill="#e08e2b" stroke={INK} strokeWidth={1}>
          ?
        </text>
      )
    default:
      return (
        <g transform="translate(58,-74) rotate(30)">
          <path d="M-3,-18 L3,-18 L3,10 L-3,10 Z" fill="#e3e8ee" {...s} />
          <path d="M-9,-26 Q0,-14 9,-26 Q8,-16 0,-16 Q-8,-16 -9,-26" fill="#e3e8ee" {...s} />
        </g>
      )
  }
}

export function Mascot({ scene, walking, facing }: { scene: Scene; walking: boolean; facing: 1 | -1 }) {
  const thinking = scene.step === 'think'
  const holding = scene.step === 'act' || scene.step === 'observe'
  return (
    <g className={`mascot ${walking ? 'walking' : ''} ${thinking ? 'thinking' : ''} mood-${scene.mood}`}>
      <ellipse cx={0} cy={2} rx={32} ry={6} fill="#2b2118" opacity={0.12} />
      <g transform={`scale(${facing},1)`}>
        <g className="bob">
          {/* legs */}
          <path className="leg l" d="M-12,-18 L-15,0 L-22,0" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          <path className="leg r" d="M12,-18 L15,0 L22,0" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          {/* left arm */}
          <path className="arm l" d="M-33,-52 C-46,-46 -50,-36 -46,-27" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" />
          {/* body */}
          <path
            d="M-35,-42 C-37,-82 -20,-100 0,-100 C22,-100 37,-82 35,-44 C34,-22 20,-14 0,-14 C-20,-14 -34,-22 -35,-42 Z"
            fill="#fff3e6"
            stroke={INK}
            strokeWidth={3}
            strokeLinejoin="round"
          />
          {/* scarf */}
          <path d="M-31,-34 Q0,-24 31,-36 L30,-28 Q0,-17 -30,-26 Z" fill="#d9653b" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M18,-27 L24,-12 L30,-14 L26,-29" fill="#d9653b" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
          {/* cheeks */}
          <ellipse cx={-21} cy={-52} rx={5} ry={3} fill="#f19aa6" opacity={0.7} />
          <ellipse cx={21} cy={-52} rx={5} ry={3} fill="#f19aa6" opacity={0.7} />
          {/* eyes look toward the prop when holding something */}
          <g className="eyes" transform={holding ? 'translate(3,-2)' : undefined}>
            <ellipse cx={-11} cy={-64} rx={4} ry={6} fill={INK} />
            <ellipse cx={11} cy={-64} rx={4} ry={6} fill={INK} />
            <circle cx={-9.5} cy={-66} r={1.4} fill="#fff" />
            <circle cx={12.5} cy={-66} r={1.4} fill="#fff" />
          </g>
          <Mouth mood={scene.mood} />
          {/* antenna with a spark that glows while thinking */}
          <path d="M0,-100 C3,-110 -6,-116 2,-126" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" />
          <circle className="spark" cx={2} cy={-130} r={6} fill="#f6c453" stroke={INK} strokeWidth={2.5} />
          {/* right arm: raised when holding a prop */}
          <path
            className="arm r"
            d={holding ? 'M33,-54 C46,-56 52,-62 55,-70' : 'M33,-52 C46,-46 50,-36 46,-27'}
            fill="none"
            stroke={INK}
            strokeWidth={3}
            strokeLinecap="round"
          />
          {holding && <Prop category={scene.category} thinking={thinking} />}
        </g>
      </g>
      {thinking && (
        <g className="thought" transform="translate(40,-150)">
          <circle cx={-26} cy={30} r={4} fill="#fff" stroke={INK} strokeWidth={2} />
          <circle cx={-16} cy={18} r={6} fill="#fff" stroke={INK} strokeWidth={2} />
          <path
            d="M-6,-6 C-14,-20 4,-30 14,-22 C20,-34 44,-32 46,-18 C60,-18 62,2 48,6 C46,18 24,20 18,12 C8,20 -10,14 -6,4 C-16,2 -14,-8 -6,-6 Z"
            fill="#fff"
            stroke={INK}
            strokeWidth={2.5}
          />
          <circle className="d1" cx={8} cy={-4} r={3.5} fill={INK} />
          <circle className="d2" cx={22} cy={-4} r={3.5} fill={INK} />
          <circle className="d3" cx={36} cy={-4} r={3.5} fill={INK} />
        </g>
      )}
    </g>
  )
}

/** A tiny helper doodle for subagents. */
export function MiniHelper({ color }: { color: string }) {
  return (
    <g className="mini">
      <ellipse cx={0} cy={1} rx={14} ry={3} fill="#2b2118" opacity={0.12} />
      <path d="M-5,-8 L-6,0 M5,-8 L6,0" stroke={INK} strokeWidth={2} strokeLinecap="round" />
      <path d="M-16,-20 C-17,-38 -9,-46 0,-46 C10,-46 17,-38 16,-21 C15,-11 9,-7 0,-7 C-9,-7 -15,-11 -16,-20 Z" fill="#fff" stroke={INK} strokeWidth={2.2} />
      <path d="M-14,-16 Q0,-11 14,-17 L14,-13 Q0,-7 -14,-12 Z" fill={color} stroke={INK} strokeWidth={1.6} />
      <ellipse cx={-5} cy={-29} rx={2} ry={3} fill={INK} />
      <ellipse cx={5} cy={-29} rx={2} ry={3} fill={INK} />
      <path d="M-3,-22 Q0,-19 3,-22" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
      <path d="M0,-46 C2,-51 -3,-54 1,-58" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
      <circle cx={1} cy={-60} r={3} fill={color} stroke={INK} strokeWidth={1.6} />
    </g>
  )
}
