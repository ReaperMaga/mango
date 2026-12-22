/**
 * The built coordinator (`src-tauri/resources/coordinator.mjs`) as the plain process an environment runs: HOME and
 * `--dir` in scratch folders, the handoff on stdin, and fake `claude` and `codex` executables first on PATH that speak
 * Claude Code's stream-json (no real CLI, no quota). Each fake asks this test for its reply over loopback HTTP, so the
 * team is the preview's (`utils/mockTeam.ts`) and a turn can be held open.
 *
 * On Windows the coordinator starts a CLI by name without a shell, which finds only `.exe` files: the fake is built into
 * `claude.exe` and `codex.exe` as a Node single executable (`node --build-sea`). Elsewhere it is a script with a shebang.
 *
 *   node --test tests/coordinatorBuilt.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Orchestration } from '../app/types/orchestration.ts'
import { newOrchestration, newPersona, resume, startRun } from '../app/utils/orchestration.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { control, handOver, readRun } from './runDrivers.ts'

const BUILT = fileURLToPath(new URL('../src-tauri/resources/coordinator.mjs', import.meta.url))

/** A CLI speaking Claude Code's stream-json; each reply comes from the test (MANGO_FAKE_PORT). CommonJS, one file. */
const FAKE = String.raw`
const http = require('node:http')
const out = o => process.stdout.write(JSON.stringify(o) + '\n')
const ask = body => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: Number(process.env.MANGO_FAKE_PORT), method: 'POST', path: '/turn' }, res => {
    let text = ''
    res.setEncoding('utf8')
    res.on('data', d => { text += d })
    res.on('end', () => resolve(text))
  })
  req.on('error', reject)
  req.end(JSON.stringify(body))
})
let buf = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', async d => {
  buf += d
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i)
    buf = buf.slice(i + 1)
    if (!line.trim()) continue
    const m = JSON.parse(line)
    if (m.type === 'control_request') { out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } }); continue }
    if (m.type !== 'user') continue
    out({ type: 'user', isReplay: true, message: m.message })
    out({ type: 'system', subtype: 'init', session_id: 'fake-' + process.pid })
    const c = m.message.content
    const prompt = typeof c === 'string' ? c : c.filter(b => b.type === 'text').map(b => b.text).join('\n')
    const text = await ask({ prompt, pid: process.pid })
    out({ type: 'assistant', message: { id: 'a-' + process.pid, content: [{ type: 'text', text }] } })
    out({ type: 'result', subtype: 'success', session_id: 'fake-' + process.pid, result: text })
  }
})
process.stdin.on('end', () => process.exit(0))
`

/** Fake `claude` and `codex` in a folder of their own; null where they cannot be made, with the reason. */
function fakes(dir: string): string | null {
  writeFileSync(join(dir, 'fake.cjs'), FAKE)
  if (process.platform !== 'win32') {
    for (const name of ['claude', 'codex']) {
      writeFileSync(join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'fake.cjs')}" "$@"\n`)
      chmodSync(join(dir, name), 0o755)
    }
    return null
  }
  writeFileSync(join(dir, 'sea.json'), JSON.stringify({ main: 'fake.cjs', output: 'claude.exe', disableExperimentalSEAWarning: true }))
  try {
    execFileSync(process.execPath, ['--build-sea', 'sea.json'], { cwd: dir, stdio: 'pipe', timeout: 60_000 })
  } catch (e) {
    return 'this Node cannot build a single executable (node --build-sea): ' + String((e as Error).message).slice(0, 200)
  }
  linkSync(join(dir, 'claude.exe'), join(dir, 'codex.exe'))
  return null
}

interface Team { server: Server; port: number; turns: { job: string; pid: number }[]; hold?: (job: string) => Promise<void> | undefined }
async function team(): Promise<Team> {
  const t: Team = { server: createServer(), port: 0, turns: [] }
  t.server.on('request', (req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', d => { body += d })
    req.on('end', async () => {
      const { prompt, pid } = JSON.parse(body) as { prompt: string; pid: number }
      const job = mockJobOf(prompt) ?? 'unknown'
      t.turns.push({ job, pid })
      await t.hold?.(job)
      res.end(twoPhases(job, mockTeamReply(prompt) ?? 'ok'))
    })
  })
  await new Promise<void>(r => t.server.listen(0, '127.0.0.1', r))
  t.port = (t.server.address() as { port: number }).port
  return t
}
/** The preview's plan cut to two phases, to keep each run short. */
function twoPhases(job: string, text: string) {
  if (job !== 'plan') return text
  return text.replace(/```mango-plan\n([\s\S]*?)\n```/, (_, json: string) => {
    const plan = JSON.parse(json)
    return '```mango-plan\n' + JSON.stringify({ ...plan, phases: plan.phases.slice(0, 2) }) + '\n```'
  })
}

function scratch(t: { after(f: () => void): void }) {
  const parent = mkdtempSync(join(tmpdir(), 'mango-built-'))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
  const home = join(parent, 'home')
  const dir = join(parent, 'shop')
  // The fakes are made once for the file (`setup`) and put first on PATH.
  const bin = setup().bin
  for (const d of [home, dir]) mkdirSync(d)
  // The coordinator takes only an absolute POSIX folder (its environments are Linux). On Windows, one without its drive
  // letter names the same folder on the current drive, which the scratch folder shares with the working directory.
  const posix = process.platform === 'win32' ? dir.replace(/^[A-Za-z]:/, '').replaceAll('\\', '/') : dir
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', windowsHide: true })
  git('init', '-q')
  writeFileSync(join(dir, 'README.md'), '# Shop\n')
  git('add', '--', 'README.md')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'chore: start the shop')
  return { home, dir: posix, bin }
}

function record(dir: string): Orchestration {
  const D = { agent: 'claude' as const, model: 'haiku', effort: 'low' }
  const o = newOrchestration(`env://@${dir}`, { ...D, mode: 'auto' }, 1000)
  o.title = 'Shop'
  o.goal = 'A small shop'
  o.personas[0]!.id = 'lead'
  o.personas.push({ ...newPersona('reviewer', D), id: 'r0', name: 'Reviewer' })
  o.settings.reviewRounds = 2
  o.settings.where = 'environment'
  startRun(o, 1000)
  return o
}

/** The coordinator as its environment starts it: detached, the handoff as the first line on stdin. */
function start(s: { home: string; dir: string; bin: string }, id: string, port: number) {
  const child = spawn(process.execPath, [BUILT, '--run', id, '--dir', s.dir, '--host', '@'], {
    cwd: s.home, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, HOME: s.home, USERPROFILE: s.home, PATH: s.bin + delimiter + (process.env.PATH ?? ''), MANGO_FAKE_PORT: String(port) },
  })
  let log = ''
  child.stdout!.on('data', d => { log += d })
  child.stderr!.on('data', d => { log += d })
  child.stdin!.end('{"v":1,"providers":{}}\n')
  const exit = new Promise<number | null>(r => child.on('exit', code => r(code)))
  return { child, exit, log: () => log }
}
const within = <T>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<never>((_, j) => setTimeout(() => j(new Error(what + ' took too long')), ms).unref())])

const setup = (() => {
  let made: { bin: string; skip: string | null } | undefined
  return () => {
    if (made) return made
    const bin = mkdtempSync(join(tmpdir(), 'mango-fakes-'))
    process.on('exit', () => { try { rmSync(bin, { recursive: true, force: true }) } catch { /* the OS cleans tmp */ } })
    made = { bin, skip: !existsSync(BUILT) ? 'the coordinator is not built (pnpm coordinator:build)' : fakes(bin) }
    return made
  }
})()
const skip = setup().skip ?? false

test('the built coordinator drives a run to the end with the fake CLIs', { skip, timeout: 30_000 }, async t => {
  const s = scratch(t)
  const team_ = await team()
  t.after(() => { team_.server.closeAllConnections(); team_.server.close() })
  const o = record(s.dir)
  handOver(s.home, o)
  const run = start(s, o.id, team_.port)
  const code = await within(run.exit, 25_000, 'the run')
  const saved = readRun(s.home, o.id)
  assert.equal(code, 0, run.log())
  assert.equal(saved.status, 'done', saved.note + '\n' + run.log())
  assert.equal(saved.phases.length, 2)
  assert.ok(saved.phases.every(p => p.status === 'done' && p.rounds.length === 2))
  assert.ok(team_.turns.some(x => x.job === 'wrap'))
  assert.equal(new Set(team_.turns.map(x => x.pid)).size, team_.turns.length, 'a new CLI process for every turn')
})

test('the built coordinator killed mid-turn, then started again, finishes without repeating finished turns', { skip, timeout: 30_000 }, async t => {
  const s = scratch(t)
  const team_ = await team()
  t.after(() => { team_.server.closeAllConnections(); team_.server.close() })
  const o = record(s.dir)
  handOver(s.home, o)
  // The first review is held: the process is killed while that turn is open.
  let reached!: () => void
  const atReview = new Promise<void>(r => { reached = r })
  team_.hold = job => job === 'review' ? (reached(), new Promise<void>(() => {})) : undefined
  const first = start(s, o.id, team_.port)
  await within(atReview, 20_000, 'the first review')
  const before = team_.turns.map(x => x.job)
  first.child.kill('SIGKILL')
  await within(first.exit, 10_000, 'the kill')
  const left = readRun(s.home, o.id)
  // A killed coordinator saves nothing more: the record says running, and every computer reads it paused (as Resume shows).
  assert.equal(left.status, 'paused')
  team_.hold = undefined
  resume(left)
  handOver(s.home, left)
  const second = start(s, o.id, team_.port)
  const code = await within(second.exit, 25_000, 'the second run')
  const saved = readRun(s.home, o.id)
  assert.equal(code, 0, second.log())
  assert.equal(saved.status, 'done', saved.note + '\n' + second.log())
  const after = team_.turns.slice(before.length).map(x => x.job)
  // Only the interrupted review is asked again; the plan and the build that finished are not.
  assert.deepEqual(before, ['plan', 'build', 'review'])
  assert.equal(after[0], 'review')
  assert.ok(!after.includes('plan'), after.join(','))
  assert.equal(after.filter(j => j === 'build').length, 1, 'only the second phase is built')
})

test('the built coordinator stops through the control file, mid-turn, and saves a truthful status', { skip, timeout: 30_000 }, async t => {
  const s = scratch(t)
  const team_ = await team()
  t.after(() => { team_.server.closeAllConnections(); team_.server.close() })
  const o = record(s.dir)
  handOver(s.home, o)
  let reached!: () => void
  const atBuild = new Promise<void>(r => { reached = r })
  team_.hold = job => job === 'build' ? (reached(), new Promise<void>(() => {})) : undefined
  const run = start(s, o.id, team_.port)
  await within(atBuild, 20_000, 'the build')
  control(s.home, o.id, 'stop')
  const code = await within(run.exit, 15_000, 'the stop')
  const saved = readRun(s.home, o.id)
  assert.equal(code, 0, run.log())
  // A stop is saved as paused with the reason `stopped` (no run status is "stopped"): Resume goes on from there.
  assert.equal(saved.status, 'paused', saved.note + '\n' + run.log())
  assert.equal(saved.noteCode?.code, 'stopped')
  assert.equal(team_.turns.filter(x => x.job === 'build').length, 1)
  assert.ok(!existsSync(join(s.home, '.local/share/mango/coordinator', o.id + '.owner')), 'the claim is released')
})
