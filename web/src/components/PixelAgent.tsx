// Renders an agent's pixel sprite as crisp SVG rects, with simple animation
// frames (walk, blink) and expressions driven by the scene.

import type { AgentSkin, Pixels } from '../agents'
import type { Scene } from '../scene'

function Grid({ rows, palette, px, x0, y0, skip }: { rows: Pixels; palette: Record<string, string>; px: number; x0: number; y0: number; skip?: (r: number, c: number, ch: string) => boolean }) {
  const rects = []
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      const ch = rows[r][c]
      if (ch === '.' || skip?.(r, c, ch)) continue
      rects.push(<rect key={`${r}-${c}`} x={x0 + c * px} y={y0 + r * px} width={px + 0.4} height={px + 0.4} fill={palette[ch] ?? '#000'} />)
    }
  }
  return <>{rects}</>
}

/**
 * Origin (0,0) is between the feet. Returns the sprite plus the hand anchor
 * height, so props can be placed next to it.
 */
export function PixelAgent({
  skin,
  scene,
  walking,
  facing,
  px = 7,
  crown = true,
}: {
  skin: AgentSkin
  scene?: Scene
  walking?: boolean
  facing?: 1 | -1
  px?: number
  crown?: boolean
}) {
  const body = walking && skin.walk ? skin.walk : skin.body
  const w = body[0].length * px
  const h = body.length * px
  const x0 = -w / 2
  const y0 = -h
  const thinking = scene?.step === 'think'
  const oops = scene?.mood === 'oops'
  const happy = scene?.mood === 'happy'
  const eyeCh = 'E'

  // expressions by editing the eye pixels
  const eyes = (r: number) => {
    const [top, bottom] = skin.eyeRows
    if (thinking) return r === top // eyes look up
    if (happy) return r === bottom // squint: only the top half
    return r === top || r === bottom
  }

  return (
    <g className={`pixel-agent ${walking ? 'walking' : ''} ${oops ? 'oops' : ''}`} shapeRendering="crispEdges">
      <ellipse cx={0} cy={3} rx={w / 2.2} ry={5} fill="#2b2118" opacity={0.14} shapeRendering="auto" />
      <g transform={`scale(${facing ?? 1},1)`}>
        <g className="bob">
          <Grid rows={body} palette={skin.palette} px={px} x0={x0} y0={y0} skip={(_, __, ch) => ch === eyeCh} />
          {/* body colour under the eyes, so closed/blinking eyes don't leave holes */}
          <Grid rows={body} palette={{ E: skin.palette.B }} px={px} x0={x0} y0={y0} skip={(_, __, ch) => ch !== eyeCh} />
          <g className="blink">
            <Grid rows={body} palette={skin.palette} px={px} x0={x0} y0={y0} skip={(r, _, ch) => ch !== eyeCh || !eyes(r)} />
          </g>
          {oops && (
            <g>
              <rect x={x0 + w + 2} y={y0 + px} width={px * 0.8} height={px * 2} fill="#3b82f6" opacity={0.85} />
            </g>
          )}
          {crown && skin.hat && (
            <g className="hat">
              <Grid rows={skin.hat} palette={skin.palette} px={px * 0.8} x0={-(skin.hat[0].length * px * 0.8) / 2} y0={y0 - skin.hat.length * px * 0.8 + px * 0.4} />
            </g>
          )}
        </g>
      </g>
      {thinking && (
        <g className="thought" transform={`translate(${w / 2 - 4},${y0 - (skin.hat ? skin.hat.length * px * 0.8 : 0) - 34})`}>
          <rect x={-22} y={20} width={6} height={6} fill="#fff" stroke="#2b2118" strokeWidth={2} />
          <rect x={-12} y={8} width={9} height={9} fill="#fff" stroke="#2b2118" strokeWidth={2} />
          <rect x={0} y={-22} width={58} height={28} fill="#fff" stroke="#2b2118" strokeWidth={2.5} />
          <rect className="d1" x={10} y={-11} width={6} height={6} fill="#2b2118" />
          <rect className="d2" x={26} y={-11} width={6} height={6} fill="#2b2118" />
          <rect className="d3" x={42} y={-11} width={6} height={6} fill="#2b2118" />
        </g>
      )}
    </g>
  )
}

/** Height of the sprite in px including headwear, for placing bubbles. */
export function spriteHeight(skin: AgentSkin, px = 7) {
  return skin.body.length * px + (skin.hat ? skin.hat.length * px * 0.8 : 0)
}

/** A face-only avatar for badges (top bar, helper notes). */
export function AgentFace({ skin, size = 34 }: { skin: AgentSkin; size?: number }) {
  const px = 4
  const hatH = skin.hat ? skin.hat.length * px * 0.8 : 0
  const w = skin.body[0].length * px
  const h = skin.body.length * px + hatH
  return (
    <svg width={size} height={size} viewBox={`${-w / 2 - 4} ${-h - 4} ${w + 8} ${h + 8}`} aria-label={skin.name} className="agent-face">
      <PixelAgent skin={skin} px={px} />
    </svg>
  )
}
