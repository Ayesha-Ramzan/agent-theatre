#!/usr/bin/env node
// npx agent-theatre [--port 4777] [--no-open] [--root ~/.claude/projects]

import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { start } from './server.js'
import { DEFAULT_ROOT } from './sessions.js'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(`--${name}`)
const value = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

if (flag('help') || flag('h')) {
  console.log(`agent-theatre: watch Claude Code work, live, in your browser

  --port <n>     port to listen on (default 4777)
  --root <dir>   Claude Code projects folder (default ${DEFAULT_ROOT})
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
  // dist/server/server/cli.js -> dist/web
  webDir: resolve(value('web', join(here, '..', '..', 'web'))),
})

server.on('listening', () => {
  const url = `http://localhost:${port}`
  console.log(`\n  🎭 Agent Theatre is open at ${url}\n  Run Claude Code in another terminal and watch it work.\n`)
  if (!flag('no-open')) {
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open'
    spawn(opener, [url], { stdio: 'ignore', detached: true, shell: process.platform === 'win32' }).on('error', () => {})
  }
})
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Try --port ${port + 1}` : e.message)
  process.exit(1)
})
