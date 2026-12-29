/** Runs one command of the project: a time limit, the end of its output, and its whole process tree ended with it. */

import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { constants } from 'node:os'
import type { Writable } from 'node:stream'
import { redactCredentials } from '../utils/runRedaction.ts'
import { CLEARED } from './providers.ts'

export interface CommandOptions {
  cwd: string
  limitMs: number
  signal?: AbortSignal
  env?: Record<string, string | undefined>
  /** Characters of output kept: the end of it. */
  keep: number
  /** Called with its processes before it does anything: it begins once this is done, and not at all when this fails. */
  onStart?(left: LeftBehind): Promise<void>
  /** A file that is touched when the command ends and nobody waits for it any more. */
  mark?: string
}
/** What finds a command again after its driver was killed. `start` tells its group from a later one with the same number. */
export interface LeftBehind { group: number; start: string | null }
export interface CommandResult { code: number | null; stopped?: 'time' | 'start' | 'signal'; ms: number; output: string }

/** How long an ended tree has to end by itself, and how long output may stay open once the command's shell has ended. */
export interface CommandWaits { term: number; pipe: number }
const WAITS: CommandWaits = { term: 5000, pipe: 1000 }

const windows = process.platform === 'win32'

/**
 * The command in a shell of its own, both outputs in one real pipe: they stay in order, and `> /dev/stderr` works, which it
 * does not on the sockets Node hands out. `cat` outlives the TERM, so that last words arrive. The exit code comes on 3 as soon as the
 * shell ends, whoever still holds the pipe. The end of all this says nothing about the command: it is that of `cat`.
 *
 * It waits for a word on 3 first, and a driver that is gone by then never says it. One that is gone at the end cannot take the exit code:
 * what the command left in the background goes then, because nobody else would end it.
 */
const WRAP = `IFS= read -r go <&3 || exit
{ /bin/sh -c "$1" 2>&1 3>&-; code=$?; trap "" PIPE; echo "$code" >&3 || { [ -e "$2" ] && touch "$2"; kill -s KILL 0; }; } 2>/dev/null | (trap "" TERM; exec cat) 3>&-`

export async function runCommand(command: string, options: CommandOptions, waits: CommandWaits = WAITS): Promise<CommandResult> {
  const { cwd, limitMs, signal, keep } = options
  const start = performance.now()
  const env = commandEnv(options.env ?? process.env)
  const hidden = secretValues(options.env ?? process.env)
  const tail = new Tail()
  const result = (code: number | null, stopped?: CommandResult['stopped']): CommandResult =>
    ({ code, ...(stopped ? { stopped } : {}), ms: Math.round(performance.now() - start), output: readable(tail.text(), keep, hidden) })
  const notStarted = (why: string): CommandResult => ({ ...result(null, 'start'), output: `The command could not be started: ${why}`.slice(0, keep) })

  if (signal?.aborted) return result(null, 'signal')
  if (!isFolder(cwd)) return notStarted('its folder does not exist.')
  let child: ChildProcess
  try {
    child = windows
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${command}"`], { cwd, env, windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn('/bin/sh', ['-c', WRAP, 'mango', command, options.mark ?? ''], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] })
  } catch (e) {
    return notStarted(words(e))
  }

  // What can happen next, whichever comes first.
  type End = 'closed' | 'failed' | 'time' | 'signal' | 'held'
  let code: number | null = null
  let failure = ''
  let exited = false
  let closed = false
  let tell: (end: End) => void = () => {}
  const first = new Promise<End>((resolve) => { tell = resolve })
  const timers: NodeJS.Timeout[] = []
  const after = (ms: number, end: End) => { timers.push(setTimeout(() => tell(end), ms)) }
  const shellEnded = (n: number) => {
    if (code !== null) return
    code = n
    after(waits.pipe, 'held')
  }
  const gone = new Promise<void>((resolve) => {
    child.on('close', () => { closed = true; tell('closed'); resolve() })
    child.on('error', (e) => { failure ||= words(e); tell('failed'); resolve() })
  })
  child.stdout?.on('data', (d: Buffer) => tail.add(d))
  child.stderr?.on('data', (d: Buffer) => tail.add(d))
  // Node may notice the end of the wrapper before it has read 3, when another process ends in the same moment. So that end counts only once
  // 3 is closed and no code came, because something killed the shell that says it, and then never as a success.
  let own: number | null = null
  let said = ''
  let saidAll = windows
  const unsaid = () => { if (own !== null && saidAll) shellEnded(windows ? own : own || 1) }
  child.stdio[3]?.on('data', (d: Buffer) => {
    said = (said + d.toString('latin1')).slice(0, 16)
    const n = /^(\d+)\n/.exec(said)
    if (n) shellEnded(Number(n[1]))
  })
  for (const event of ['end', 'close']) child.stdio[3]?.on(event, () => { saidAll = true; unsaid() })
  child.on('exit', (n, by) => {
    exited = true
    own = n ?? 128 + (by ? constants.signals[by] ?? 0 : 0)
    unsaid()
  })
  // The shell may be gone before the word reaches it: its end says so.
  child.stdio[3]?.on('error', () => {})
  if (child.pid) {
    try { await options.onStart?.({ group: child.pid, start: await startOf(child.pid) }) } catch (e) {
      await endTree(child.pid, 0, () => exited)
      for (const s of child.stdio) s?.destroy()
      throw e
    }
    if (!windows) (child.stdio[3] as Writable).write('go\n')
  }
  const abort = () => tell('signal')
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  after(limitMs, 'time')

  const end = await first
  for (const t of timers) clearTimeout(t)
  signal?.removeEventListener('abort', abort)
  if (!child.pid || end === 'failed') return notStarted(failure || 'the shell is missing.')

  // A result that is there stands, also when the limit or the signal came in the same moment.
  const stopped = code === null && (end === 'time' || end === 'signal') ? end : undefined
  if (stopped) await endTree(child.pid, waits.term, () => exited)
  // What it left running in the background goes with it. A server that made a group of its own was meant to stay.
  else if (!windows ? alive(-child.pid) : !closed) await endGroup(child.pid, Math.min(waits.term, 1000))
  await Promise.race([gone, pause(500)])
  for (const s of child.stdio) s?.destroy()
  child.unref()
  return stopped ? result(null, stopped) : result(code)
}

const words = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0]!.slice(0, 200)
const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref() })
function isFolder(path: string) {
  try { return statSync(path).isDirectory() } catch { return false }
}

/* ---------- ending it ---------- */

function alive(pid: number) {
  try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
}
function send(pid: number, signal: NodeJS.Signals) {
  try { process.kill(pid, signal) } catch { /* it ended by itself */ }
}
const waitFor = async (done: () => boolean, ms: number) => {
  const until = performance.now() + ms
  while (!done() && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 25))
}

/** Every process below `root`, with its group. Empty when `ps` is missing: the group is ended all the same. */
function below(root: number): Promise<Map<number, number>> {
  return new Promise((resolve) => {
    execFile('/bin/ps', ['-A', '-o', 'pid=,ppid=,pgid='], { timeout: 3000, maxBuffer: 8 * 1024 * 1024 }, (_error, out) => {
      const rows = String(out ?? '').split('\n').map(l => l.trim().split(/\s+/).map(Number)).filter(r => r.length === 3 && r.every(Number.isInteger))
      const children = new Map<number, number[][]>()
      for (const row of rows) children.set(row[1]!, [...children.get(row[1]!) ?? [], row])
      const found = new Map<number, number>()
      const look = [root]
      while (look.length) {
        for (const [pid, , group] of children.get(look.pop()!) ?? []) {
          if (pid! <= 1 || found.has(pid!)) continue
          found.set(pid!, group!)
          look.push(pid!)
        }
      }
      resolve(found)
    })
  })
}

const taskkill = (pid: number) => new Promise<void>((resolve) => {
  execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 10_000 }, () => resolve())
})

/**
 * When a process started, in words that no other with the same number has. Null: it has ended, or nobody can say. On Windows nothing
 * asks for it: the desktop's helper is in a job there, which ends everything with it (`lsp::tree`).
 */
export async function startOf(pid: number): Promise<string | null> {
  if (windows) return null
  if (process.platform === 'linux') {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'latin1')
      const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
      return f[0] === 'Z' ? null : `${readFileSync('/proc/sys/kernel/random/boot_id', 'latin1').trim()} ${f[19]}`
    } catch { return null }
  }
  return new Promise((resolve) => {
    execFile('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { timeout: 3000, env: { LC_ALL: 'C', TZ: 'UTC' } }, (_error, out) => resolve(String(out ?? '').trim() || null))
  })
}

/**
 * Ends a command whose driver was killed. True: it was still at work. Its shell lives as long as anything holds its output, and what is
 * left without the shell cannot be told from a stranger, so that is left alone.
 */
export async function endLeft(left: Partial<LeftBehind>): Promise<boolean> {
  const { group, start } = left
  if (windows || !Number.isInteger(group) || group! <= 1 || !start || await startOf(group!) !== start) return false
  await endTree(group!, 1000, () => true)
  return true
}

/** Ends a process and everything it started, also what made a group of its own: TERM, a while, KILL. */
export async function endTree(pid: number, termMs: number, exited: () => boolean) {
  if (windows) return taskkill(pid)
  // By its number as well: Git has no group of its own.
  const end = (signal: NodeJS.Signals) => { send(-pid, signal); if (!exited()) send(pid, signal) }
  // Read while the parents still lead to them.
  const before = await below(pid)
  const outside = [...before].filter(([, group]) => group !== pid)
  end('SIGTERM')
  for (const [p] of outside) send(p, 'SIGTERM')
  await waitFor(() => exited() && !alive(-pid) && !outside.some(([p]) => alive(p)), termMs)
  if (!alive(-pid) && !outside.some(([p]) => alive(p))) return
  const now = await below(pid)
  end('SIGKILL')
  for (const p of now.keys()) send(p, 'SIGKILL')
  // One whose parent has ended is not below any more. Its group tells it from a stranger with the same number.
  const groups = await groupsOf(outside.map(([p]) => p))
  for (const [p, group] of outside) if (groups.get(p) === group) send(p, 'SIGKILL')
}

/** Ends what is left in the command's own group. */
async function endGroup(pid: number, termMs: number) {
  if (windows) return taskkill(pid)
  send(-pid, 'SIGTERM')
  await waitFor(() => !alive(-pid), termMs)
  send(-pid, 'SIGKILL')
}

function groupsOf(pids: number[]): Promise<Map<number, number>> {
  if (!pids.length) return Promise.resolve(new Map())
  return new Promise((resolve) => {
    execFile('/bin/ps', ['-o', 'pid=,pgid=', '-p', pids.join(',')], { timeout: 3000 }, (_error, out) => {
      resolve(new Map(String(out ?? '').split('\n').map(l => l.trim().split(/\s+/).map(Number) as [number, number]).filter(r => r.length === 2)))
    })
  })
}

/* ---------- its environment ---------- */

/** Git's own variables that lead nowhere else: who the person is, and how Git reaches servers. */
const GIT_KEPT = /^GIT_(?:SSH|SSH_COMMAND|SSH_VARIANT|EXEC_PATH|CONFIG_GLOBAL|CONFIG_SYSTEM|CONFIG_NOSYSTEM|(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL)|SSL_\w+|PROXY_\w+|HTTP_\w+)$/i

/** Without what points Git at another repository, index or setting. */
export function withoutGit(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) if (v !== undefined && (!/^GIT_/i.test(k) || GIT_KEPT.test(k))) out[k] = v
  return out
}

function commandEnv(from: Record<string, string | undefined>): Record<string, string> {
  const env = withoutGit(from)
  // Provider keys are Mango's to keep, and a run's request is nobody else's business.
  const cleared = new Set([...CLEARED, 'CLAUDE_CODE_OAUTH_TOKEN'])
  for (const k of Object.keys(env)) if (cleared.has(k.toUpperCase()) || /^MANGO_/i.test(k)) delete env[k]
  return { ...env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0', TERM: 'dumb', GIT_TERMINAL_PROMPT: '0' }
}

/** What secrets of the environment look like in an output that prints them, longest first. */
function secretValues(env: Record<string, string | undefined>): string[] {
  return Object.entries(env)
    .filter(([k, v]) => v && v.length >= 8 && !/[/\\]/.test(v.slice(0, 2)) && /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)$/i.test(k))
    .map(([, v]) => v!)
    .sort((a, b) => b.length - a.length)
}

/* ---------- its output ---------- */

/** Bytes kept while it runs: enough that what is cut later was whole when the secrets were looked for. */
const TAIL = 128 * 1024

class Tail {
  private parts: Buffer[] = []
  private size = 0
  private cut = false
  add(part: Buffer) {
    this.parts.push(part)
    this.size += part.length
    if (this.size > 2 * TAIL || this.parts.length > 4096) this.shorten()
  }
  private shorten() {
    let all = Buffer.concat(this.parts)
    if (all.length > TAIL) {
      all = Buffer.from(all.subarray(all.length - TAIL))
      this.cut = true
    }
    this.parts = [all]
    this.size = all.length
  }
  text() {
    this.shorten()
    const text = this.parts[0]!.toString('utf8')
    // The first line lost its start, and with it perhaps the name of the secret it shows.
    return this.cut ? text.slice(text.indexOf('\n') + 1) : text
  }
}

/** The end of `text`, at most `keep` characters, from the start of a line where there is one. */
export function endOf(text: string, keep: number): string {
  if (text.length <= keep) return text
  const end = text.slice(text.length - keep)
  if (text[text.length - keep - 1] === '\n') return end
  const line = end.indexOf('\n')
  return line >= 0 && line < end.length - 1 ? end.slice(line + 1) : end.replace(/^[\udc00-\udfff]/, '')
}

/** A line longer than this is no message for anybody. */
const LINE = 3000

/** What a terminal shows of a line that was written over and over. */
function lastWritten(line: string) {
  const text = line.replace(/\r+$/, '')
  return text.slice(text.lastIndexOf('\r') + 1)
}

/** What a person or an agent can read of it: no colours, no control characters, one line per progress bar, no secrets. */
export function readable(raw: string, keep: number, hidden: string[] = []): string {
  let text = raw
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[P^_X][\s\S]*?(?:\x1b\\|$)|[\x1b\x9b]\[?[0-?]*[ -/]*[@-~]/g, '')
    .split('\n').map(lastWritten).join('\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u2060]/g, '')
    .replace(/\ufffd{2,}/g, '\ufffd')
  for (const value of hidden) text = text.replaceAll(value, '[credential]')
  text = text
    .replace(/-----BEGIN [\w -]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [\w -]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/g, '[credential]')
    // One that began before what was kept.
    .replace(/^[\s\S]*-----END [\w -]{0,40}PRIVATE KEY(?: BLOCK)?-----/, '[credential]')
    .trimEnd()
  const lines: string[] = []
  let size = 0
  for (const line of text.split('\n').reverse()) {
    if (size > keep) break
    const clean = withoutCredentials(line)
    lines.push(clean.length > LINE ? `${clean.slice(0, LINE)} …` : clean)
    size += lines.at(-1)!.length + 1
  }
  return endOf(lines.reverse().join('\n').replace(/^(?:[ \t]*\n)+/, ''), keep)
}

const NOUN = /\b(?:pass(?:word|wd|phrase|code)s?|pwd|pin|secrets?|tokens?|credentials?|creds|(?:api|access|private)[ -]?keys?|\p{L}{0,40}(?:passwort|kennwort|schlüssel)|пароль|токен|ключ)(?![\p{L}\d_])/giu

/**
 * `redactCredentials` line by line, because it is made for an agent's sentences: a word like "password" takes all that
 * follows it there, which would be the rest of a test report. Where such a word only stands in a sentence ("Unexpected token }",
 * "rejects a wrong password") it is hidden from the rules; where a value may follow it is not. Tokens that show by their
 * shape go in any case.
 */
function withoutCredentials(line: string): string {
  const text = line.replaceAll('<!--', '<\u2060!--').replace(NOUN, (word, at: number) => {
    const rest = line.slice(at + word.length)
    const valued = /[:=]\s*\S/.test(rest) || /^["'`]?\s+(?:is|was|to|ist|lautet)?\s*["'`]?(?=\S*\d)(?=\S*[a-z])\S{6,}/i.test(rest)
    return valued || /-$/.test(line.slice(0, at)) ? word : `${word[0]}\u2060${word.slice(1)}`
  })
  return redactCredentials(text).replaceAll('\u2060', '')
}
