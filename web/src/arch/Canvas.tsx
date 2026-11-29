// React Flow canvas: glass node cards in seven stage columns, with glowing
// data packets travelling along the active edges.

import { Background, BackgroundVariant, BaseEdge, Controls, getSmoothStepPath, Handle, Position, ReactFlow, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { motion } from 'framer-motion'
import {
  Box, Brain, Code2, Cpu, Database, Eye, FileText, Files, History, MessageSquare, Minimize2, Plug, ScrollText, Shield, Sparkles,
  SquareTerminal, Terminal, Users, Wand2, Webhook, Workflow, type LucideIcon,
} from 'lucide-react'
import { useMemo } from 'react'
import { EDGES, GROUPS, NODES, type Group, type NodeDef, type NodeId, type Step } from './model'

const ICONS: Record<string, LucideIcon> = {
  terminal: Terminal, code: Code2, workflow: Workflow, scroll: ScrollText, filetext: FileText, database: Database, sparkles: Sparkles,
  cpu: Cpu, brain: Brain, webhook: Webhook, shield: Shield, box: Box, files: Files, bash: SquareTerminal, plug: Plug, users: Users,
  wand: Wand2, eye: Eye, minimize: Minimize2, history: History, message: MessageSquare,
}

const COL = 270
const ROW = 118
const W = 210
const ORDER = Object.keys(GROUPS) as Group[]

type CardData = { def: NodeDef; active: boolean; visited: boolean; selected: boolean; waiting: boolean }

const SIDES = [
  ['l', Position.Left], ['r', Position.Right], ['t', Position.Top], ['b', Position.Bottom],
] as const

function Card({ data }: NodeProps<Node<CardData>>) {
  const { def, active, visited, selected, waiting } = data
  const color = GROUPS[def.group].color
  const Icon = ICONS[def.icon]
  return (
    <motion.div
      animate={{ scale: active ? 1.06 : 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      className={`arch-card ${active ? 'is-active' : ''} ${visited ? 'is-visited' : ''} ${selected ? 'is-selected' : ''} ${waiting ? 'is-waiting' : ''}`}
      style={{ width: W, ['--g' as string]: color }}
      data-node={def.id}
    >
      {SIDES.map(([k, pos]) => (
        <span key={k} className="contents">
          <Handle id={`s-${k}`} type="source" position={pos} isConnectable={false} />
          <Handle id={`t-${k}`} type="target" position={pos} isConnectable={false} />
        </span>
      ))}
      <div className="arch-card-icon">
        <Icon size={17} />
      </div>
      <div className="min-w-0">
        <div className="arch-card-title">{def.label}</div>
        <div className="arch-card-sub">{def.sub}</div>
      </div>
    </motion.div>
  )
}

function StageLabel({ data }: NodeProps<Node<{ group: Group }>>) {
  const g = GROUPS[data.group]
  return (
    <div className="arch-stage" style={{ width: W, color: g.color }}>
      <span>Stage {g.stage}</span>
      {g.title}
    </div>
  )
}

function PacketEdge(p: EdgeProps<Edge<{ active: boolean; color: string; speed: number; loop: boolean }>>) {
  const [path] = getSmoothStepPath({ ...p, borderRadius: 14, offset: p.data?.loop ? 38 : 18 })
  const { active, color, speed, loop } = p.data!
  return (
    <>
      <BaseEdge id={p.id} path={path} style={{ stroke: active ? color : '#26304a', strokeWidth: active ? 2.4 : 1.2, strokeDasharray: loop && !active ? '5 5' : undefined, filter: active ? `drop-shadow(0 0 5px ${color})` : undefined, opacity: active ? 1 : 0.85 }} />
      {active &&
        [0, 1, 2].map((i) => (
          <circle key={i} r={4 - i} fill={color} className="arch-packet">
            <animateMotion dur={`${1.1 / speed}s`} begin={`${(i * 0.12) / speed}s`} repeatCount="indefinite" path={path} />
          </circle>
        ))}
    </>
  )
}

const nodeTypes = { card: Card, stage: StageLabel }
const edgeTypes = { packet: PacketEdge }

export default function Canvas({
  step, visited, selected, waiting, speed, onSelect,
}: {
  step?: Step
  visited: Set<NodeId>
  selected: NodeId | null
  waiting: boolean
  speed: number
  onSelect: (id: NodeId | null) => void
}) {
  const nodes = useMemo<Node[]>(
    () => [
      ...ORDER.map((group, i) => ({ id: `stage-${group}`, type: 'stage', position: { x: i * COL, y: -70 }, data: { group }, selectable: false, draggable: false })),
      ...NODES.map((def) => ({
        id: def.id,
        type: 'card',
        position: { x: ORDER.indexOf(def.group) * COL, y: def.row * ROW },
        data: {
          def,
          active: step?.nodes.includes(def.id) ?? false,
          visited: visited.has(def.id),
          selected: selected === def.id,
          waiting: waiting && def.id === 'permission',
        },
        draggable: false,
      })),
    ],
    [step, visited, selected, waiting],
  )
  const edges = useMemo<Edge[]>(() => {
    const on = new Set(step?.edges)
    return EDGES.map((x) => ({
      id: x.id,
      source: x.from,
      target: x.to,
      sourceHandle: `s-${x.s}`,
      targetHandle: `t-${x.t}`,
      type: 'packet',
      zIndex: on.has(x.id) ? 1 : 0,
      data: { active: on.has(x.id), color: GROUPS[NODES.find((n) => n.id === x.to)!.group].color, speed, loop: Boolean(x.loop) },
    }))
  }, [step, speed])

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      colorMode="dark"
      fitView
      fitViewOptions={{ padding: 0.06 }}
      minZoom={0.2}
      maxZoom={1.8}
      nodesConnectable={false}
      onNodeClick={(_, node) => node.type === 'card' && onSelect(node.id as NodeId)}
      onPaneClick={() => onSelect(null)}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#1e2940" />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}
