import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { TheatreEvent, ToolCategory } from '../../shared/events'
import { Stage } from './components/Stage'
import { apply, dwell, emptyScene, type Scene } from './scene'

const WIDTH = 600
const HEIGHT = 320
const MAX_FRAMES = 48
const MAX_DURATION_MS = 30_000

function frameCount(events: readonly TheatreEvent[]) {
  return Math.min(MAX_FRAMES, events.filter((event) => dwell(event) > 0).length)
}

export function* replayFrames(events: readonly TheatreEvent[], speed: number) {
  const visible = events.filter((event) => dwell(event) > 0).length
  const count = Math.min(MAX_FRAMES, visible)
  if (!count) return

  const duration = events.reduce((ms, event) => ms + dwell(event), 0)
  const scale = Math.min(1 / Math.max(1, speed), MAX_DURATION_MS / duration)
  const toolNames = new Map<string, { category: ToolCategory; title: string }>()
  let scene = emptyScene()
  let previous: { scene: Scene; delayMs: number } | undefined
  let index = 0
  let selected = 0

  for (const event of events) {
    scene = apply(scene, event, toolNames)
    const ms = dwell(event)
    if (!ms) continue
    // Spread the sample over the whole replay, including the first and last events.
    const next = Math.round((selected * (visible - 1)) / Math.max(1, count - 1))
    if (selected < count && index === next) {
      if (previous) yield previous
      previous = { scene, delayMs: 0 }
      selected++
    }
    index++
    if (previous) previous.delayMs += ms * scale
  }
  if (previous) yield previous
}

/** Keep the most common RGB bins and map the remaining ones to their nearest color. */
function indexedFrame(rgba: Uint8ClampedArray) {
  const counts = new Uint32Array(32 ** 3)
  const bins = new Uint16Array(rgba.length / 4)
  for (let i = 0; i < bins.length; i++) {
    const p = i * 4
    const bin = ((rgba[p] >> 3) << 10) | ((rgba[p + 1] >> 3) << 5) | (rgba[p + 2] >> 3)
    bins[i] = bin
    counts[bin]++
  }
  const occupied: number[] = []
  counts.forEach((count, bin) => { if (count) occupied.push(bin) })
  occupied.sort((a, b) => counts[b] - counts[a])

  const table = new Uint8Array(256 * 3)
  const indexes = new Uint8Array(counts.length)
  const colors = occupied.slice(0, 256)
  const red = (bin: number) => bin >> 10
  const green = (bin: number) => (bin >> 5) & 31
  const blue = (bin: number) => bin & 31
  const colorByte = (level: number) => Math.round(level * 255 / 31)
  colors.forEach((bin, index) => {
    table.set([colorByte(red(bin)), colorByte(green(bin)), colorByte(blue(bin))], index * 3)
    indexes[bin] = index
  })
  for (const bin of occupied.slice(256)) {
    let minimum = Infinity
    for (let index = 0; index < colors.length; index++) {
      const color = colors[index]
      const distance = (red(bin) - red(color)) ** 2 + (green(bin) - green(color)) ** 2 + (blue(bin) - blue(color)) ** 2
      if (distance < minimum) {
        minimum = distance
        indexes[bin] = index
      }
    }
  }
  return { table, pixels: Uint8Array.from(bins, (bin) => indexes[bin]) }
}

function lzw(pixels: Uint8Array) {
  const CLEAR = 256
  const END = 257
  const dictionary = new Map<number, number>()
  const bytes = new Uint8Array(Math.ceil(pixels.length * 1.51) + 16)
  let size = 9
  let next = 258
  let offset = 0
  let pending = 0
  let bits = 0
  function write(code: number) {
    pending |= code << bits
    bits += size
    while (bits >= 8) {
      bytes[offset++] = pending & 255
      pending >>>= 8
      bits -= 8
    }
  }
  write(CLEAR)
  let prefix = pixels[0]
  for (let i = 1; i < pixels.length; i++) {
    const color = pixels[i]
    const key = (prefix << 8) | color
    const matched = dictionary.get(key)
    if (matched !== undefined) {
      prefix = matched
      continue
    }
    write(prefix)
    if (next < 4096) {
      if (next === 1 << size) size++
      dictionary.set(key, next++)
    } else {
      write(CLEAR)
      dictionary.clear()
      size = 9
      next = 258
    }
    prefix = color
  }
  write(prefix)
  if (next === 1 << size && size < 12) size++
  write(END)
  if (bits) bytes[offset++] = pending & 255
  return bytes.subarray(0, offset)
}

const littleEndian = (n: number) => [n & 255, n >> 8]
const ascii = new TextEncoder()

export class StageGif {
  private parts: Uint8Array<ArrayBuffer>[]

  constructor(private width: number, private height: number) {
    this.parts = [
      ascii.encode('GIF89a'),
      Uint8Array.from([...littleEndian(width), ...littleEndian(height), 0x70, 0, 0, 0x21, 0xff, 11]),
      ascii.encode('NETSCAPE2.0'),
      Uint8Array.of(3, 1, 0, 0, 0), // Repeat forever.
    ]
  }

  addFrame(rgba: Uint8ClampedArray, delayMs: number) {
    const { width, height } = this
    if (rgba.length !== width * height * 4) throw new Error('Invalid GIF frame size.')
    const delay = Math.max(2, Math.min(65535, Math.round(delayMs / 10)))
    const { table, pixels } = indexedFrame(rgba)
    this.parts.push(
      Uint8Array.from([0x21, 0xf9, 4, 4, ...littleEndian(delay), 0, 0, 0x2c, 0, 0, 0, 0,
        ...littleEndian(width), ...littleEndian(height), 0x87]),
      table,
      Uint8Array.of(8),
    )
    const codes = lzw(pixels)
    const blocks = new Uint8Array(codes.length + Math.ceil(codes.length / 255) + 1)
    let offset = 0
    for (let i = 0; i < codes.length; i += 255) {
      const block = codes.subarray(i, i + 255)
      blocks[offset++] = block.length
      blocks.set(block, offset)
      offset += block.length
    }
    this.parts.push(blocks)
  }

  blob() {
    return new Blob([...this.parts, Uint8Array.of(0x3b)], { type: 'image/gif' })
  }
}

function standaloneSvg(stage: SVGSVGElement) {
  const clone = stage.cloneNode(true) as SVGSVGElement
  const labels = '.iso-label rect, .iso-label circle, .iso-label text, .iso-glyph, .iso-card-text'
  const copies = clone.querySelectorAll<SVGElement>(labels)
  stage.querySelectorAll(labels).forEach((element, i) => {
    const style = getComputedStyle(element)
    for (const key of ['fill', 'stroke', 'stroke-width', 'font-size', 'font-weight']) {
      copies[i].style.setProperty(key, style.getPropertyValue(key))
    }
    copies[i].style.fontFamily = 'Arial, sans-serif'
  })
  clone.setAttribute('width', String(WIDTH))
  clone.setAttribute('height', String(HEIGHT))
  return new XMLSerializer().serializeToString(clone)
}

function paintCaption(ctx: CanvasRenderingContext2D, bubble: HTMLElement, scene: Scene) {
  const anchorX = (parseFloat(bubble.style.left) / 100) * WIDTH
  const anchorY = (parseFloat(bubble.style.top) / 100) * HEIGHT
  ctx.font = '12px Arial, sans-serif'
  const lines: string[] = []
  let line = ''
  for (const word of scene.bubble.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word
    if (line && ctx.measureText(candidate).width > 192) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }
  if (line) lines.push(line)
  const width = Math.min(208, Math.max(...lines.map((text) => ctx.measureText(text).width), 0) + 16)
  const height = lines.length * 16 + 10
  const x = Math.max(8, Math.min(WIDTH - width - 8, anchorX - width / 2))
  const y = Math.max(8, Math.min(HEIGHT - height - 8, anchorY - height))
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, 7)
  ctx.fillStyle = scene.mood === 'oops' ? '#fef2f2' : '#ffffff'
  ctx.fill()
  ctx.strokeStyle = scene.mood === 'oops' ? '#fca5a5' : '#cbd5e1'
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.fillStyle = '#17212f'
  lines.forEach((text, i) => ctx.fillText(text, x + width / 2, y + 16 + i * 16, width - 16))
}

export async function makeStageGif(
  events: readonly TheatreEvent[],
  agentId: string | undefined,
  speed: number,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
) {
  const total = frameCount(events)
  if (!total) throw new Error('There are no replay frames.')
  signal.throwIfAborted()
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is unavailable.')
  const background = ctx.createLinearGradient(0, 0, 0, HEIGHT)
  background.addColorStop(0, '#fbfcfd')
  background.addColorStop(1, '#f4f6f9')
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.inert = true
  Object.assign(host.style, { position: 'fixed', left: '-10000px', top: '0', width: '1200px', visibility: 'hidden' })
  document.body.append(host)
  const root = createRoot(host)
  const gif = new StageGif(WIDTH, HEIGHT)

  try {
    let done = 0
    for (const { scene, delayMs } of replayFrames(events, speed)) {
      signal.throwIfAborted()
      flushSync(() => root.render(createElement(Stage, { scene, agentId })))
      const stage = host.querySelector<SVGSVGElement>('svg.stage-svg')
      if (!stage) throw new Error('The Stage did not render.')
      const url = URL.createObjectURL(new Blob([standaloneSvg(stage)], { type: 'image/svg+xml' }))
      try {
        const image = new Image()
        image.src = url
        await image.decode()
        signal.throwIfAborted()
        ctx.fillStyle = background
        ctx.fillRect(0, 0, WIDTH, HEIGHT)
        ctx.drawImage(image, 0, 0, WIDTH, HEIGHT)
      } finally {
        URL.revokeObjectURL(url)
      }
      const bubble = host.querySelector<HTMLElement>('.bubble')
      if (bubble) paintCaption(ctx, bubble, scene)
      gif.addFrame(ctx.getImageData(0, 0, WIDTH, HEIGHT).data, delayMs)
      onProgress(++done, total)
      // Give the browser a turn to paint progress and handle the cancel button.
      if (done < total) await new Promise<void>((resume) => setTimeout(resume, 0))
    }
    return gif.blob()
  } finally {
    root.unmount()
    host.remove()
  }
}

export function downloadStageGif(gif: Blob) {
  const url = URL.createObjectURL(gif)
  const link = document.createElement('a')
  link.href = url
  link.download = 'agent-theatre-replay.gif'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
