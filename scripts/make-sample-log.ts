// Writes web/public/sample-session.jsonl: a made-up session in the Claude Code
// transcript shape, so Real Log mode can be tried without Claude Code.

import { writeFileSync } from 'node:fs'

const lines: object[] = []
let t = Date.parse('2026-01-15T09:00:00Z')
let n = 0
let ctx = 21_000

const base = (extra: object = {}) => {
  t += 1500
  return { uuid: `sample-${n++}`, timestamp: new Date(t).toISOString(), sessionId: 'sample', cwd: '/home/dev/shop-api', entrypoint: 'cli', isSidechain: false, ...extra }
}
const side = { isSidechain: true, agentId: 'a1b2c3d4' }
const user = (content: unknown, extra: object = {}) => lines.push({ type: 'user', message: { role: 'user', content }, ...base(extra) })
function assistant(block: object, extra: object = {}) {
  ctx += 2_400
  lines.push({ type: 'assistant', message: { id: `msg_${n}`, role: 'assistant', model: 'claude-sonnet', content: [block], usage: { input_tokens: 6, cache_read_input_tokens: ctx - 1200, cache_creation_input_tokens: 1200, output_tokens: 160 } }, ...base(extra) })
}
const think = (extra?: object) => assistant({ type: 'thinking', thinking: '' }, extra)
function tool(name: string, input: object, result: string, isError = false, extra: object = {}) {
  const id = `toolu_${n}`
  assistant({ type: 'tool_use', id, name, input }, extra)
  user([{ type: 'tool_result', tool_use_id: id, content: result, is_error: isError }], extra)
}

user('The /orders endpoint returns 500 for empty carts. Fix it and add a test.')
lines.push({ type: 'attachment', attachment: { type: 'nested_memory', path: '/home/dev/shop-api/CLAUDE.md', content: { content: '- Use vitest\n- Never edit generated files' } }, ...base() })
lines.push({ type: 'attachment', attachment: { type: 'skill_listing', content: '- testing: write tests\n- api-design: REST conventions' }, ...base() })
think()
tool('Grep', { pattern: 'orders', path: 'src' }, 'src/routes/orders.ts:14: router.post("/orders", createOrder)')
tool('Read', { file_path: '/home/dev/shop-api/src/routes/orders.ts' }, 'const total = cart.items.reduce((a, b) => a + b.price)')
think()
tool('Skill', { skill: 'testing' }, 'Loaded skill "testing"')
tool('Agent', { description: 'Find other unsafe reduce calls', subagent_type: 'explorer' }, 'Found 1 more in src/routes/cart.ts')
tool('Grep', { pattern: '\\.reduce\\(', path: 'src' }, 'src/routes/cart.ts:31', false, side)
assistant({ type: 'text', text: 'One more unsafe reduce in cart.ts.' }, side)
tool('Edit', { file_path: '/home/dev/shop-api/src/routes/orders.ts', old_string: 'b.price)', new_string: 'b.price, 0)' }, 'File updated')
lines.push({ type: 'file-history-delta', trackingPath: 'src/routes/orders.ts', ...base() })
lines.push({ type: 'attachment', attachment: { type: 'hook_success', hookEvent: 'PostToolUse', hookName: 'PostToolUse:Edit', command: 'prettier --write' }, ...base() })
tool('Bash', { command: 'npm test' }, 'FAIL tests/orders.test.ts: expected 400, got 200', true)
think()
tool('Edit', { file_path: '/home/dev/shop-api/src/routes/orders.ts', old_string: 'const total', new_string: 'if (!cart.items.length) return res.status(400).end()\n  const total' }, 'File updated')
tool('Bash', { command: 'npm test' }, 'Test Files 4 passed (4)')
assistant({ type: 'text', text: 'Fixed: empty carts now return 400 and `reduce` has an initial value. All tests pass.' })
lines.push({ type: 'system', subtype: 'turn_duration', durationMs: 48_000, ...base() })
lines.push({ type: 'system', subtype: 'compact_boundary', ...base() })
user('Now open a pull request.')
think()
tool('mcp__github__create_pull_request', { title: 'fix: handle empty carts', base: 'main' }, '{"number": 7}')
assistant({ type: 'text', text: 'Opened pull request #7.' })
lines.push({ type: 'system', subtype: 'turn_duration', durationMs: 9_000, ...base() })

writeFileSync(new URL('../web/public/sample-session.jsonl', import.meta.url), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
console.log(`wrote ${lines.length} sample lines`)
