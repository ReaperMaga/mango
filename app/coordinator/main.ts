/**
 * The coordinator program (`coordinator.ts` has the design), as the backend starts it inside the environment:
 *
 *   node ~/.local/share/mango/coordinator/coordinator.mjs --run <runId> --dir <project folder> --host <shared id>
 *
 * The first line on stdin is the handoff (`providers.ts`), kept in memory only. Standard output gets plain log lines for
 * a person debugging: never a key, never a prompt in full. Built into one file by `scripts/build-coordinator.ts`.
 */

import { execFile, spawn } from 'node:child_process'
import { existsSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { AgentTransport, SpawnFn } from '../agents/types.ts'
import claudeAdapter from '../agents/claude.ts'
import codexAdapter from '../agents/codex.ts'
import opencodeAdapter from '../agents/opencode.ts'
import { SCREEN_LAUNCHER } from '../agents/screen.ts'
import { startCoordinator } from './coordinator.ts'
import { parseHandoff, providerSpawn, type Handoff, type HandoffProvider } from './providers.ts'
import { diskStore, diskTemp } from './shared.ts'
import { workspaceOperation } from './workspace.ts'
import { workspaceRunner, workspaceWorker, type WorkspaceWorkerData } from './workspaceRunner.ts'
import { environmentWorkflow } from './workflow.ts'
import { originRepo, pushRun, type GhExec } from './tracker.ts'

// Not in the app's typecheck (it has no Node types): `nuxt.config.ts` leaves this file and `shared.ts` out.

const USAGE = 'Usage: coordinator.mjs --run <runId> --dir <project folder> --host <shared id>'

function args(argv: string[]): { run: string; dir: string; host: string } | null {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`)
    return i >= 0 ? argv[i + 1] ?? '' : ''
  }
  const run = get('run')
  const dir = get('dir')
  const host = get('host') || '@'
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(run) || !dir.startsWith('/') || /[\0\n]/.test(dir) || !/^[A-Za-z0-9@:/._-]{1,200}$/.test(host)) return null
  return { run, dir, host }
}

/** The first line on stdin, or nothing after a moment (started by hand, or no handoff). */
function firstLine(waitMs = 3000): Promise<string> {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('')
    let buf = ''
    const done = (line: string) => {
      clearTimeout(timer)
      process.stdin.removeAllListeners('data')
      process.stdin.pause()
      process.stdin.unref?.()
      resolve(line)
    }
    const timer = setTimeout(() => done(''), waitMs)
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (d: string) => {
      buf += d
      const i = buf.indexOf('\n')
      if (i >= 0) done(buf.slice(0, i))
    })
    process.stdin.on('end', () => done(buf))
  })
}

/** Where the CLIs usually are, beside what PATH has (a detached process may start with a short PATH). */
function searchPath(): string {
  const home = homedir()
  const more = [join(home, '.local', 'bin'), join(home, '.npm-global', 'bin'), join(home, '.bun', 'bin'), join(home, '.opencode', 'bin'), '/usr/local/bin', '/usr/bin', '/bin']
  return [...(process.env.PATH ?? '').split(delimiter).filter(Boolean), ...more].filter((x, i, a) => a.indexOf(x) === i).join(delimiter)
}

/** Starts a CLI as a child process in the project folder (as `scripts/try-agent.ts` does), in its own process group. */
function spawnFor(dir: string, path: string) {
  return (bin: string, provider?: HandoffProvider, workdir?: string): SpawnFn => async (cliArgs, handlers, extra) => {
    let env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) if (typeof v === 'string') env[k] = v
    let argv = cliArgs
    if (provider) {
      const p = providerSpawn(process.env, provider)
      env = p.env
      argv = [...cliArgs, ...p.args]
    }
    Object.assign(env, extra ?? {}, { PATH: path })
    const child = spawn(bin, argv, { cwd: workdir || dir, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
    const lines = (stream: NodeJS.ReadableStream | null, cb?: (l: string) => void) => {
      let buf = ''
      stream?.setEncoding?.('utf8')
      stream?.on('data', (d: string) => {
        buf += d
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).replace(/\r$/, '')
          buf = buf.slice(i + 1)
          if (line) cb?.(line)
        }
      })
    }
    lines(child.stdout, handlers.onLine)
    lines(child.stderr, handlers.onStderr)
    let exited = false
    child.on('exit', (code) => { exited = true; handlers.onExit?.(code) })
    child.on('error', (e) => { if (!exited) { exited = true; handlers.onStderr?.(`Could not start ${bin}: ${e.message}`); handlers.onExit?.(127) } })
    const transport: AgentTransport = {
      write: async (line) => { child.stdin?.write(`${line}\n`) },
      closeStdin: async () => { child.stdin?.end() },
      kill: async () => {
        if (exited || !child.pid) return
        try { process.kill(-child.pid, 'SIGTERM') } catch { child.kill('SIGTERM') }
        setTimeout(() => { if (!exited && child.pid) { try { process.kill(-child.pid, 'SIGKILL') } catch { /* gone */ } } }, 5000).unref()
      },
    }
    return transport
  }
}

/** GitHub and Git in the environment: arguments as an array, text on stdin, no prompts, a timeout. */
function commandExec(bin: 'gh' | 'git', path: string, cwd?: string): GhExec {
  return (argv, input) => new Promise((resolve, reject) => {
    const env = { ...process.env, PATH: path, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_SPINNER_DISABLED: '1', NO_COLOR: '1' }
    const child = execFile(bin, argv, { cwd, env, timeout: bin === 'git' ? 120_000 : 45_000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).trim().split('\n').slice(-3).join(' ').slice(0, 300) || `${bin} failed`))
      else resolve(stdout)
    })
    if (input !== undefined) child.stdin?.end(input)
    else child.stdin?.end()
  })
}

async function main() {
  // A workspace operation's own thread (`workspaceRunner.ts`), started from this same file.
  if (!isMainThread) {
    const data = workerData as WorkspaceWorkerData | null
    if (data?.mangoWorkspace === 1 && parentPort) workspaceWorker({ data, post: m => parentPort!.postMessage(m), operation: workspaceOperation })
    return
  }
  if (process.argv[2] === '--workspace' && process.env.MANGO_WORKSPACE_REQUEST) {
    try {
      const request = JSON.parse(process.env.MANGO_WORKSPACE_REQUEST)
      delete process.env.MANGO_WORKSPACE_REQUEST
      process.stdout.write(JSON.stringify(workspaceOperation(process.cwd(), request)))
    } catch (e) {
      process.stderr.write(e instanceof Error ? e.message : 'Workspace operation failed.')
      process.exitCode = 1
    }
    return
  }
  const a = args(process.argv.slice(2))
  if (!a) {
    console.log(USAGE)
    process.exit(2)
  }
  let handoff: Handoff | null = parseHandoff(await firstLine())
  // Only this detached coordinator and its children inherit the override.
  const scratch = diskTemp(homedir(), tmpdir())
  if (scratch) process.env.TMPDIR = scratch
  const path = searchPath()
  const stamp = () => new Date().toISOString().slice(11, 19)
  // The detached run script ends a run nobody attached to for 30 minutes unless its `alive` file is touched: a second
  // guard beside Mango's own attach (`MANGO_RUN` is the run's id there).
  const tag = process.env.MANGO_RUN
  const runAlive = tag && /^[A-Za-z0-9_-]{1,80}$/.test(tag) ? join(homedir(), '.cache', 'mango', 'runs', tag, 'alive') : null
  const touchRun = () => { if (runAlive) { try { const t = new Date(); utimesSync(runAlive, t, t) } catch { try { writeFileSync(runAlive, '') } catch { /* not under the run script */ } } } }
  touchRun()
  setInterval(touchRun, 60_000).unref()
  const handle = startCoordinator({
    runId: a.run,
    dir: a.dir,
    host: a.host,
    store: diskStore(homedir(), a.run),
    handoff,
    adapters: { claude: claudeAdapter, codex: codexAdapter, opencode: opencodeAdapter },
    spawnFor: spawnFor(a.dir, path),
    hasScreen: () => existsSync(SCREEN_LAUNCHER),
    // Git work in a worker thread: Pause, Stop, the inbox and the heartbeat are read while it runs.
    workspace: workspaceRunner(a.dir, data => new Worker(new URL(import.meta.url), { workerData: data })),
    gh: commandExec('gh', path),
    workflow: environmentWorkflow(commandExec('git', path, a.dir), commandExec('gh', path)),
    connect: () => originRepo(commandExec('git', path, a.dir)),
    push: (repo, authorize) => pushRun(repo, commandExec('git', path, a.dir), authorize),
    log: line => console.log(`${stamp()} ${line}`),
  })
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(sig, () => handle.terminate())
  const end = await handle.done
  // The keys go with the process; drop them from memory now all the same.
  if (handoff) for (const p of Object.values(handoff.providers)) p.key = ''
  handoff = null
  process.exit(end.code)
}

void main()
