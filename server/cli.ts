#!/usr/bin/env node
// agent-theatre [--port 4777] [--no-open] [--root ~/.claude/projects]

import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { start } from './server.js'
import { DEFAULT_ROOT } from './sessions.js'
import { DEFAULT_CODEX_ROOT, DEFAULT_GEMINI_ROOT } from './providerSessions.js'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(`--${name}`)
const value = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

if (flag('help') || flag('h')) {
  console.log(`agent-theatre: watch Claude Code, Codex CLI and Gemini CLI in your browser

  --port <n>     port to listen on (default 4777)
  --root <dir>   use a custom Claude Code projects folder and opt out of other default folders
  --codex-root <dir>   use a Codex sessions folder (default ${DEFAULT_CODEX_ROOT})
  --gemini-root <dir>  use a Gemini workspace cache folder (default ${DEFAULT_GEMINI_ROOT})
  --allow-rerun  let the Run Debugger start headless agent re-runs (claude -p, codex exec, gemini -p)
                 in the original project folder, with each agent's default permissions
  --no-open      don't open the browser`)
  process.exit(0)
}

const here = dirname(fileURLToPath(import.meta.url))
const port = Number(value('port', process.env.PORT ?? '4777'))
const host = '127.0.0.1'

const server = start({
  port,
  host,
  root: resolve(value('root', DEFAULT_ROOT)),
  providerRoots: {
    codex: flag('codex-root') || !flag('root') ? resolve(value('codex-root', DEFAULT_CODEX_ROOT)) : undefined,
    gemini: flag('gemini-root') || !flag('root') ? resolve(value('gemini-root', DEFAULT_GEMINI_ROOT)) : undefined,
  },
  allowRerun: flag('allow-rerun'),
  // dist/server/server/cli.js -> dist/web
  webDir: resolve(value('web', join(here, '..', '..', 'web'))),
})

server.on('listening', () => {
  const url = `http://localhost:${port}`
  console.log(`\n  🎭 Agent Theatre is open at ${url}\n  Open a local coding-agent session to watch it work.\n  Run Debugger: ${url}/#debug${flag('allow-rerun') ? ' (re-runs enabled)' : ''}\n`)
  if (!flag('no-open')) {
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open'
    spawn(opener, [url], { stdio: 'ignore', detached: true, shell: process.platform === 'win32' }).on('error', () => {})
  }
})
// Exit cleanly on Ctrl-C or a service stop: the 'exit' hook stops any running re-run agent.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => process.exit(0))

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Try --port ${port + 1}` : e.message)
  process.exit(1)
})
