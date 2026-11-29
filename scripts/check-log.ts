// Dev helper: run the Real Log adapter over a session on disk and print counts only.
// Usage: tsx scripts/check-log.ts <file.jsonl> [...]
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { parseLog } from '../web/src/arch/logAdapter.js'

const files = process.argv.slice(2).map((p) => ({ name: basename(p), text: readFileSync(p, 'utf8') }))
const t = Date.now()
const { steps, stats } = parseLog(files)
const nodes: Record<string, number> = {}
for (const s of steps) for (const n of s.nodes) nodes[n] = (nodes[n] ?? 0) + 1
console.log({ ...stats, steps: steps.length, ms: Date.now() - t, peakTokens: Math.max(0, ...steps.map((s) => s.tokens)) })
console.log(nodes)
