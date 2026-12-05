// Sticky notes that open when you click a station or the agent on the stage.

import { useSyncExternalStore } from 'react'
import type { ToolCategory } from '../../../shared/events'
import type { AgentSkin } from '../agents'
import { explain, type ExplanationLocale } from '../explain'
import { URDU_STATION_COPY } from '../explainUrdu'
import type { Scene, Spot } from '../scene'
import { CATEGORY } from '../theme'

export type NoteTarget = Exclude<Spot, 'center'> | 'agent'

const LANGUAGE_KEY = 'agent-theatre.explainer-language'
const listeners = new Set<() => void>()

function loadLocale(): ExplanationLocale {
  try {
    return window.localStorage.getItem(LANGUAGE_KEY) === 'ur-Latn' ? 'ur-Latn' : 'en'
  } catch {
    return 'en'
  }
}

let currentLocale = loadLocale()

function subscribeLocale(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useExplanationLocale() {
  return useSyncExternalStore<ExplanationLocale>(subscribeLocale, () => currentLocale, () => 'en')
}

export function ExplanationLocaleSelect() {
  const locale = useExplanationLocale()
  return (
    <span className="modes">
      <select
        aria-label="Explanation language"
        value={locale}
        onChange={(event) => {
          currentLocale = event.target.value === 'ur-Latn' ? 'ur-Latn' : 'en'
          try {
            window.localStorage.setItem(LANGUAGE_KEY, currentLocale)
          } catch {
            // The selection still works for this page when storage is unavailable.
          }
          listeners.forEach((listener) => listener())
        }}
      >
        <option value="en" lang="en">English</option>
        <option value="ur-Latn" lang="ur-Latn">Roman Urdu</option>
      </select>
    </span>
  )
}

const PURPOSE: Record<ToolCategory, string> = {
  read: 'Claude reads your code here with Read, Grep and Glob. The model cannot see your disk, so it asks for files as text.',
  write: 'Changes happen here with Edit and Write. Each edit replaces an exact piece of text, so every change is explicit.',
  terminal: 'Shell commands run here: tests, builds, git. Whatever the command prints goes back to the model.',
  web: 'WebSearch, WebFetch and browser tools reach outside your machine. Page text comes back as context.',
  skill: 'Skills live here. Claude only sees a one-line description until a skill fits, then loads its full instructions.',
  agent: 'Helpers (sub-agents) leave through this door. Each gets its own fresh context and reports back a summary.',
  plan: 'The to-do list and plan mode live here. They keep long tasks on track.',
  ask: 'When a decision is really yours, Claude comes here and asks you instead of guessing.',
  mcp: 'MCP servers plug outside apps (GitHub, databases, Slack…) into Claude Code as extra tools.',
  other: 'Other tools that do not fit a station.',
}

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n))

function ago(from: number, now: number, urdu: boolean) {
  const s = Math.max(0, Math.round((now - from) / 1000))
  if (urdu) {
    if (s < 5) return 'abhi abhi'
    if (s < 60) return `${s} second pehle`
    if (s < 3600) return `${Math.round(s / 60)} minute pehle`
    return `${Math.round(s / 3600)} ghante pehle`
  }
  return s < 5 ? 'just now' : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`
}

/** Position a note beside a point (x, y in stage units), staying inside the stage. */
function place([x, y]: [number, number], w: number, h: number) {
  const right = x < w * 0.55
  return {
    left: `${(x / w) * 100}%`,
    top: `${Math.min(Math.max((y / h) * 100, 4), 62)}%`,
    transform: right ? 'translate(60px, -30%)' : 'translate(calc(-100% - 60px), -30%)',
  }
}

function Shell({ at, w, h, color, onClose, children, label, locale }: { at: [number, number]; w: number; h: number; color: string; onClose: () => void; children: React.ReactNode; label: string; locale: ExplanationLocale }) {
  return (
    <aside className="sticky-note" style={{ ...place(at, w, h), ['--c' as string]: color }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={label} lang={locale}>
      <button className="sticky-close" onClick={onClose} aria-label={locale === 'ur-Latn' ? 'Note band karein' : 'Close note'}>×</button>
      {children}
    </aside>
  )
}

export function StationNote({ id, scene, at, w, h, onClose }: { id: Exclude<Spot, 'center'>; scene: Scene; at: [number, number]; w: number; h: number; onClose: () => void }) {
  const locale = useExplanationLocale()
  const urdu = locale === 'ur-Latn'
  const ids: ToolCategory[] = id === 'mcp' ? ['mcp', 'other'] : [id]
  const c = CATEGORY[id]
  const { title, purpose } = urdu ? URDU_STATION_COPY[id] : {
    title: id === 'mcp' ? 'Toolbox (MCP)' : c.station,
    purpose: PURPOSE[id],
  }
  const now = scene.current?.ts ?? Date.now()
  const active = ids.includes(scene.spot as ToolCategory) && (scene.step === 'act' || scene.step === 'observe')
  const last = ids.map((k) => scene.last[k]).filter(Boolean).sort((a, b) => b!.ts - a!.ts)[0]
  const count = ids.reduce((a, k) => a + (scene.counts[k] ?? 0), 0)
  return (
    <Shell at={at} w={w} h={h} color={c.color} onClose={onClose} label={urdu ? `${title} ka note` : `${c.station} note`} locale={locale}>
      <h4>{c.icon} {title}</h4>
      <p>{purpose}</p>
      <h5>{urdu ? 'Abhi' : 'Right now'}</h5>
      {active ? (
        <p className="now"><b>{urdu ? 'Yahan kaam chal raha hai:' : 'Working here:'}</b> {scene.bubble}</p>
      ) : last ? (
        <p>{urdu ? 'Aakhri istemal' : 'Last used'} {ago(last.ts, now, urdu)}: <code>{last.title}</code>{last.ok === false ? (urdu ? ' (nakaam raha)' : ' (it failed)') : ''}</p>
      ) : (
        <p>{urdu ? 'Is session mein abhi istemal nahi hua.' : 'Not used yet in this session.'}</p>
      )}
      <p className="meta">{urdu ? `Ab tak ${count} baar istemal hua` : `Used ${count} ${count === 1 ? 'time' : 'times'} so far`}</p>
    </Shell>
  )
}

export function AgentNote({ scene, skin, at, w, h, onClose }: { scene: Scene; skin: AgentSkin; at: [number, number]; w: number; h: number; onClose: () => void }) {
  const locale = useExplanationLocale()
  const urdu = locale === 'ur-Latn'
  const { title, body } = explain(scene, locale)
  const helpers = Object.values(scene.helpers).filter((x) => (scene.current?.ts ?? 0) - x.last < 12_000)
  return (
    <Shell at={at} w={w} h={h} color={skin.color} onClose={onClose} label={urdu ? `${skin.name} ka note` : `${skin.name} note`} locale={locale}>
      <h4>👋 {urdu ? 'Salam, main hoon' : "Hi, I'm"} {skin.name}</h4>
      <h5>{urdu ? 'Main kya kar raha hoon' : "What I'm doing"}</h5>
      <p className="now">{scene.bubble}</p>
      <p><b>{title}.</b> {body}</p>
      <h5>{urdu ? 'Main kaise kaam karta hoon' : 'How I work'}</h5>
      {urdu ? (
        <ul>
          <li>Main sochta hoon, ek tool chalata hoon, nateeja parhta hoon aur phir agla qadam chunta hoon. Aap ke aakhri prompt se yeh loop <b>#{scene.iteration}</b> hai.</li>
          <li>Is session mein <b>{scene.totalTools}</b> tool calls hui hain{scene.errors ? ` aur ${scene.errors} errors ke baad kaam jari raha` : ''}.</li>
          {scene.context > 0 && <li>Aakhri model request mein <b>{fmt(scene.context)}</b> context tokens the.</li>}
          {helpers.length > 0 && <li>Abhi {helpers.length} helper kaam kar rahe hain.</li>}
        </ul>
      ) : (
        <ul>
          <li>I think, use one tool, read the result, then decide the next move. This is loop <b>#{scene.iteration}</b> since your last prompt.</li>
          <li>I've made <b>{scene.totalTools}</b> tool calls in this session{scene.errors ? ` and recovered from ${scene.errors} errors` : ''}.</li>
          {scene.context > 0 && <li>I'm holding <b>{fmt(scene.context)}</b> tokens of context, and I re-read all of it on every step.</li>}
          {helpers.length > 0 && <li>{helpers.length} helper{helpers.length > 1 ? 's are' : ' is'} working for me right now.</li>}
        </ul>
      )}
      {scene.recent.length > 0 && (
        <>
          <h5>{urdu ? 'Mere pichle qadam' : 'My last moves'}</h5>
          <ol>{scene.recent.map((r, i) => <li key={i}><code>{r}</code></li>)}</ol>
        </>
      )}
    </Shell>
  )
}
