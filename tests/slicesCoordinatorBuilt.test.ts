/**
 * The coordinator of a run of slices as the program an environment runs: built from the source into a scratch file, a plain
 * process with `HOME` and `--dir` in scratch folders, a real Git repository, real commands, and fake `claude`, `codex` and
 * `opencode` first on PATH that speak just enough of each protocol (no real CLI, no quota). Each fake asks this test over
 * loopback HTTP what to say and which files to write.
 *
 *   node --test tests/slicesCoordinatorBuilt.test.ts
 */
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AgentId } from '../app/types/chat.ts'
import type { SliceRun } from '../app/types/slices.ts'
import { startRun } from '../app/slices/apply.ts'
import { newRun } from '../app/slices/record.ts'
import { openSliceEnvelope, sliceEnvelope } from '../app/slices/shared.ts'
import { SharedFolders } from '../app/coordinator/shared.ts'
import { block, settings } from './slicesFakes.ts'

const BUILD = fileURLToPath(new URL('../scripts/build-coordinator.ts', import.meta.url))
const skip = process.platform !== 'linux' && 'the coordinator only runs on Linux'

/** `claude` (stream-json), `codex` (app-server) and `opencode` (acp). CommonJS, one file; the first argument is its name. */
const FAKE = String.raw`
const http = require('node:http')
const fs = require('node:fs')
const { spawn } = require('node:child_process')
const cli = process.argv[2]
const out = o => process.stdout.write(JSON.stringify(o) + '\n')
let stubborn = false
const start = (args) => spawn(process.execPath, [__filename, ...args], { detached: true, stdio: 'ignore', env: process.env }).unref()
if (process.argv.includes('--service') || cli === 'sleep') {
  // OpenCode's service with a command of somebody's in it, or a process an agent left.
  if (cli !== 'sleep') spawn(process.execPath, [__filename, 'sleep', 'in-service'], { stdio: 'ignore' })
  fs.appendFileSync(process.env.MANGO_FAKE_PIDS, JSON.stringify({ pid: process.pid, what: process.argv.slice(2).join(' '), tag: process.env.MANGO_RUN || null }) + '\n')
  setInterval(() => {}, 1000)
} else {
const ask = prompt => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: Number(process.env.MANGO_FAKE_PORT), method: 'POST' }, res => {
    let text = ''
    res.setEncoding('utf8')
    res.on('data', d => { text += d })
    res.on('end', () => {
      const a = JSON.parse(text)
      for (const [name, content] of Object.entries(a.files || {})) fs.writeFileSync(name, content)
      if (a.leave) start(['sleep', 'left-behind'])
      if (a.service) start(['opencode', 'serve', '--service'])
      setTimeout(() => resolve(a.text), a.leave || a.service ? 300 : 0)
    })
  })
  req.on('error', reject)
  req.end(JSON.stringify({ cli, prompt, cwd: process.cwd(), pid: process.pid }))
  stubborn = true
}).finally(() => { stubborn = false })
const id = 'fake-' + process.pid
const handlers = {
  async claude(m) {
    if (m.type === 'control_request') return out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } })
    if (m.type !== 'user') return
    out({ type: 'user', isReplay: true, message: m.message })
    out({ type: 'system', subtype: 'init', session_id: id })
    const c = m.message.content
    const text = await ask(typeof c === 'string' ? c : c.filter(b => b.type === 'text').map(b => b.text).join('\n'))
    out({ type: 'assistant', message: { id: 'a-' + id, content: [{ type: 'text', text }] } })
    out({ type: 'result', subtype: 'success', session_id: id, result: text })
  },
  async codex(m) {
    if (m.id === undefined || !m.method) return
    const answer = result => out({ id: m.id, result })
    if (m.method === 'account/read') return answer({ account: { type: 'chatgpt' }, requiresOpenaiAuth: true })
    if (m.method === 'config/read') return answer({ config: {} })
    if (m.method === 'thread/start' || m.method === 'thread/resume') return answer({ thread: { id: m.params.threadId || id }, model: 'gpt-5.5' })
    if (m.method === 'thread/backgroundTerminals/list') return answer({ data: [], nextCursor: null })
    if (m.method !== 'turn/start') return answer({})
    const { threadId } = m.params
    answer({ turn: { id: 'turn-1', status: 'inProgress' } })
    out({ method: 'turn/started', params: { threadId, turn: { id: 'turn-1' } } })
    const text = await ask(m.params.input.filter(i => i.type === 'text').map(i => i.text).join('\n'))
    out({ method: 'item/completed', params: { threadId, turnId: 'turn-1', item: { type: 'agentMessage', id: 'm-1', text } } })
    out({ method: 'turn/completed', params: { threadId, turn: { id: 'turn-1', status: 'completed' } } })
  },
  async opencode(m) {
    if (m.id === undefined) return
    const answer = result => out({ jsonrpc: '2.0', id: m.id, result })
    if (m.method === 'initialize') return answer({ agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } } })
    if (m.method === 'session/new') return answer({ sessionId: id, configOptions: [] })
    if (m.method !== 'session/prompt') return answer({ configOptions: [] })
    const text = await ask(m.params.prompt.map(b => b.text || '').join('\n'))
    out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: m.params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } })
    answer({ stopReason: 'end_turn' })
  },
}
let buf = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', d => {
  buf += d
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i)
    buf = buf.slice(i + 1)
    if (line.trim()) handlers[cli](JSON.parse(line)).catch(() => process.exit(1))
  }
})
// In the middle of its work it does not notice that nobody listens any more.
process.stdin.on('end', () => { if (!stubborn) process.exit(0) })
process.stdout.on('error', () => {})
}
`

let scratch = ''
let built = ''
before(() => {
  if (skip) return
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'mango-slices-built-')))
  built = join(scratch, 'coordinator.mjs')
  execFileSync(process.execPath, [BUILD, built], { stdio: 'pipe' })
  writeFileSync(join(scratch, 'fake.cjs'), FAKE)
  mkdirSync(join(scratch, 'bin'))
  for (const name of ['claude', 'codex', 'opencode']) {
    const file = join(scratch, 'bin', name)
    writeFileSync(file, `#!/bin/sh\nexec "${process.execPath}" "${join(scratch, 'fake.cjs')}" ${name} "$@"\n`)
    chmodSync(file, 0o755)
  }
})
after(() => { if (scratch) rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }) })

type Role = 'plan' | 'a' | 'b' | 'review' | 'last'
interface Turn { role: Role; cli: string; pid: number; cwd: string; prompt: string }
interface Answer { leave?: boolean; service?: boolean }

const PLAN = {
  title: 'Two files', summary: 'One after the other.', setup: null, project: [], questions: [],
  checks: [{ id: 'has-a', text: 'There is an a', command: 'test -f a.txt' }, { id: 'has-b', text: 'There is a b', command: 'test -f b.txt && test -f a.txt' }],
  slices: [{ id: 'a', title: 'Write a', brief: 'Write a.txt.', checks: ['has-a'], after: [] }, { id: 'b', title: 'Write b', brief: 'Write b.txt.', checks: ['has-b'], after: ['a'] }],
}

const living = (pid: number) => { try { return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, 'utf8')) } catch { return false } }
const until = async (what: () => boolean, why: () => string, ms = 20_000) => {
  for (const end = Date.now() + ms; !what(); await new Promise(resolve => setTimeout(resolve, 20))) if (Date.now() > end) assert.fail(why())
}

async function world(t: { after(f: () => void): void }, agents: { builder: AgentId; reviewer: AgentId }) {
  const root = mkdtempSync(join(scratch, 'run-'))
  const [home, dir, pidsFile] = [join(root, 'home'), join(root, 'shop'), join(root, 'pids')]
  mkdirSync(home)
  mkdirSync(dir)
  writeFileSync(pidsFile, '')
  const env = { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: join(root, 'none'), GIT_CONFIG_NOSYSTEM: '1', PATH: join(scratch, 'bin') + delimiter + process.env.PATH }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Ada')
  git('config', 'user.email', 'ada@example.com')
  writeFileSync(join(dir, 'README.md'), '# Shop\n')
  git('add', '-A')
  git('commit', '-qm', 'chore: start')

  const run = newRun({
    id: `o-${root.slice(-6).replace(/[^A-Za-z0-9]/g, 'x')}`, projectPath: `env://@${dir}`, goal: 'Two files',
    settings: settings({ builder: { agent: agents.builder, model: 'default', effort: null }, reviewer: { agent: agents.reviewer, model: 'default', effort: null } }),
  }, Date.now())
  assert.ok(startRun(run, Date.now()))
  const shared = new SharedFolders(home)
  assert.equal(shared.put('runs', run.id, 0, Date.now(), sliceEnvelope(JSON.stringify(run), true)), 'ok')

  const w = {
    dir, git, id: run.id,
    turns: [] as Turn[],
    hold: undefined as undefined | ((role: Role) => boolean),
    also: undefined as undefined | ((role: Role) => Answer),
    text: () => shared.read('runs', run.id)!.text,
    read: (): SliceRun => openSliceEnvelope(JSON.parse(w.text()))!.run,
    pids: () => readFileSync(pidsFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as { pid: number; what: string; tag: string | null }),
    start(port = 0) {
      const child = spawn(process.execPath, [built, '--run', run.id, '--dir', dir, '--host', '@'], {
        cwd: home, stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...env, MANGO_FAKE_PORT: String(port || (server.address() as { port: number }).port), MANGO_FAKE_PIDS: pidsFile, MANGO_RUN: `coord-${run.id}` },
      })
      let log = ''
      child.stdout.on('data', d => { log += d })
      child.stderr.on('data', d => { log += d })
      child.stdin.end('{"v":1,"providers":{}}\n')
      const exit = new Promise<number | null>(resolve => child.on('exit', resolve))
      t.after(() => { child.kill('SIGKILL') })
      return { child, exit, log: () => log }
    },
  }
  const server = createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', d => { body += d })
    req.on('end', () => {
      const { cli, prompt, cwd, pid } = JSON.parse(body) as { cli: string; prompt: string; cwd: string; pid: number }
      const kind = /```mango-(plan|slice|review|last)/.exec(prompt)?.[1]
      const role = (kind === 'slice' ? existsSync(join(cwd, 'a.txt')) ? 'b' : 'a' : kind) as Role
      w.turns.push({ role, cli, pid, cwd, prompt })
      if (w.hold?.(role)) return
      const text = role === 'plan' ? block('plan', PLAN) : role === 'review' ? block('review', { summary: 'It is right.', findings: [], earlier: [] })
        : role === 'last' ? block('last', { summary: 'All there.', checks: [], slices: [] }) : block('slice', { did: `Wrote ${role}.`, commit: `feat: write ${role}`, findings: [] })
      res.end(JSON.stringify({ text, files: role === 'a' || role === 'b' ? { [`${role}.txt`]: `${role}\n` } : {}, ...w.also?.(role) }))
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
    for (const { pid } of w.pids()) try { process.kill(pid, 'SIGKILL') } catch { /* gone */ }
  })
  return w
}
type World = Awaited<ReturnType<typeof world>>

function assertDone(w: World, log: string) {
  const run = w.read()
  assert.equal(run.status, 'done', `${JSON.stringify(run.rest)}\n${log}`)
  assert.match(w.text().slice(0, 100), /"driver":null/)
  assert.ok(run.checks.every(c => c.state === 'passed'))
  assert.deepEqual(w.git('log', '--format=%s', '--reverse').split('\n'), ['chore: start', 'feat: write a', 'feat: write b'])
  assert.equal(readFileSync(join(w.dir, 'b.txt'), 'utf8'), 'b\n')
  assert.equal(w.git('status', '--porcelain'), '')
  assert.equal(w.git('worktree', 'list').split('\n').length, 1, 'its copies are gone')
  assert.doesNotMatch(log, /```|It is right|Two files/)
}

describe('the built coordinator', { skip, concurrency: 5, timeout: 60_000 }, () => {
  test('from the plan to done, killed in the middle of a turn and started again', async (t) => {
    const w = await world(t, { builder: 'claude', reviewer: 'codex' })
    w.hold = role => role === 'b'
    const first = w.start()
    await until(() => w.turns.some(x => x.role === 'b'), first.log)
    const left = w.turns.find(x => x.role === 'b')!.pid
    await until(() => w.read().slices[1]?.state === 'building', first.log)
    first.child.kill('SIGKILL')
    await first.exit
    assert.equal(w.read().status, 'running')
    assert.ok(living(left), 'the agent goes on without its coordinator')
    w.hold = undefined
    const second = w.start()
    assert.equal(await second.exit, 0, second.log())
    assertDone(w, second.log())
    assert.ok(!living(left), 'the agent that was left is ended before another works in its copy')
    assert.deepEqual(w.turns.map(x => x.role), ['plan', 'a', 'review', 'b', 'b', 'review', 'last'])
    assert.deepEqual([...new Set(w.turns.filter(x => x.role === 'review').map(x => x.cli))], ['codex'])
  })

  test('the review rules in the project folder reach its agents, as they are at that moment', async (t) => {
    const w = await world(t, { builder: 'claude', reviewer: 'codex' })
    writeFileSync(join(w.dir, 'REVIEW.md'), '- Never blue\n')
    w.also = (role) => {
      if (role === 'review') writeFileSync(join(w.dir, 'REVIEW.md'), '- Never green\n')
      return {}
    }
    const c = w.start()
    assert.equal(await c.exit, 0, c.log())
    assert.equal(w.read().status, 'done', c.log())
    const said = w.turns.map(x => [x.role, /> - (Never \w+)/.exec(x.prompt)?.[1]])
    assert.deepEqual(said, [['plan', undefined], ['a', 'Never blue'], ['review', 'Never blue'], ['b', 'Never green'], ['review', 'Never green'], ['last', 'Never green']])
    assert.equal(w.git('status', '--porcelain'), '?? REVIEW.md', 'it is the person\'s, and nobody committed it')
    assert.doesNotMatch(c.log(), /Never/)
  })

  test('nobody reads its log', async (t) => {
    const w = await world(t, { builder: 'claude', reviewer: 'claude' })
    const c = w.start()
    c.child.stdout.destroy()
    c.child.stderr.destroy()
    assert.equal(await c.exit, 0)
    assertDone(w, '')
  })

  test('SIGTERM in a turn saves a run that says it is paused, and ends the agent', async (t) => {
    const w = await world(t, { builder: 'claude', reviewer: 'claude' })
    w.hold = role => role === 'a'
    const c = w.start()
    await until(() => w.turns.some(x => x.role === 'a'), c.log)
    const at = Date.now()
    c.child.kill('SIGTERM')
    assert.equal(await c.exit, 0, c.log())
    assert.ok(Date.now() - at < 9000, `${Date.now() - at} ms`)
    assert.deepEqual([w.read().status, w.read().rest?.reason], ['paused', 'gone'])
    assert.ok(!living(w.turns.at(-1)!.pid))
  })

  for (const builder of ['opencode', 'claude'] as const) {
    test(`OpenCode’s service that ${builder} started lives on, and what else an agent left does not`, async (t) => {
      const w = await world(t, { builder, reviewer: 'claude' })
      w.also = role => role === 'a' ? { service: true } : role === 'review' ? { leave: true } : {}
      const c = w.start()
      assert.equal(await c.exit, 0, c.log())
      assertDone(w, c.log())
      const of = (what: string) => w.pids().filter(x => x.what === what)
      const service = of('opencode serve --service')
      assert.equal(service.length, 1)
      assert.ok(service.concat(of('sleep in-service')).every(x => living(x.pid)), 'the person’s own chats go on')
      assert.equal(of('sleep in-service').length, 1)
      assert.ok(of('sleep left-behind').length > 0 && of('sleep left-behind').every(x => !living(x.pid)))
      // The backend ends whatever has the run's tag.
      if (builder === 'opencode') assert.equal(service[0]!.tag, null)
    })
  }
})
