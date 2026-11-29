// Dev helper: parse a session and print a summary. Usage: tsx scripts/inspect.ts [sessionId]
import { listSessions, SessionTail, sessionPath } from '../server/sessions.js'

const sessions = listSessions()
const id = process.argv[2] ?? sessions[0]?.id
console.log(sessions.slice(0, 3))
const tail = new SessionTail(id, sessionPath(id)!)
const events = tail.backlog()
const counts: Record<string, number> = {}
for (const e of events) counts[e.kind] = (counts[e.kind] ?? 0) + 1
console.log(counts)
for (const e of events.filter((e) => e.kind === 'tool_call').slice(-6)) if (e.kind === 'tool_call') console.log(e.agent, e.category, '|', e.title)
for (const e of events.filter((e) => e.kind === 'context').slice(0, 4)) if (e.kind === 'context') console.log('ctx', e.label)
for (const e of events.filter((e) => e.kind === 'subagent_start')) if (e.kind === 'subagent_start') console.log('sub', e.agent, e.label)
