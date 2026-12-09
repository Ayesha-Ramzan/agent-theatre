// Generates web/public/demo-fork.json: a SYNTHETIC re-run of the demo session for the static
// Run Debugger. It shows what an edited prompt can change: the agent reads the test first,
// so its first test run passes and the fix-up loop disappears.
// Usage: npm run demo:data && npm run demo:fork

import { readFileSync, writeFileSync } from 'node:fs'
import type { SessionInfo, TheatreEvent } from '../shared/events.js'

const demo = JSON.parse(readFileSync('web/public/demo.json', 'utf8')) as { session: SessionInfo; events: TheatreEvent[] }
const at = (id: string) => demo.events.findIndex((e) => e.id === id)
const find = (id: string) => demo.events[at(id)]

const prompt = 'Add a dark mode toggle to the settings page. Respect the system theme and make sure the tests pass.'
const passing = find('demo-40') as Extract<TheatreEvent, { kind: 'tool_result' }>
const readTest: TheatreEvent[] = [
  { id: 'x-call', ts: 0, session: '', agent: 'main', kind: 'tool_call', toolId: 'tf1', tool: 'Read', category: 'read', title: 'Read pages/Settings.test.tsx', input: '{\n "file_path": "src/pages/Settings.test.tsx"\n}', path: 'src/pages/Settings.test.tsx' },
  { id: 'x-result', ts: 0, session: '', agent: 'main', kind: 'tool_result', toolId: 'tf1', ok: true, size: 410, preview: "render(<Settings />)\nexpect(screen.getByRole('heading')).toHaveTextContent('Settings')\n// runs in jsdom: matchMedia is not defined" },
  { id: 'x-usage', ts: 0, session: '', agent: 'main', kind: 'usage', input: 4, cacheRead: 21_400, cacheWrite: 700, output: 150, model: 'claude-sonnet' },
]

const out: TheatreEvent[] = []
let ts = demo.events[0].ts
let prev = demo.events[0].ts
const drop = new Set(Array.from({ length: at('demo-41') - at('demo-32') + 1 }, (_, i) => demo.events[at('demo-32') + i].id))

for (const e of demo.events) {
  const gap = Math.max(0, e.ts - prev)
  prev = e.ts
  if (drop.has(e.id)) continue // the time spent on dropped steps is not spent in the fork
  ts += gap
  let next: TheatreEvent = { ...e, ts }
  if (e.kind === 'prompt' && e.agent === 'main') next = { ...next, text: prompt } as TheatreEvent
  if (e.id === 'demo-30') next = { ...(next as typeof passing), ok: true, preview: passing.preview }
  if (e.kind === 'text' && e.agent === 'main') {
    const text = (e as typeof e & { text: string }).text
      .replace('- Fixed a test failure caused by `localStorage`', '- Follows `prefers-color-scheme` until you pick a theme')
      .replace('All 3 tests pass,', 'All 3 tests passed on the first run,')
    next = { ...next, text } as TheatreEvent
  }
  out.push(next)
  if (e.id === 'demo-9') {
    for (const extra of readTest) {
      ts += extra.kind === 'usage' ? 10 : 1400
      out.push({ ...extra, ts })
    }
  }
}

const events = out.map((e, i) => ({ ...e, id: `fork-${i}`, session: 'demo-fork' }) as TheatreEvent)
const session: SessionInfo = { ...demo.session, id: 'demo-fork', title: 'Synthetic fork: dark mode that respects the system theme', updated: demo.session.updated + 60_000 }
writeFileSync('web/public/demo-fork.json', JSON.stringify({ session, synthetic: true, events }))
console.log(`wrote web/public/demo-fork.json (${events.length} events)`)
