/**
 * The chat runner as a program (`protocol.ts` has the design), started by the detached run script in the agent user's
 * environment, in the chat's folder:
 *
 *   node ~/.local/share/mango/chat/runner-<hash>.mjs
 *
 * Its folder is the run's (`~/.cache/mango/runs/$MANGO_RUN`), where it keeps beside the script's own files:
 *   by     the device that has the run (`claim.sh` changes it)
 *   held   touched while that device says it is there
 *   keep   the run's output may not have been read to its end yet: the run script leaves the folder longer
 *
 * Standard input holds a provider's key in its first line: it stays in this process's memory and the CLI's
 * environment, and nothing here logs what it reads. Built into one file by `scripts/build-chat-runner.ts`.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { lstatSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync, writeSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AgentTransport, SpawnFn } from '../agents/types.ts'
import type { CliAgentId } from '../types/chat.ts'
import claudeAdapter from '../agents/claude.ts'
import codexAdapter from '../agents/codex.ts'
import opencodeAdapter from '../agents/opencode.ts'
import { parseHandoff, providerSpawn, type Handoff } from '../coordinator/providers.ts'
import { createRunner } from './runner.ts'

// Not in the app's typecheck (it has no Node types): `pnpm runner:check`.

/** Nothing to run arrived: the connection that started this went before it could say what. */
const BEGIN_WAIT_MS = 5 * 60_000
/** After the turn: how long a connected device has to say it saved the end, and the CLI to close by itself. */
const BYE_WAIT_MS = 10_000
/** How often another device having taken the run is looked for. */
const LOOK_MS = 3000

const tag = process.env.MANGO_RUN ?? ''
const dir = /^[A-Za-z0-9-]{1,64}$/.test(tag) ? join(homedir(), '.cache', 'mango', 'runs', tag) : null

const file = (name: string) => join(dir!, name)
const touch = (name: string) => {
  if (!dir) return
  try { const t = new Date(); utimesSync(file(name), t, t) } catch { try { writeFileSync(file(name), '') } catch { /* a full disk */ } }
}
const readBy = () => {
  try { return dir ? readFileSync(file('by'), 'utf8').trim() : '' } catch { return '' }
}

const children = new Set<ChildProcess>()
/** End a CLI and what it started: each leads its own process group. */
const end = (child: ChildProcess, signal: NodeJS.Signals) => {
  if (!child.pid) return
  try { process.kill(-child.pid, signal) } catch { child.kill(signal) }
}

let handoff: Handoff = { v: 1, providers: {} }

/** Lines of a stream, split as bytes come: a character may be cut in two. */
function eachLine(stream: NodeJS.ReadableStream | null, line: (text: string) => void, ended?: () => void) {
  if (!stream) return
  let parts: string[] = []
  stream.setEncoding('utf8')
  stream.on('data', (d) => {
    const pieces = String(d).split('\n')
    // The rest of a long line is joined once, at its end.
    while (pieces.length > 1) {
      parts.push(pieces.shift()!)
      line(parts.join('').replace(/\r$/, ''))
      parts = []
    }
    if (pieces[0]) parts.push(pieces[0])
  })
  stream.on('end', () => { if (parts.length) line(parts.join('')); ended?.() })
}

function spawnFor(agent: CliAgentId, provider: string | undefined, cwd: string, scrub: boolean): SpawnFn {
  return async (cliArgs, handlers, extra) => {
    let env: NodeJS.ProcessEnv = { ...process.env }
    let args = cliArgs
    if (provider) {
      const p = handoff.providers[provider]
      if (!p) throw new Error('The provider\'s key did not arrive in the environment. Send the message again.')
      const with_ = providerSpawn(process.env, p)
      env = with_.env
      args = [...cliArgs, ...with_.args]
      // Tools, hooks and MCP servers do not get the key (in Full auto Claude Code would ask before each command).
      if (scrub) env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB = '1'
    }
    const child = spawn(agent, args, { cwd, env: { ...env, ...extra }, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
    children.add(child)
    let over = false
    /** Both streams are read to their end before the exit is told. */
    const closed = (code: number | null) => {
      if (over) return
      over = true
      children.delete(child)
      handlers.onExit?.(code)
    }
    child.on('error', (e) => {
      handlers.onStderr?.((e as NodeJS.ErrnoException).code === 'ENOENT' ? `${agent}: command not found` : `Could not start ${agent}: ${e.message}`)
      closed(127)
    })
    child.on('close', closed)
    // A CLI that ended by itself but left something holding its output.
    child.on('exit', code => setTimeout(closed, 2000, code).unref())
    // Writing to a CLI that has just gone.
    child.stdin.on('error', () => {})
    eachLine(child.stdout, l => { if (l) handlers.onLine(l) })
    eachLine(child.stderr, l => { if (l) handlers.onStderr?.(l) })
    const transport: AgentTransport = {
      write: async (line) => { child.stdin.write(`${line}\n`) },
      closeStdin: async () => { child.stdin.end() },
      kill: async () => {
        if (over) return
        end(child, 'SIGTERM')
        setTimeout(() => { if (!over) end(child, 'SIGKILL') }, 5000).unref()
      },
    }
    return transport
  }
}

/** `creation` in `src-tauri/src/files.rs`: links and hard links are never followed. */
function inside(root: string, rel: string): boolean | null {
  let path = root
  const parts = rel.split('/')
  for (const [i, part] of parts.entries()) {
    path = join(path, part)
    let meta
    try { meta = lstatSync(path) } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? true : null }
    if (i === parts.length - 1) return meta.isFile() && meta.nlink === 1 ? false : null
    if (!meta.isDirectory()) return null
  }
  return null
}

let by = ''
let said: () => void = () => {}
const goodbye = new Promise<void>(resolve => (said = resolve))

// Keep the lock tied to a private pipe. Even if the runner dies, EOF ends cat and releases
// the lock. A missing logind or denied permission must never prevent a turn from starting.
let inhibitor: ChildProcess | undefined
function inhibit(what: 'sleep' | 'idle') {
  try {
    const child = spawn('systemd-inhibit', [
      '--no-ask-password', `--what=${what}`, '--who=Mango', '--why=An agent is working', '/bin/cat',
    ], { stdio: ['pipe', 'ignore', 'ignore'] })
    inhibitor = child
    child.on('error', () => {})
    child.stdin.on('error', () => {})
    child.once('close', (code) => {
      if (inhibitor !== child) return
      inhibitor = undefined
      // An SSH session can often block automatic idle actions even if sleep needs authorization.
      if (what === 'sleep' && code === 1) inhibit('idle')
    })
  } catch { /* optional on hosts without systemd */ }
}

const runner = createRunner({
  working(active) {
    if (active) inhibit('sleep')
    else {
      inhibitor?.stdin?.end()
      inhibitor = undefined
    }
  },
  // Straight to the file, whole: what is written is there for whoever attaches, even if this process is killed next.
  write(line) {
    const bytes = Buffer.from(`${line}\n`)
    let at = 0
    while (at < bytes.length) {
      try { at += writeSync(1, bytes, at) } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EAGAIN') throw e
      }
    }
  },
  adapters: { claude: claudeAdapter, codex: codexAdapter, opencode: opencodeAdapter },
  spawnFor: (agent, b) => spawnFor(agent, b.provider, b.options.cwd, b.options.mode !== 'auto'),
  inside: (root, paths) => paths.map(p => inside(root, p)),
  began(device) {
    clearTimeout(waiting)
    by = device
    if (!dir) return
    writeFileSync(file('by.tmp'), `${device}\n`)
    renameSync(file('by.tmp'), file('by'))
    touch('held')
    touch('keep')
  },
  bye() {
    if (dir) rmSync(file('keep'), { force: true })
    said()
  },
})

const waiting = setTimeout(() => runner.fail('The message did not reach the environment. Send it again.'), BEGIN_WAIT_MS)

let first = true
eachLine(process.stdin, (line) => {
  if (first && line.includes('"providers"') && !line.includes('"options"')) {
    first = false
    handoff = parseHandoff(line)
    return
  }
  first = false
  if (line.startsWith('{"do":"hold"')) {
    try { if (JSON.parse(line).device === by) touch('held') } catch { /* cut off */ }
    return
  }
  runner.take(line)
})

setInterval(() => {
  // The run script ends what nobody is attached to, and clears folders nothing changed in for a day: this run goes on.
  touch('alive')
  if (dir) { try { const t = new Date(); utimesSync(dir, t, t) } catch { /* the next time */ } }
}, 60_000)
setInterval(() => {
  const now = readBy()
  if (now && by && now !== by) { by = now; runner.heldBy(now) }
}, LOOK_MS)

let terminated = false
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
  process.on(sig, () => {
    if (terminated) return
    terminated = true
    for (const c of children) end(c, 'SIGTERM')
    runner.terminate()
  })
}
process.on('uncaughtException', (e) => {
  console.error(e)
  runner.fail(`The agent's run failed: ${e.message}`)
})
process.on('unhandledRejection', (e) => { console.error(e) })

await runner.finished
const deadline = Date.now() + BYE_WAIT_MS
if (!terminated) {
  await Promise.race([goodbye, new Promise(r => setTimeout(r, BYE_WAIT_MS))])
  while (children.size && Date.now() < deadline) await new Promise(r => setTimeout(r, 100))
}
for (const c of children) end(c, 'SIGTERM')
if (children.size) await new Promise(r => setTimeout(r, 1000))
for (const c of children) end(c, 'SIGKILL')
process.exit(0)
