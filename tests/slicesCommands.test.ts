/**
 * Running one command of the project (`app/coordinator/commands.ts`): its limit, its tree of processes and its output.
 *
 *   node --test tests/slicesCommands.test.ts
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { endLeft, endOf, readable, runCommand, startOf, type CommandOptions } from '../app/coordinator/commands.ts'

const waits = { term: 400, pipe: 100 }
const run = (command: string, o: Partial<CommandOptions> = {}) => runCommand(command, { cwd: tmpdir(), limitMs: 20_000, keep: 6000, ...o }, waits)
const running = (pid: number) => {
  // One that ended but was not collected yet counts as gone.
  try { return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, 'latin1')) } catch { /* no /proc, or no such process */ }
  try { process.kill(pid, 0); return process.platform !== 'linux' } catch { return false }
}
const gone = async (pids: number[]) => {
  for (let i = 0; i < 100 && pids.some(running); i++) await new Promise(r => setTimeout(r, 10))
  assert.deepEqual(pids.filter(running), [])
}
const pids = (output: string) => {
  const found = output.split('\n').filter(l => /^\d+$/.test(l)).map(Number)
  assert.ok(found.length, output)
  return found
}

describe('a command', { concurrency: 6, timeout: 30_000, skip: process.platform === 'win32' }, () => {
  test('its exit code and both outputs in order', async () => {
    const r = await run('echo a; echo b >&2; echo c; echo d > /dev/stderr; exit 3')
    assert.deepEqual([r.code, r.stopped, r.output], [3, undefined, 'a\nb\nc\nd'])
    assert.equal((await run('true')).code, 0)
    assert.equal((await run('kill -9 $$')).code, 137)
    assert.equal((await run('no-such-command-here')).code, 127)
    assert.equal((await run('if then')).code, 2)
    assert.equal((await run('cat')).output, '')
  })

  test('it never passes when the shell that says its exit code was killed', async () => {
    assert.deepEqual([(await run('echo a; kill -9 $PPID')).code, (await run('kill -9 0')).code], [1, 137])
  })

  test('its environment: no colours, no prompts, no keys, no other repository', async () => {
    const r = await run('env', { env: { PATH: process.env.PATH, KEEP: 'yes', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 'k', CLAUDE_CODE_OAUTH_TOKEN: 'k', MANGO_SLICES_REQUEST: '{}', GIT_DIR: '/x', GIT_INDEX_FILE: '/x', GIT_AUTHOR_NAME: 'Ada' } })
    const env = r.output.split('\n')
    for (const line of ['CI=1', 'NO_COLOR=1', 'FORCE_COLOR=0', 'TERM=dumb', 'GIT_TERMINAL_PROMPT=0', 'KEEP=yes', 'GIT_AUTHOR_NAME=Ada']) assert.ok(env.includes(line), line)
    assert.doesNotMatch(r.output, /ANTHROPIC|CLAUDE|MANGO|GIT_DIR|GIT_INDEX/)
  })

  test('it begins only after its group was written down', async () => {
    const seen: unknown[] = []
    const r = await run('echo ran', { onStart: async (left) => { seen.push(left.start === await startOf(left.group)); await new Promise(r => setTimeout(r, 50)) } })
    assert.deepEqual([r.output, r.code, seen], ['ran', 0, [true]])
    let group = 0
    await assert.rejects(run('echo ran', { onStart: async (left) => { group = left.group; throw new Error('disk full') } }), /disk full/)
    await gone([group])
  })

  test('one that was left behind is ended by its group and start, and no other', async () => {
    let left = { group: 0, start: null as string | null }
    const going = run('sleep 20', { onStart: async (l) => { left = l } })
    while (!left.group) await new Promise(r => setTimeout(r, 5))
    assert.equal(await endLeft({ ...left, start: 'another' }), false)
    assert.equal(await endLeft({ group: left.group }), false)
    assert.equal(await endLeft(left), true)
    await going
    assert.equal(await endLeft(left), false)
  })

  test('at its limit the whole tree ends, also what ignores TERM or made a group of its own', async () => {
    const own = process.platform === 'linux' ? 'setsid sleep 60 & echo $!; ' : ''
    const r = await run(`${own}(trap '' TERM; echo $$; sleep 60) & echo $!; sh -c 'sleep 60 & echo $!; wait' & wait`, { limitMs: 300 })
    assert.deepEqual([r.code, r.stopped], [null, 'time'])
    assert.ok(r.ms >= 300 && r.ms < 5000)
    await gone(pids(r.output))
  })

  test('its last words after TERM are kept', async () => {
    assert.equal((await run('trap "echo bye; exit" TERM; echo hi; sleep 60 & wait', { limitMs: 200 })).output, 'hi\nbye')
  })

  test('the signal ends it, before or while it runs', async () => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 200)
    const r = await run('sleep 60 & echo $!; wait', { signal: stop.signal })
    assert.deepEqual([r.code, r.stopped], [null, 'signal'])
    await gone(pids(r.output))
    assert.equal((await run('echo no', { signal: stop.signal })).output, '')
  })

  test('a child in the background neither holds it up nor stays', async () => {
    const holding = await run('sleep 60 & echo $!; exit 5')
    assert.equal(holding.code, 5)
    assert.ok(holding.ms < 5000)
    const silent = await run('sleep 60 >/dev/null 2>&1 & echo $!')
    assert.equal(silent.code, 0)
    await gone([...pids(holding.output), ...pids(silent.output)])
  })

  test('output without end, and what is no text', async () => {
    const endless = await run('yes "a line"', { limitMs: 300, keep: 100 })
    assert.equal(endless.stopped, 'time')
    assert.match(endless.output, /^a line(\na line)+$/)
    const binary = await run('head -c 400000 /dev/urandom', { keep: 500 })
    assert.ok(binary.output.length <= 500)
    assert.doesNotMatch(binary.output, /[\x00-\x08\x0b-\x1f\x7f]/)
  })

  test('one that cannot be started says why', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'mango-cmd-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    assert.equal((await run('basename "$PWD"', { cwd: dir })).code, 0)
    for (const r of [await run('echo a\0b'), await run('echo', { cwd: join(dir, 'gone') })]) {
      assert.deepEqual([r.code, r.stopped], [null, 'start'])
      assert.match(r.output, /could not be started/)
    }
  })

  test('secrets it prints are gone before anything is cut', async () => {
    const r = await run('echo "key is $DEPLOY_KEY"; echo "password: hunter2"; echo done', { env: { PATH: process.env.PATH, DEPLOY_KEY: 'zebra-crossing' }, keep: 60 })
    assert.doesNotMatch(r.output, /zebra|hunter2/)
    assert.match(r.output, /done$/)
  })
})

// Not beside the others: it holds everything up.
test('its exit code counts, also when its end is noticed before the code is read', { skip: process.platform !== 'linux' }, async () => {
  const sleep = new Int32Array(new SharedArrayBuffer(4))
  const until = (done: () => boolean) => { for (let i = 0; i < 600 && !done(); i++) Atomics.wait(sleep, 0, 0, 5) }
  for (let i = 0; i < 3; i++) {
    let group = 0
    const going = run('sleep 0.1; exit 4', { onStart: async (left) => { group = left.group } })
    while (!group) await new Promise(r => setTimeout(r, 1))
    await new Promise(r => setTimeout(r, 20))
    // Node asks for the end of all its processes at once. Another one's end is waiting, and its output takes until this one has ended too.
    const other = spawn('/bin/sh', ['-c', 'echo x'], { stdio: ['ignore', 'pipe', 'ignore'] })
    other.stdout.on('data', () => until(() => !running(group)))
    until(() => !running(other.pid!))
    assert.equal((await going).code, 4)
  }
})

describe('what is shown of an output', () => {
  test('colours, control characters and progress bars', () => {
    assert.equal(readable('\x1b[31mred\x1b[0m \x1b]8;;http://x\x07link\x1b]8;;\x07\x07\n', 100), 'red link')
    assert.equal(readable('10%\r50%\r100%\r\nnext\n', 100), '100%\nnext')
    assert.equal(readable('50%\r100%', 100), '100%')
  })

  test('credentials go, sentences that only name them stay', () => {
    for (const line of ['SyntaxError: Unexpected token \'}\' in JSON at position 5', '✖ rejects a wrong password (3ms)', 'FAIL auth.test.ts > signs in with a password > returns 200', 'an open <!-- comment']) {
      assert.equal(readable(`${line}\nExpected 5`, 600), `${line}\nExpected 5`)
    }
    const shown = readable([
      'password: hunter2', 'API_TOKEN=abcdef', 'Authorization: Bearer abc123def456', 'the token ghp_abcdefghijklmnopqrstuvwxyz0123',
      'postgres://user:hunter2@host/db', '-----BEGIN PRIVATE KEY-----', 'MIIabc', '-----END PRIVATE KEY-----', 'the end',
    ].join('\n'), 6000)
    assert.doesNotMatch(shown, /hunter2|abcdef|abc123|ghp_|MIIabc/)
    assert.match(shown, /the end$/)
    // The start of the key was cut off already.
    assert.equal(readable('MIIabc\nMIIdef\n-----END RSA PRIVATE KEY-----\nok', 600), '[credential]\nok')
  })

  test('the end of it, from the start of a line', () => {
    assert.equal(endOf('one\ntwo\nthree', 9), 'two\nthree')
    assert.equal(endOf('one\ntwo\nthree', 8), 'three')
    assert.equal(endOf('one\ntwo\nthree', 3), 'ree')
    assert.equal(endOf('short', 9), 'short')
    // Not a scan for each of its characters: this once took half a minute.
    const start = performance.now()
    for (const long of ['x', 'a.b-c_', '"a', 'token ', '\x1b[', '\r', 'a=b;']) assert.equal(readable(`${long.repeat(130_000 / long.length)}\nlast`, 600), 'last')
    assert.ok(performance.now() - start < 5000)
  })
})
