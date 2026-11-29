// Agent registry: every coding agent Agent Theatre can visualize gets a name,
// a maker, a colour and a pixel-art face. The stage, badges and helpers all
// read from here, so adding an agent is one entry (plus a transcript adapter).

export type Pixels = string[] // one string per row; '.' is transparent

export interface AgentSkin {
  id: string
  name: string
  maker: string
  color: string
  soft: string
  /** body sprite; feet sit on the bottom row */
  body: Pixels
  /** second leg frame for walking (same size as body) */
  walk?: Pixels
  /** optional headwear drawn centred above the body */
  hat?: Pixels
  palette: Record<string, string>
  /** body columns of the eyes (for blinking and looking around) */
  eyeRows: number[]
}

// ---------------------------------------------------------------- Claude Code
// terracotta pixel creature, wearing a crown

const CLAUDE_BODY: Pixels = [
  '..BBBBBBBBBBBB..',
  '..BBBBBBBBBBBB..',
  '..BBEBBBBBBEBB..',
  '..BBEBBBBBBEBB..',
  'BBBBBBBBBBBBBBBB',
  'BBBBBBBBBBBBBBBB',
  '..BBBBBBBBBBBB..',
  '..BBBBBBBBBBBB..',
  '...B.B....B.B...',
  '...B.B....B.B...',
]

const CLAUDE_WALK: Pixels = [
  ...CLAUDE_BODY.slice(0, 8),
  '..B.B......B.B..',
  '..B.B......B.B..',
]

const CROWN: Pixels = [
  '......o......',
  '.o....Y....o.',
  '.Y...YYY...Y.',
  '.YY.YYYYY.YY.',
  '.YYYYYYYYYYY.',
  '.YYbYYRYYbYY.',
  '.YYYYYYYYYYY.',
  '..DDDDDDDDD..',
]

const CROWN_PALETTE = { Y: '#f2b51d', o: '#ffe27a', D: '#b87a0a', R: '#d62839', b: '#2f6fd6' }

// ---------------------------------------------------------------- others
// original creatures in each tool's own colours (not their logos)

const ROBOT_BODY: Pixels = [
  '....AAAAAAAA....',
  '...ABBBBBBBBA...',
  '...BBEBBBBEBB...',
  '...BBEBBBBEBB...',
  '...BBBBMMBBBB...',
  '..BBBBBBBBBBBB..',
  '.BB.BBBBBBBB.BB.',
  '....BBBBBBBB....',
  '....BB....BB....',
  '...BBB....BBB...',
]
const ROBOT_WALK: Pixels = [...ROBOT_BODY.slice(0, 8), '....BB.....BB...', '...BBB.....BBB..']

const STAR_BODY: Pixels = [
  '.......BB.......',
  '......BBBB......',
  '....BBBBBBBB....',
  '..BBBEBBBBEBBB..',
  'BBBBBEBBBBEBBBBB',
  '..BBBBBBBBBBBB..',
  '....BBBBBBBB....',
  '...BBBB..BBBB...',
  '...BB......BB...',
  '..BB........BB..',
]

export const AGENTS: Record<string, AgentSkin> = {
  'claude-code': {
    id: 'claude-code',
    name: 'Claude Code',
    maker: 'Anthropic',
    color: '#d97757',
    soft: '#f8e1d7',
    body: CLAUDE_BODY,
    walk: CLAUDE_WALK,
    hat: CROWN,
    palette: { B: '#d97757', E: '#1b1410', ...CROWN_PALETTE },
    eyeRows: [2, 3],
  },
  codex: {
    id: 'codex',
    name: 'Codex CLI',
    maker: 'OpenAI',
    color: '#3a3a3a',
    soft: '#e6e6e6',
    body: ROBOT_BODY,
    walk: ROBOT_WALK,
    palette: { B: '#4a4a4a', A: '#10a37f', E: '#f4f4f4', M: '#10a37f' },
    eyeRows: [2, 3],
  },
  'gemini-cli': {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    maker: 'Google',
    color: '#4b7bec',
    soft: '#e1e9fc',
    body: STAR_BODY,
    palette: { B: '#6c8cf5', E: '#14183a' },
    eyeRows: [3, 4],
  },
  agent: {
    id: 'agent',
    name: 'AI Agent',
    maker: 'unknown',
    color: '#7a6a58',
    soft: '#ece5db',
    body: ROBOT_BODY,
    walk: ROBOT_WALK,
    palette: { B: '#9b8a76', A: '#d9653b', E: '#fffdf8', M: '#d9653b' },
    eyeRows: [2, 3],
  },
}

export const skinFor = (id?: string): AgentSkin => AGENTS[id ?? ''] ?? AGENTS.agent
