// Small hand-drawn props the agent holds while using each kind of tool.

import type { ToolCategory } from '../../../shared/events'

const INK = '#2b2118'

/** Small prop held in the right hand, depending on what the doodle is doing. */
export function Prop({ category, thinking }: { category?: ToolCategory; thinking: boolean }) {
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
        <text x={50} y={-70} fontFamily="Inter, sans-serif" fontSize={42} fontWeight={700} fill="#e08e2b" stroke={INK} strokeWidth={1}>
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
