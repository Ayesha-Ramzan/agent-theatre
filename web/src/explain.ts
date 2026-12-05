import type { Scene } from './scene'
import { explainUrdu } from './explainUrdu'

export type ExplanationLocale = 'en' | 'ur-Latn'

// Plain-language explanation of the current step, for the "What's happening?" card.
export function explain(s: Scene, locale: ExplanationLocale = 'en'): { title: string; body: string } {
  if (locale === 'ur-Latn') return explainUrdu(s)
  if (s.current && s.current.agent !== 'main') {
    return {
      title: 'A helper is working',
      body: 'Claude sent a subagent off with its own, fresh context window. The helper uses tools by itself, then sends back only a short summary. This keeps the main conversation small and focused.',
    }
  }
  switch (s.step) {
    case 'idle':
      return {
        title: 'Waiting',
        body: 'Nothing is running. Type a prompt in Claude Code and watch the loop start here.',
      }
    case 'prompt':
      return {
        title: '1 · Your prompt arrives',
        body: 'Your message is added to the conversation. Claude Code never "remembers" between steps on its own: every step sends the whole conversation to the model again.',
      }
    case 'context':
      return {
        title: '2 · Packing the context',
        body: 'Before the model sees your prompt, Claude Code packs the context: a system prompt, your CLAUDE.md and memory files, the list of tools, and a one-line description of every skill.',
      }
    case 'think':
      return {
        title: '3 · Thinking',
        body: "The model reads everything in context and decides the next move: answer now, or use a tool. Its private reasoning isn't shown, but you can see when it happens.",
      }
    case 'act':
      return actBody(s)
    case 'observe':
      return {
        title: '5 · Reading the result',
        body: "The tool's output is added to the conversation as a new message. On the next loop the model reads it and decides again. This Think → Act → Observe loop repeats until the job is done.",
      }
    case 'answer':
      return {
        title: '6 · Answer',
        body: 'No more tools needed. Claude writes the reply you see in your terminal. Everything above happened to produce this text.',
      }
  }
}

function actBody(s: Scene): { title: string; body: string } {
  const t = '4 · Using a tool'
  switch (s.category) {
    case 'read':
      return { title: `${t}: reading`, body: "The model can't see your disk. To understand your code it asks a tool (Read, Grep, Glob), and the file contents come back as text." }
    case 'write':
      return { title: `${t}: editing`, body: 'Every change to your code is an explicit Edit or Write tool call: "replace this exact text with that". That is why you can review and approve each one.' }
    case 'terminal':
      return { title: `${t}: terminal`, body: 'Claude runs a shell command, such as tests, a build, or git. Whatever the command prints becomes the next thing the model reads.' }
    case 'web':
      return { title: `${t}: the web`, body: 'For things outside your project, Claude can search the web or fetch a page. The page text is added to the context.' }
    case 'skill':
      return { title: `${t}: a skill`, body: 'A skill is a folder with a SKILL.md file. Until now Claude only saw its one-line description. Now that it fits the task, the full instructions load into the context.' }
    case 'agent':
      return { title: `${t}: sending a helper`, body: 'Claude starts a subagent: a second Claude with its own empty context and a focused task. It works in parallel and returns only a summary.' }
    case 'plan':
      return { title: `${t}: planning`, body: 'Claude keeps a to-do list so long tasks stay on track. Each item is marked done as the work progresses.' }
    case 'ask':
      return { title: `${t}: asking you`, body: "When a decision is really yours, Claude stops and asks you instead of guessing." }
    default:
      return { title: t, body: 'Claude calls a tool, maybe one from an MCP server, which plugs external apps into Claude Code. The result comes back as text.' }
  }
}
