/**
 * A remote project's chat as its environment runs it, for real: the built runner (`src-tauri/resources/chat-runner.mjs`)
 * under the backend's own scripts (`RUN_SCRIPT` in agent_proc.rs, `src-tauri/resources/chat-run/*.sh`), followed by
 * `agents/relay.ts`. HOME is a scratch folder and `claude` a fake first on PATH, so nothing is spent. What matters: the
 * turn goes on with nobody connected, and whoever comes back reads all of it, each line once.
 *
 *   node --test tests/chatRunnerBuilt.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AgentEvent, AgentTransport, SpawnHandlers } from '../app/agents/types.ts'
import { relayRun, type RelayCursor, type RelayRun } from '../app/agents/relay.ts'

const at = (path: string) => fileURLToPath(new URL(`../src-tauri/${path}`, import.meta.url))
const sh = (name: string) => readFileSync(at(`resources/chat-run/${name}.sh`), 'utf8')
const RUST = readFileSync(at('src/agent_proc.rs'), 'utf8')
const script = (name: string) => RUST.match(new RegExp(`${name}: &str = r#"([\\s\\S]*?)"#`))![1]!
const RUN = script('RUN_SCRIPT')
const STOP = script('STOP_SCRIPT')

/**
 * Speaks Claude Code's stream-json. The prompt says what to do, a word at a time: `say:x` replies, `until:x` waits for
 * the test to say `go(x)` (never for a time: a busy machine would make that a race),
 * `ask:x` asks to run a command and says what came back.
 */
const FAKE = String.raw`
const out = o => process.stdout.write(JSON.stringify(o) + '\n')
const waiting = new Map()
let n = 0
const say = text => out({ type: 'assistant', message: { id: 'a-' + ++n, content: [{ type: 'text', text }] } })
async function turn(m) {
  out({ type: 'user', isReplay: true, message: m.message })
  out({ type: 'system', subtype: 'init', session_id: 'fake-1' })
  const c = m.message.content
  const prompt = typeof c === 'string' ? c : c.filter(b => b.type === 'text').map(b => b.text).join('\n')
  for (const word of prompt.split(/\s+/)) {
    const [what, arg] = word.split(':')
    if (what === 'say') say(arg)
    if (what === 'until') while (!require('node:fs').existsSync('go-' + arg)) await new Promise(r => setTimeout(r, 50))
    if (what === 'ask') {
      const id = 'req-' + ++n
      const got = new Promise(r => waiting.set(id, r))
      out({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'Bash', tool_use_id: 'tool-' + n, input: { command: arg || 'rm x' } } })
      say('answer=' + (await got).behavior)
    }
  }
  out({ type: 'result', subtype: 'success', session_id: 'fake-1', result: 'ok' })
}
let buf = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', d => {
  buf += d
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i)
    buf = buf.slice(i + 1)
    if (!line.trim()) continue
    const m = JSON.parse(line)
    if (m.type === 'control_response') { waiting.get(m.response.request_id)?.(m.response.response); continue }
    if (m.type === 'control_request') { out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } }); if (m.request.subtype === 'interrupt') out({ type: 'result', subtype: 'success', session_id: 'fake-1', result: '' }); continue }
    if (m.type === 'user') turn(m)
  }
})
process.stdin.on('end', () => process.exit(0))
`

// The relay lets go of a connection some time after the end: nothing here waits for that.
const timeout = globalThis.setTimeout
globalThis.setTimeout = ((f: () => void, ms?: number, ...a: unknown[]) => {
  const t = timeout(f, ms, ...a as [])
  if ((ms ?? 0) >= 8000) t.unref()
  return t
}) as typeof setTimeout

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(what: string, is: () => boolean, ms = 40_000) {
  const end = Date.now() + ms
  while (!is()) {
    if (Date.now() > end) throw new Error(`Never came: ${what}`)
    await wait(25)
  }
}

/** The stop script finds a run by its id among all the machine's processes: another copy of this test has other ids. */
const id = (n: string) => `r-${process.pid}-${n}`

interface Place { home: string; go(what: string): void; env: NodeJS.ProcessEnv; runs(id: string): string; close(): void }

function place(): Place {
  const home = mkdtempSync(join(tmpdir(), 'mango-chat-run-'))
  const bin = join(home, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'fake.cjs'), FAKE)
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, 'fake.cjs')}"\n`)
  chmodSync(join(bin, 'claude'), 0o755)
  // Observe the sleep lock without affecting the machine running the tests.
  writeFileSync(join(bin, 'systemd-inhibit'), `#!/bin/sh
echo "$@" >> "$HOME/locks"
if [ -f "$HOME/deny-sleep" ] && [ "$2" = "--what=sleep" ]; then exit 1; fi
cat >/dev/null
echo released >> "$HOME/locks"
`, { mode: 0o755 })
  const share = join(home, '.local/share/mango/chat')
  mkdirSync(share, { recursive: true })
  copyFileSync(at('resources/chat-runner.mjs'), join(share, 'runner-test.mjs'))
  const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` }
  const ids = new Set<string>()
  return {
    home, env,
    go: what => writeFileSync(join(home, `go-${what}`), ''),
    runs(id) { ids.add(id); return join(home, '.cache/mango/runs', id) },
    close() {
      for (const id of ids) spawnSync('sh', ['-c', STOP, 'mango-stop', id], { env })
      rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    },
  }
}

/** A device's connection: the run script as a child, its streams cut after `mango-run:attached` as the backend does. */
function connect(p: Place, id: string, how: { out: number } | 'start', h: SpawnHandlers): AgentTransport & { drop(): void } {
  const program = ['sh', '-c', sh('node') + sh('launch'), 'mango-chat', 'test']
  const args = how === 'start' ? ['start', id, ...program] : ['attach', id, String(how.out), '0']
  const child: ChildProcess = spawn('sh', ['-c', RUN, 'mango-run', ...args], { env: { ...p.env, MANGO_RUN: id }, detached: true, stdio: 'pipe' })
  let dropped = false
  const lines = (s: NodeJS.ReadableStream, take: (line: string) => void) => {
    let rest = '', open = false
    s.setEncoding('utf8')
    s.on('data', (d) => {
      const pieces = (rest + d).split('\n')
      rest = pieces.pop()!
      for (const l of pieces) {
        if (dropped) return
        if (!open) open = l === 'mango-run:attached'
        else take(l)
      }
    })
  }
  lines(child.stdout!, h.onLine)
  lines(child.stderr!, (l) => { if (l.startsWith('mango-run:exit ')) h.onExit?.(Number(l.slice(15))); else h.onStderr?.(l) })
  child.stdin!.on('error', () => {})
  return {
    write: async (line) => { child.stdin!.write(`${line}\n`) },
    closeStdin: async () => {},
    kill: async () => {},
    // As when the computer loses power: the connection's processes are gone, nothing is said.
    drop() { dropped = true; try { process.kill(-child.pid!, 'SIGKILL') } catch { /* gone */ } },
  }
}

interface Follower { events: AgentEvent[]; lines: number[]; cursor: RelayCursor; run: RelayRun; taken: boolean; settled: string[]; drop(): void; text(): string; ended(): boolean }

function follow(p: Place, id: string, device: string, from: { prompt: string; mode?: 'ask' | 'auto'; allow?: string } | RelayCursor): Follower {
  let link: ReturnType<typeof connect> | null = null
  const begins = 'prompt' in from
  const f = { events: [], lines: [], cursor: begins ? { seen: 0, at: 0 } : { ...from }, taken: false, settled: [] } as unknown as Follower
  f.run = relayRun({
    device,
    cursor: f.cursor,
    ...(begins ? { begin: {
      agent: 'claude' as const,
      options: { prompt: from.prompt, cwd: p.home, mode: from.mode ?? 'ask', model: 'default', effort: 'default' } as never,
      rules: { project: from.allow ? [{ id: 'r', action: 'allow', kind: 'command', pattern: from.allow }] : [], global: [] } as never,
    } } : {}),
    async open(h) {
      link = connect(p, id, begins ? 'start' : { out: from.at }, h)
      if (begins) await link.write('{"v":1,"providers":{}}')
      return link
    },
    detach: () => link?.drop(),
    stop: async () => { spawnSync('sh', ['-c', STOP, 'mango-stop', id], { env: p.env }) },
    onCursor: (c) => { f.cursor = c },
    onSteerReady() {},
    onSteered() {},
    onSettled: (a, allow) => { f.settled.push(`${a}:${allow}`) },
    stillMine: async () => readFileSync(join(p.runs(id), 'by'), 'utf8').trim() === device,
    onTaken: () => { f.taken = true },
    saved: async () => {},
    emit: (e, i) => { f.events.push(e); f.lines.push(i) },
  })
  f.drop = () => { f.run.leave(); link?.drop() }
  f.text = () => f.events.map(e => (e.type === 'text-delta' ? e.text : e.type === 'text' ? (e as { text: string }).text : '')).join(' ')
  f.ended = () => f.events.some(e => e.type === 'turn-end')
  return f
}
const endOf = (f: Follower) => f.events.find(e => e.type === 'turn-end') as Extract<AgentEvent, { type: 'turn-end' }>
const claim = (p: Place, id: string, device: string, force = false) =>
  spawnSync('sh', ['-c', sh('claim'), 'mango-claim', id, device, force ? 'yes' : 'no'], { env: p.env, encoding: 'utf8' }).stdout.trim()

const opts = { skip: process.platform !== 'linux' && 'the scripts run in Linux environments', concurrency: true, timeout: 120_000 }

test('a chat\'s turn in its environment', opts, async (t) => {
  await Promise.all([
    t.test('goes on with nobody connected, and its end is read later, each line once', async () => {
      const p = place()
      try {
        const dir = p.runs(id('1'))
        const first = follow(p, id('1'), 'c-1', { prompt: 'say:one until:left say:zwei-ü-🥭 say:three' })
        await until('the first words', () => first.text().includes('one'))
        first.drop()
        const locks = join(p.home, 'locks')
        await until('sleep inhibited while disconnected', () => existsSync(locks) && readFileSync(locks, 'utf8').includes('--what=sleep'))
        assert.ok(!readFileSync(locks, 'utf8').includes('released'))
        p.go('left')
        await until('the end without us', () => readFileSync(join(dir, 'out'), 'utf8').includes('turn-end'))
        await until('sleep allowed again', () => readFileSync(locks, 'utf8').includes('released'))
        assert.ok(existsSync(join(dir, 'keep')), 'nobody read the end yet')
        assert.equal(claim(p, id('1'), 'c-1'), 'mine')
        const second = follow(p, id('1'), 'c-1', first.cursor)
        await until('the end', () => second.ended())
        assert.equal(endOf(second).status, 'done')
        assert.ok(second.text().includes('zwei-ü-🥭') && second.text().includes('three') && !second.text().includes('one'), second.text())
        assert.ok(!first.text().includes('three'))
        const all = [...first.lines, ...second.lines]
        assert.equal(new Set(all).size, all.length, 'no line twice')
        // The bytes counted by the relay are the file's.
        const bytes = readFileSync(join(dir, 'out'))
        assert.equal(bytes[second.cursor.at - 1], 10)
      } finally { p.close() }
    }),

    t.test('a waiting chat only releases its own lock while a second chat keeps running', async () => {
      const p = place()
      try {
        const locks = join(p.home, 'locks')
        const count = (word: string) => existsSync(locks) ? readFileSync(locks, 'utf8').split(word).length - 1 : 0
        p.runs(id('working'))
        p.runs(id('waiting'))
        const working = follow(p, id('working'), 'c-1', { prompt: 'say:busy until:done say:finished' })
        const waiting = follow(p, id('waiting'), 'c-1', { prompt: 'ask' })
        await until('one chat waiting', () => waiting.events.some(e => e.type === 'approval') && working.text().includes('busy') && count('released') === 1)
        assert.equal(count('--what=sleep'), 2)
        p.go('done')
        await until('last active chat finished', () => working.ended() && count('released') === 2)
        assert.ok(!waiting.ended())
        waiting.drop()
      } finally { p.close() }
    }),

    t.test('waits for an approval while nobody is there, and takes the answer from another device', async () => {
      const p = place()
      try {
        p.runs(id('2'))
        const desktop = follow(p, id('2'), 'c-1', { prompt: 'say:one ask' })
        await until('the approval', () => desktop.events.some(e => e.type === 'approval'))
        const locks = join(p.home, 'locks')
        await until('sleep allowed while waiting for approval', () => existsSync(locks) && readFileSync(locks, 'utf8').includes('released'))
        // Both are connected: the phone may not take it unasked, and the desktop lets go when it does.
        assert.equal(claim(p, id('2'), 'phone'), 'held')
        assert.equal(claim(p, id('2'), 'phone', true), 'mine')
        await until('the desktop letting go', () => desktop.taken)
        assert.ok(!desktop.ended(), 'taken is no end')
        const phone = follow(p, id('2'), 'phone', desktop.cursor)
        await until('the approval, said again', () => phone.events.some(e => e.type === 'approval'))
        const ask = phone.events.find(e => e.type === 'approval') as { id: string }
        phone.run.respondApproval(ask.id, true)
        await until('the end', () => phone.ended())
        assert.ok(phone.text().includes('answer=allow'), phone.text())
        assert.deepEqual(phone.settled, [`${ask.id}:true`])
        await until('the run folder being free to go', () => !existsSync(join(p.runs(id('2')), 'keep')))
        assert.equal(claim(p, id('2'), 'c-1'), 'held', 'the phone has just read the end')
      } finally { p.close() }
    }),

    t.test('does what the rules allow by itself, and nothing more', async () => {
      const p = place()
      try {
        const out = () => readFileSync(join(p.runs(id('7')), 'out'), 'utf8')
        writeFileSync(join(p.home, 'deny-sleep'), '')
        const f = follow(p, id('7'), 'c-1', { prompt: 'say:one until:left ask:date ask:whoami', allow: 'date' })
        await until('the first words', () => f.text().includes('one'))
        f.drop()
        const locks = join(p.home, 'locks')
        await until('idle lock when sleep was denied', () => existsSync(locks) && readFileSync(locks, 'utf8').includes('--what=idle'))
        assert.ok(!readFileSync(locks, 'utf8').includes('released'))
        p.go('left')
        await until('the second question', () => out().includes('whoami'))
        assert.ok(out().includes('answer=allow'))
        await wait(700)
        assert.ok(!out().includes('turn-end'), 'what no rule allows waits for the person')
        assert.equal(claim(p, id('7'), 'c-1'), 'mine')
        const again = follow(p, id('7'), 'c-1', f.cursor)
        await until('both', () => again.events.filter(e => e.type === 'approval').length >= 2)
        const asks = again.events.filter(e => e.type === 'approval') as Extract<AgentEvent, { type: 'approval' }>[]
        assert.equal(asks[0]!.decided?.action, 'allow')
        assert.equal(asks[1]!.decided, undefined)
        again.run.respondApproval(asks[1]!.id, false)
        await until('the end', () => again.ended())
        assert.ok(again.text().includes('answer=deny'))
      } finally { p.close() }
    }),

    t.test('ends when the person stops it', async () => {
      const p = place()
      try {
        const dir = p.runs(id('3'))
        const f = follow(p, id('3'), 'c-1', { prompt: 'say:one until:never say:never' })
        await until('the first words', () => f.text().includes('one'))
        f.run.interrupt()
        await until('the end', () => f.ended())
        assert.equal(endOf(f).status, 'stopped')
        await until('its processes being gone', () => existsSync(join(dir, 'code')))
      } finally { p.close() }
    }),

    t.test('says so when its processes were ended from outside, and when it is gone', async () => {
      const p = place()
      try {
        p.runs(id('4'))
        const f = follow(p, id('4'), 'c-1', { prompt: 'say:one until:never' })
        await until('the first words', () => f.text().includes('one'))
        f.drop()
        spawnSync('sh', ['-c', STOP, 'mango-stop', id('4')], { env: p.env })
        assert.equal(claim(p, id('4'), 'c-1'), 'mine')
        const again = follow(p, id('4'), 'c-1', f.cursor)
        await until('the end', () => again.ended())
        assert.equal(endOf(again).status, 'stopped')
        assert.equal(claim(p, id('none'), 'c-1'), 'gone')
      } finally { p.close() }
    }),

    t.test('is told apart from another program after its environment restarted', async () => {
      const p = place()
      try {
        // As a restart leaves it: a folder without an end, whose process id is now some other program's.
        const dir = p.runs(id('5'))
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'out'), '{"i":1,"by":"c-1"}\n')
        writeFileSync(join(dir, 'err'), '')
        writeFileSync(join(dir, 'pid'), `${process.pid}\n`)
        assert.equal(spawnSync('mkfifo', [join(dir, 'in')]).status, 0)
        assert.equal(claim(p, id('5'), 'c-1'), 'mine')
        const f = follow(p, id('5'), 'c-1', { seen: 0, at: 0 })
        await until('the end', () => f.ended())
        assert.equal(endOf(f).status, 'error')
      } finally { p.close() }
    }),
  ])
})

test('nothing of a provider\'s key is left in the run\'s folder', opts, async () => {
  const p = place()
  try {
    const dir = p.runs(id('6'))
    const link = connect(p, id('6'), 'start', { onLine() {} })
    await link.write('{"v":1,"providers":{"deepseek":{"env":{"ANTHROPIC_AUTH_TOKEN":"sk-very-secret"},"settings":{}}}}')
    await until('the run', () => existsSync(join(dir, 'pid')))
    await wait(1500)
    link.drop()
    for (const name of readdirSync(dir)) if (name !== 'in') assert.ok(!readFileSync(join(dir, name), 'utf8').includes('sk-very-secret'), name)
  } finally { p.close() }
})
