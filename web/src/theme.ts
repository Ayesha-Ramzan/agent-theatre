import type { ToolCategory } from '../../shared/events'

export const CATEGORY: Record<ToolCategory, { label: string; color: string; soft: string; icon: string; station: string }> = {
  read: { label: 'Read', color: '#3b7dc4', soft: '#dcebf8', icon: '📖', station: 'Bookshelf' },
  write: { label: 'Edit', color: '#d9653b', soft: '#fbe3d8', icon: '✏️', station: 'Workbench' },
  terminal: { label: 'Terminal', color: '#2f855a', soft: '#d9f0e3', icon: '⌨️', station: 'Terminal' },
  web: { label: 'Web', color: '#7c5cc4', soft: '#e9e2f8', icon: '🔭', station: 'Window' },
  skill: { label: 'Skill', color: '#b8901a', soft: '#f6ecc8', icon: '🃏', station: 'Skill box' },
  agent: { label: 'Helper', color: '#c94a72', soft: '#f8dde6', icon: '🧑‍🤝‍🧑', station: 'Helper door' },
  plan: { label: 'Plan', color: '#0f8b8d', soft: '#d5efef', icon: '📋', station: 'Plan board' },
  ask: { label: 'Ask', color: '#e08e2b', soft: '#fbe9d1', icon: '❓', station: 'Question post' },
  mcp: { label: 'MCP', color: '#5b6b7f', soft: '#e3e8ee', icon: '🔌', station: 'Toolbox' },
  other: { label: 'Other', color: '#7a6a58', soft: '#ece5db', icon: '🧰', station: 'Toolbox' },
}

export const CATEGORIES = Object.keys(CATEGORY) as ToolCategory[]
