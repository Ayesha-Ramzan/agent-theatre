import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TheatreEvent } from '../shared/events.js'
import { replayFrames, StageGif } from '../web/src/stageExport.js'

test('GIF sampling includes both ends of a long replay and bounds its frames and length', () => {
  const events: TheatreEvent[] = Array.from({ length: 100 }, (_, index) => ({
    id: String(index),
    session: 'fixture',
    agent: 'main',
    ts: index,
    kind: 'text',
    text: `Step ${index}`,
  }))
  const frames = [...replayFrames(events, 1)]
  assert.ok(frames.length >= 2 && frames.length <= 48)
  assert.equal(frames[0].scene.bubble, 'Step 0')
  assert.equal(frames.at(-1)?.scene.bubble, 'Step 99')
  assert.ok(frames.reduce((ms, frame) => ms + frame.delayMs, 0) <= 30_000)
  assert.deepEqual([...replayFrames(events.slice(0, 2), 2)].map((frame) => frame.delayMs), [750, 750])
})

test('GIF writer emits a looped GIF89a with distinct frame delays', async () => {
  const gif = new StageGif(2, 1)
  gif.addFrame(Uint8ClampedArray.of(255, 0, 0, 255, 0, 255, 0, 255), 750)
  gif.addFrame(Uint8ClampedArray.of(0, 0, 255, 255, 255, 255, 255, 255), 500)
  const blob = gif.blob()
  const bytes = new Uint8Array(await blob.arrayBuffer())
  assert.equal(blob.type, 'image/gif')
  assert.equal(Buffer.from(bytes.subarray(0, 6)).toString(), 'GIF89a')
  assert.deepEqual([...bytes.subarray(6, 10)], [2, 0, 1, 0])
  assert.equal(Buffer.from(bytes.subarray(16, 27)).toString(), 'NETSCAPE2.0')
  const delays = Array.from(bytes).flatMap((byte, i) => byte === 0x21 && bytes[i + 1] === 0xf9 ? [bytes[i + 4]] : [])
  assert.deepEqual(delays, [75, 50])
  assert.equal(bytes.at(-1), 0x3b)
})
