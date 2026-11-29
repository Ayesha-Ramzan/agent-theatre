// Generates web/public/demo.json: a scripted sample session for the Demo mode
// and the static GitHub Pages build. Usage: npm run demo:data

import { writeFileSync } from 'node:fs'
import type { TheatreEvent } from '../shared/events.js'
import { categorize, titleFor } from '../server/parser.js'

const session = 'demo'
let ts = Date.parse('2026-01-01T10:00:00Z')
let n = 0
const events: TheatreEvent[] = []
let ctx = 18_000

function push(e: Record<string, unknown>, gap = 1500, agent = 'main') {
  ts += gap
  events.push({ id: `demo-${n++}`, ts, session, agent, ...e } as TheatreEvent)
}

function tool(name: string, input: Record<string, unknown>, result: string, ok = true, agent = 'main') {
  const toolId = `t${n}`
  push({ kind: 'tool_call', toolId, tool: name, category: categorize(name), title: titleFor(name, input), input: JSON.stringify(input, null, 1) }, 1400, agent)
  push({ kind: 'tool_result', toolId, ok, size: result.length * 7, preview: result }, 900, agent)
  if (agent === 'main') {
    ctx += result.length * 3 + 600
    push({ kind: 'usage', input: 4, cacheRead: ctx - 900, cacheWrite: 900, output: 180, model: 'claude-sonnet' }, 10)
  }
}

push({ kind: 'prompt', text: 'Add a dark mode toggle to the settings page and make sure the tests pass.' }, 0)
push({ kind: 'context', source: 'memory', label: 'Loaded CLAUDE.md', detail: '# Project rules\n- React + Vite + TypeScript\n- Run `npm test` before finishing\n- Use CSS variables for colours' })
push({ kind: 'context', source: 'skills', label: '6 skills available', detail: '- frontend-design: Build polished, accessible UI\n- testing: Write and run unit tests\n- ...' }, 600)
push({ kind: 'thinking', ms: 2400 })
tool('Glob', { pattern: 'src/**/*Settings*' }, 'src/pages/Settings.tsx\nsrc/pages/Settings.test.tsx')
tool('Read', { file_path: 'src/pages/Settings.tsx' }, 'export function Settings() {\n  return (\n    <section>\n      <h1>Settings</h1>\n      <Notifications />\n    </section>\n  )\n}')
tool('Grep', { pattern: '--color-bg', path: 'src' }, 'src/styles/theme.css:3:  --color-bg: #ffffff;\nsrc/styles/theme.css:4:  --color-text: #111111;')
push({ kind: 'thinking', ms: 3100 })
tool('Skill', { skill: 'frontend-design' }, 'Loaded skill "frontend-design": use semantic HTML, respect prefers-color-scheme, keep contrast AA…')
tool('TodoWrite', { todos: [{ content: 'Add dark theme variables' }, { content: 'Create ThemeToggle component' }, { content: 'Use it in Settings' }, { content: 'Run tests' }] }, 'Todos updated')
tool('Edit', { file_path: 'src/styles/theme.css', old_string: ':root {', new_string: ':root {\n  color-scheme: light dark;' }, 'The file src/styles/theme.css has been updated.')
tool('Write', { file_path: 'src/components/ThemeToggle.tsx', content: 'export function ThemeToggle() { … }' }, 'File created successfully at: src/components/ThemeToggle.tsx')
tool('Edit', { file_path: 'src/pages/Settings.tsx', old_string: '<Notifications />', new_string: '<ThemeToggle />\n      <Notifications />' }, 'The file src/pages/Settings.tsx has been updated.')
tool('Bash', { command: 'npm test -- --run' }, 'FAIL src/pages/Settings.test.tsx\n  ✗ renders settings heading\n    ReferenceError: localStorage is not defined', false)
push({ kind: 'thinking', ms: 2700 })
tool('Read', { file_path: 'src/components/ThemeToggle.tsx' }, "const saved = localStorage.getItem('theme')")
tool('Edit', { file_path: 'src/components/ThemeToggle.tsx', old_string: "localStorage.getItem('theme')", new_string: "safeStorage.get('theme')" }, 'The file src/components/ThemeToggle.tsx has been updated.')
tool('Bash', { command: 'npm test -- --run' }, ' ✓ src/pages/Settings.test.tsx (3 tests)\n Test Files  1 passed (1)\n      Tests  3 passed (3)')
push({ kind: 'thinking', ms: 1500 })
tool('Agent', { description: 'Review the dark mode change', subagent_type: 'code-reviewer', prompt: 'Review the diff for accessibility and bugs.' }, '')
// drop the instant result + usage: the helper works first, in its own context
events.splice(-2)
const reviewCallId = (events[events.length - 1] as { toolId: string }).toolId
push({ kind: 'subagent_start', label: 'Review the dark mode change', agentType: 'code-reviewer' }, 300, 'rev1')
push({ kind: 'thinking', ms: 1200 }, 900, 'rev1')
tool('Read', { file_path: 'src/components/ThemeToggle.tsx' }, 'export function ThemeToggle() { … }', true, 'rev1')
tool('Grep', { pattern: 'aria-', path: 'src/components' }, 'src/components/ThemeToggle.tsx:12: aria-pressed={dark}', true, 'rev1')
push({ kind: 'text', text: 'Looks good. The toggle has aria-pressed and respects the system preference. No bugs found.' }, 1200, 'rev1')
push({ kind: 'tool_result', toolId: reviewCallId, ok: true, size: 160, preview: 'Looks good. The toggle has aria-pressed and respects the system preference. No bugs found.' }, 800)
push({ kind: 'thinking', ms: 900 })
push({
  kind: 'text',
  text: 'Done! I added a **dark mode toggle** to the Settings page:\n\n- `theme.css` now has dark colour variables\n- New `ThemeToggle` component (remembers your choice)\n- Fixed a test failure caused by `localStorage`\n\nAll 3 tests pass, and a reviewer helper found no issues.',
}, 1400)
push({ kind: 'turn_end', ms: ts - events[0].ts + 800 }, 800)

const out = {
  session: { id: 'demo', agent: 'claude-code', project: '~/my-react-app', title: 'Demo: add dark mode', updated: ts, size: 0, live: false },
  events,
}
writeFileSync(new URL('../web/public/demo.json', import.meta.url), JSON.stringify(out))
console.log(`wrote ${events.length} demo events`)
