/**
 * The coordinator program (`coordinator.ts` has the design), as the backend starts it inside the environment:
 *
 *   node ~/.local/share/mango/coordinator/coordinator.mjs --run <runId> --dir <project folder> --host <shared id>
 *
 * The first line on stdin is the handoff (`providers.ts`), kept in memory only. Standard output gets plain log lines for
 * a person debugging: never a key, never a prompt in full. Built into one file by `scripts/build-coordinator.ts`.
 */

import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { AgentTransport, SpawnFn } from '../agents/types.ts'
import claudeAdapter from '../agents/claude.ts'
import codexAdapter from '../agents/codex.ts'
import opencodeAdapter from '../agents/opencode.ts'
import { SCREEN_LAUNCHER } from '../agents/screen.ts'
import { startCoordinator } from './coordinator.ts'
import { isSliceRun, startSliceCoordinator } from './sliceCoordinator.ts'
import { parseHandoff, providerSpawn, type Handoff, type HandoffProvider } from './providers.ts'
import { diskStore, diskTemp } from './shared.ts'
import { sliceOperation } from './sliceDisk.ts'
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

/** The numbers of all processes. Only Linux has them in `/proc`. */
function processes(): number[] {
  try { return readdirSync('/proc').filter(n => /^\d+$/.test(n)).map(Number) } catch { return [] }
}
function procOf(pid: number, file: 'cmdline' | 'environ' | 'stat'): string {
  try { return readFileSync(`/proc/${pid}/${file}`, 'utf8') } catch { return '' }
}
/** Its parent and its process group. The name before them may hold spaces and brackets. */
function placeOf(pid: number): { parent: number; group: number } {
  const [, parent, group] = (/^[^]*\) (.*)/.exec(procOf(pid, 'stat'))?.[1] ?? '').split(' ').map(Number)
  return { parent: parent || 0, group: group || 0 }
}
const argvOf = (pid: number) => procOf(pid, 'cmdline').split('\0')

/**
 * Whether it is OpenCode's background service or runs in it. OpenCode keeps one service per user (`opencode serve --service`),
 * which the first `opencode acp` starts with its own environment and every OpenCode chat on the machine then uses, also the
 * person's own. It belongs to no run, whatever its environment says.
 */
function ofService(pid: number): boolean {
  for (let at = pid, i = 0; at > 1 && i < 64; at = placeOf(at).parent, i++) {
    const argv = argvOf(at)
    if (argv.includes('serve') && argv.includes('--service')) return true
  }
  return false
}

/**
 * Ends a CLI's process group. False: nothing of it is left. OpenCode starts its service in a session of its own (`detached`),
 * so it is not in the group. Should that ever change, the others are ended one by one.
 */
function endGroup(group: number, signal: NodeJS.Signals): boolean {
  try { process.kill(-group, 0) } catch { return false }
  const members = processes().filter(pid => placeOf(pid).group === group)
  const ours = members.filter(pid => !ofService(pid))
  try {
    if (ours.length === members.length) process.kill(-group, signal)
    else for (const pid of ours) process.kill(pid, signal)
  } catch { return false }
  return ours.length > 0 || !members.length
}

/** Marks the agents of a run of slices, so that those of a coordinator that was killed are found again (`endLeftBehind`). */
const AGENT_OF = 'MANGO_SLICES_AGENT'
/**
 * OpenCode's service and the commands of every chat in it inherit what the CLI was started with. So its mark is another one,
 * which counts only for `opencode acp` itself.
 */
const markOf = (run: string, bin: string) => bin === 'opencode' ? `${run}:acp` : run

/**
 * Agents a killed coordinator left at work go on writing in the copies of the run: they are ended before it goes on. What an
 * OpenCode agent had started runs in the service and is not found here.
 */
async function endLeftBehind(run: string) {
  const find = () => processes().filter((pid) => {
    if (pid === process.pid) return false
    const env = procOf(pid, 'environ').split('\0')
    if (env.includes(`${AGENT_OF}=${markOf(run, 'opencode')}`)) return argvOf(pid).includes('acp')
    return env.includes(`${AGENT_OF}=${run}`) && !ofService(pid)
  })
  for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
    let left = find()
    for (const pid of left) try { process.kill(pid, signal) } catch { /* it ended by itself */ }
    for (let i = 0; left.length && i < 20; i++) {
      await new Promise(resolve => setTimeout(resolve, 100))
      left = find()
    }
    if (!left.length) return
  }
}

/**
 * Starts a CLI as a child process in the project folder (as `scripts/try-agent.ts` does), in its own process group. `slices`:
 * for a turn in that run, after which nothing the CLI started may go on.
 */
function spawnFor(dir: string, path: string, slices?: string) {
  return (bin: string, provider?: HandoffProvider, workdir?: string): SpawnFn => async (cliArgs, handlers, extra) => {
    let env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) if (typeof v === 'string') env[k] = v
    let argv = cliArgs
    if (provider) {
      const p = providerSpawn(process.env, provider)
      env = p.env
      argv = [...cliArgs, ...p.args]
    }
    Object.assign(env, extra ?? {}, { PATH: path }, slices ? { [AGENT_OF]: markOf(slices, bin) } : {})
    // The backend ends everything with this tag when it stops the coordinator: OpenCode's service must not have it.
    if (slices && bin === 'opencode') delete env.MANGO_RUN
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
    let told = false
    const tell = (code: number | null) => {
      if (told) return
      told = true
      handlers.onExit?.(code)
    }
    child.on('exit', (code) => {
      exited = true
      const { pid } = child
      if (slices && pid && endGroup(pid, 'SIGTERM')) setTimeout(() => endGroup(pid, 'SIGKILL'), 1000)
      // Its last lines may not have been read yet, so its end is told on `close`. What it left in the background can hold its output open.
      setTimeout(() => tell(code), 2000)
    })
    child.on('close', tell)
    // A CLI that has just ended does not take what is written to it. Its exit says the rest.
    child.stdin?.on('error', () => {})
    child.on('error', (e) => { if (!exited) { exited = true; handlers.onStderr?.(`Could not start ${bin}: ${e.message}`); tell(127) } })
    const transport: AgentTransport = {
      write: async (line) => { child.stdin?.write(`${line}\n`) },
      closeStdin: async () => { child.stdin?.end() },
      kill: async () => {
        if (exited || !child.pid) return
        if (!endGroup(child.pid, 'SIGTERM')) child.kill('SIGTERM')
        setTimeout(() => { if (!exited && child.pid) endGroup(child.pid, 'SIGKILL') }, slices ? 1000 : 5000).unref()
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

/**
 * `--slices`: one operation on the disk for a run in slices (`sliceDisk.ts`) in the current folder, for the desktop
 * (`slices.rs`). The request comes in `MANGO_SLICES_REQUEST`, the result goes to standard output, a sentence for the person
 * to standard error. SIGTERM, or Mango gone, ends the command it runs with everything that started; Git work is finished.
 */
async function sliceHelper(request: string) {
  const ended = new AbortController()
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(sig, () => ended.abort())
  const parent = process.ppid
  const watch = setInterval(() => { if (process.ppid !== parent) ended.abort() }, 500)
  // Nobody listens any more: what was begun is still finished.
  process.stdout.on('error', () => {})
  process.stderr.on('error', () => {})
  let code = 0
  try {
    const result = await sliceOperation(process.cwd(), JSON.parse(request), ended.signal)
    await new Promise<void>((resolve) => { process.stdout.write(JSON.stringify(result), () => resolve()) })
  } catch (e) {
    code = 1
    await new Promise<void>((resolve) => { process.stderr.write(e instanceof Error ? e.message : 'The project folder could not be used.', () => resolve()) })
  }
  clearInterval(watch)
  process.exit(code)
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
  if (process.argv[2] === '--slices' && process.env.MANGO_SLICES_REQUEST) {
    const request = process.env.MANGO_SLICES_REQUEST
    delete process.env.MANGO_SLICES_REQUEST
    return sliceHelper(request)
  }
  const a = args(process.argv.slice(2))
  if (!a) {
    console.log(USAGE)
    process.exit(2)
  }
  // Nobody may read the log any more, or the disk is full: that ends nothing.
  process.stdout.on('error', () => {})
  process.stderr.on('error', () => {})
  const log = (line: string) => {
    try { process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${line}\n`) } catch { /* only a log */ }
  }
  let handle: { done: Promise<{ code: number }>; terminate(): void; fail?(e: unknown): void } | undefined
  let failed = false
  const stumble = (e: unknown) => {
    failed = true
    if (handle?.fail) return handle.fail(e)
    log(`Something went wrong that nobody foresaw: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
    if (!handle) process.exit(1)
    handle.terminate()
  }
  process.on('uncaughtException', stumble)
  process.on('unhandledRejection', stumble)
  let handoff: Handoff | null = parseHandoff(await firstLine())
  // Only this detached coordinator and its children inherit the override.
  const scratch = diskTemp(homedir(), tmpdir())
  if (scratch) process.env.TMPDIR = scratch
  const path = searchPath()
  // The detached run script ends a run nobody attached to for 30 minutes unless its `alive` file is touched: a second
  // guard beside Mango's own attach (`MANGO_RUN` is the run's id there).
  const tag = process.env.MANGO_RUN
  const runAlive = tag && /^[A-Za-z0-9_-]{1,80}$/.test(tag) ? join(homedir(), '.cache', 'mango', 'runs', tag, 'alive') : null
  const touchRun = () => { if (runAlive) { try { const t = new Date(); utimesSync(runAlive, t, t) } catch { try { writeFileSync(runAlive, '') } catch { /* not under the run script */ } } } }
  touchRun()
  setInterval(touchRun, 60_000).unref()
  const shared = {
    runId: a.run,
    dir: a.dir,
    host: a.host,
    handoff,
    adapters: { claude: claudeAdapter, codex: codexAdapter, opencode: opencodeAdapter },
    hasScreen: () => existsSync(SCREEN_LAUNCHER),
    log,
  }
  // A save that waits for a lock holds up everything else, and this one is tried again anyway.
  const store = diskStore(homedir(), a.run, 200)
  if (isSliceRun(store, a.run)) {
    // For Git and the commands of the run, which get this process's environment.
    process.env.PATH = path
    const start = spawnFor(a.dir, path, a.run)
    handle = startSliceCoordinator({
      ...shared,
      store,
      spawnFor: (cli, provider, folder) => start(cli, provider, folder),
      disk: (request, signal) => sliceOperation(a.dir, request, signal),
      endLeftBehind: () => endLeftBehind(a.run),
    })
  } else handle = startCoordinator({
    ...shared,
    store: diskStore(homedir(), a.run),
    spawnFor: spawnFor(a.dir, path),
    // Git work in a worker thread: Pause, Stop, the inbox and the heartbeat are read while it runs.
    workspace: workspaceRunner(a.dir, data => new Worker(new URL(import.meta.url), { workerData: data })),
    gh: commandExec('gh', path),
    workflow: environmentWorkflow(commandExec('git', path, a.dir), commandExec('gh', path)),
    connect: () => originRepo(commandExec('git', path, a.dir)),
    push: (repo, authorize) => pushRun(repo, commandExec('git', path, a.dir), authorize),
  })
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(sig, () => handle?.terminate())
  const end = await handle.done
  // The keys go with the process; drop them from memory now all the same.
  if (handoff) for (const p of Object.values(handoff.providers)) p.key = ''
  handoff = null
  process.exit(end.code || (failed ? 1 : 0))
}

void main()
