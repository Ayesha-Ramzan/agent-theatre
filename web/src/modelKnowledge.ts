const docs = 'https://platform.claude.com/docs/en/models'

const profiles = [
  { id: 'sonnet-4-6', name: 'Claude Sonnet 4.6', knowledge: 'Aug 2025', training: 'Jan 2026' },
  { id: 'opus-4-6', name: 'Claude Opus 4.6', knowledge: 'May 2025', training: 'Aug 2025' },
  { id: 'opus-4-5', snapshot: '20251101', name: 'Claude Opus 4.5', knowledge: 'May 2025', training: 'Aug 2025' },
  { id: 'haiku-4-5', snapshot: '20251001', name: 'Claude Haiku 4.5', knowledge: 'Feb 2025', training: 'Jul 2025' },
  { id: 'sonnet-5', name: 'Claude Sonnet 5', knowledge: 'Jan 2026', training: 'Jan 2026' },
  { id: 'sonnet-5-5', name: 'Claude Sonnet 5.5', knowledge: 'Jun 2026', training: 'Jun 2026' },
  { id: 'opus-5-5', name: 'Claude Opus 5.5', knowledge: 'Jun 2026', training: 'Jun 2026' },
  { id: 'haiku-5-5', name: 'Claude Haiku 5.5', knowledge: 'Jun 2026', training: 'Jun 2026' },
]

export const modelDocs = `${docs}/overview`

export function getModelKnowledge(model: string | undefined) {
  const match = profiles.find(({ id, snapshot }) =>
    model === `claude-${id}` || (snapshot && model === `claude-${id}-${snapshot}`),
  )
  if (!match) return
  return { ...match, docsUrl: `${docs}/${match.id}/overview` }
}
