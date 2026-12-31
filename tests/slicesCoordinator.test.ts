/**
 * The coordinator of a run of slices (`app/coordinator/sliceCoordinator.ts`, `sliceTurns.ts`) on a real home folder, with
 * agents and a project that are simulated (`slicesCoordinatorWorld.ts`). The program itself: `slicesCoordinatorBuilt.test.ts`.
 *
 *   node --test tests/slicesCoordinator.test.ts
 *   SEEDS=500 FROM=1000 node --test --test-name-pattern=random tests/slicesCoordinator.test.ts
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SimulatedCall, Simulation } from '../app/slices/simulated.ts'
import type { RunAction, SliceRun } from '../app/types/slices.ts'
import { act, pauseRun, resumeRun } from '../app/slices/apply.ts'
import { isSettled } from '../app/slices/record.ts'
import { sliceEnvelope, sliceTip } from '../app/slices/shared.ts'
import { SharedFolders } from '../app/coordinator/shared.ts'
import { actionOf } from '../app/coordinator/sliceCoordinator.ts'
import type { SliceStore } from '../app/coordinator/store.ts'
import { DIR, assertProven, assertTarget, environment, planOf, until, type Agent, type Environment } from './slicesCoordinatorWorld.ts'
import { block } from './slicesFakes.ts'

const side = { concurrency: 6, timeout: 30_000 }
const never = new Promise<never>(() => {})
const why = (e: Environment) => `${e.read().status} ${JSON.stringify(e.read().rest)}\n${e.logs.join('\n')}`

/** An agent that says nothing until it is interrupted, or never. */
const silent = (interrupt?: () => void): ReturnType<Agent> => ({ respondApproval() {}, interrupt: () => interrupt?.(), steer: async () => false })
const heldAt = (who: string, reached: () => void = () => {}): Agent => (job, o) => {
  if (job.who !== who) return null
  reached()
  return silent(() => o.emit({ type: 'turn-end', status: 'stopped' }))
}

function assertRests(e: Environment) {
  assert.ok(!e.held(), 'nobody has it any more')
  for (const file of ['alive', 'owner', 'control']) assert.ok(!e.has(file), `.${file} is gone`)
}

describe('a run in its environment', side, () => {
  test('from the goal to done, the envelope held until the last save', async (t) => {
    const e = environment(t)
    const puts: string[] = []
    const c = e.start({ store: s => ({ ...s, put: (k, id, base, rev, data, keep) => {
      if (k === 'runs') puts.push(data.slice(0, 80))
      return s.put(k, id, base, rev, data, keep)
    } }) })
    assert.deepEqual(await c.done, { code: 0, end: 'done' }, why(e))
    const run = e.read()
    assert.equal(run.status, 'done')
    assertTarget(run, e.disk)
    assertRests(e)
    assert.ok(puts.slice(0, -1).every(p => p.includes('"driver":"environment"')) && puts.at(-1)!.includes('"driver":null'))
    assert.equal(c.store.readTip!(), sliceTip(run))
    assert.ok(e.calls.some(x => x.what === 'tidy'), 'nothing is left of its copies')
    assert.equal(e.disk.copies.size, 0)

    const chat = e.chat('a')!
    assert.equal(chat.projectPath, `env://@${DIR}`)
    assert.equal(chat.worktree, 'env://@/tmp/mango-slices/o-test/a')
    assert.deepEqual(chat.team, { run: 'o-test', persona: 'a' })
    assert.deepEqual([chat.agent, chat.model, chat.effort, chat.mode], ['claude', 'opus', 'high', 'auto'])
    assert.equal(chat.messages[0]!.fromAgent, true)
    assert.notEqual(chat.status, 'running')
    assert.equal(e.chat('a:review')!.agent, 'codex')
    for (const { o } of e.turns) assert.equal(o.mode, 'auto')
    assert.ok(e.turns.filter(x => x.who === 'a').every(x => !x.o.appendSystemPrompt?.includes('\n')), 'one line for Claude Code')
    // The log says what happened, and nothing of what was said.
    const log = e.logs.join('\n')
    assert.doesNotMatch(log, /simulated agent|saved card|Lockfile|mango-slice/)
    assert.match(log, /land: landed/)
  })

  test('the plan waits, writes nothing meanwhile, and goes on when the person approves it', async (t) => {
    const e = environment(t, { askFirst: true })
    const c = e.start()
    await until(() => e.read().status === 'waiting' && e.logs.includes('Waiting for the person.'))
    await new Promise(resolve => setTimeout(resolve, 60))
    assert.ok(e.held(), 'it stays for the answer')
    const before = e.everything()
    const alive = readFileSync(join(e.own, 'o-test.alive'), 'utf8')
    await until(() => readFileSync(join(e.own, 'o-test.alive'), 'utf8') !== alive)
    assert.equal(e.everything(), before)
    e.message('zz', 'no JSON')
    e.message('zy', { id: 'zy', text: 'words of an older run' })
    e.act({ kind: 'nonsense' })
    e.act({ kind: 'answer', answers: 7 })
    await until(() => !e.inbox().length)
    assert.equal(e.read().status, 'waiting')
    e.act({ kind: 'approve' })
    assert.equal((await c.done).end, 'done', why(e))
    assert.deepEqual(e.inbox(), [])
    assertTarget(e.read(), e.disk)
  })

  test('a message is deleted only after a save that holds what it asked for', async (t) => {
    const e = environment(t, { askFirst: true })
    let refuse = false
    const c = e.start({ store: s => ({
      ...s,
      put: (k, id, base, rev, data, keep) => refuse && k === 'runs' ? 'busy' : s.put(k, id, base, rev, data, keep),
      dropMessage(name) {
        if (name.startsWith('m-')) assert.ok(e.read().plan?.approvedAt, 'its effect is saved')
        return s.dropMessage(name)
      },
    }) })
    await until(() => e.read().status === 'waiting')
    refuse = true
    e.act({ kind: 'approve' })
    await until(() => e.logs.some(l => l.includes('The person: approve')))
    await new Promise(resolve => setTimeout(resolve, 40))
    assert.equal(e.inbox().length, 1)
    refuse = false
    assert.equal((await c.done).end, 'done', why(e))
    assert.equal(e.logs.filter(l => l.includes('The person: approve')).length, 1)
  })

  test('words during a turn reach its agent, once, with files that are files', async (t) => {
    const e = environment(t)
    let say: ((text?: string) => void) | undefined
    const c = e.start({ agent: (job, o, reply) => {
      if (job.who !== 'a' || say) return null
      say = reply
      return { respondApproval() {}, interrupt: () => o.emit({ type: 'turn-end', status: 'stopped' }), steer: async (s) => { e.steered.push(s.prompt); return true } }
    } })
    await until(() => !!say)
    e.act({ kind: 'say', id: 'n-1', slice: 'a', text: 'Use euros.', attachments: [{ path: 5 }, 'x'] })
    await until(() => e.steered.length > 0, () => why(e))
    await until(() => !!e.read().notes.find(n => n.id === 'n-1')?.taken)
    say!()
    assert.equal((await c.done).end, 'done', why(e))
    assert.equal(e.steered.length, 1)
    assert.match(e.steered[0]!, /Use euros\./)
    assert.ok(e.chat('a')!.messages.some(m => JSON.stringify(m).includes('Use euros.')))
    assert.ok(e.logs.includes('2 files of a message were left out: they are no attachments.'))
  })

  for (const word of ['pause', 'stop'] as const) {
    const moments: [string, (c: SimulatedCall) => boolean][] = [
      ['plan', c => c.what === 'open' && c.place === 'plan'], ['try', c => c.what === 'run' && c.place === 'plan'], ['open', c => c.what === 'open' && c.place === 'a'],
      ['check', c => c.what === 'run' && c.place === 'a'], ['gather', c => c.what === 'gather'], ['seal', c => c.what === 'seal'], ['land', c => c.what === 'land'], ['close', c => c.what === 'close' && c.place === 'a'],
    ]
    for (const [name, at] of moments) {
      test(`${word} at ${name}, and it goes on after it`, async (t) => {
        const e = environment(t)
        let asked = false
        const c = e.start({ sim: { before: async (call) => {
          if (asked || !at(call)) return
          asked = true
          e.control(word)
          await until(() => !e.has('control'))
        } } })
        assert.deepEqual(await c.done, { code: 0, end: 'paused' }, why(e))
        assert.equal(e.read().rest?.reason, word === 'pause' ? 'person' : 'stopped')
        assertRests(e)
        const run = e.read()
        assert.ok(!run.now && run.slices.every(s => !s.now))
        assert.ok(resumeRun(run, Date.now()))
        e.handOver(run)
        assert.equal((await e.start().done).end, 'done', why(e))
        assertTarget(e.read(), e.disk)
      })
    }
    for (const who of ['plan', 'a', 'a:review', 'last']) {
      test(`${word} in a turn of ${who}`, async (t) => {
        const e = environment(t)
        let reply: ((text?: string) => void) | undefined
        const c = e.start({ agent: (job, o, r) => {
          if (job.who !== who || reply) return null
          reply = r
          return silent(() => o.emit({ type: 'turn-end', status: 'stopped' }))
        } })
        await until(() => !!reply, () => why(e))
        e.control(word)
        await until(() => !e.has('control'))
        // A pause lets the turn end, a stop does not wait for it.
        if (word === 'pause') reply!()
        const { end } = await c.done
        const run = e.read()
        if (word === 'pause' && who === 'last') assert.ok(['paused', 'done'].includes(end))
        else assert.equal(end, 'paused', why(e))
        assertRests(e)
        if (run.status === 'done') return
        assert.ok(resumeRun(run, Date.now()))
        e.handOver(run)
        assert.equal((await e.start().done).end, 'done', why(e))
        assertTarget(e.read(), e.disk)
      })
    }
    test(`${word} while it waits for the person`, async (t) => {
      const e = environment(t, { askFirst: true })
      const c = e.start()
      await until(() => e.logs.includes('Waiting for the person.'))
      e.control(word)
      const { code } = await c.done
      assert.equal(code, 0)
      assertRests(e)
      assert.ok(['waiting', 'paused'].includes(e.read().status))
    })
  }

  test('SIGTERM in a turn, in a command and while waiting leaves a run that is paused and says so', async (t) => {
    for (const at of ['turn', 'command', 'waiting'] as const) {
      const e = environment(t, { askFirst: at === 'waiting' })
      let there = false
      const reached = () => { there = true }
      const c = e.start({
        agent: at === 'turn' ? heldAt('a', reached) : undefined,
        sim: at === 'command' ? { before: call => call.what === 'run' && call.place === 'a' ? (reached(), never) : undefined } : {},
      })
      await until(() => there || (at === 'waiting' && e.logs.includes('Waiting for the person.')), () => why(e))
      c.terminate()
      assert.equal((await c.done).code, 0, at)
      assertRests(e)
      const run = e.read()
      if (at === 'waiting') assert.equal(run.status, 'waiting')
      else assert.deepEqual([run.status, run.rest?.reason], ['paused', 'gone'], at)
      assert.ok(!run.now && run.slices.every(s => !s.now))
    }
  })

  test('something nobody foresaw is logged, and the run is paused and saved', async (t) => {
    const e = environment(t)
    let there = false
    const c = e.start({ agent: heldAt('a', () => { there = true }), store: s => ({ ...s, messages: () => { if (there) throw new Error('Nobody foresaw it.'); return s.messages() } }) })
    assert.deepEqual(await c.done, { code: 1, end: 'failed' })
    assert.match(e.logs.join('\n'), /Nobody foresaw it/)
    assert.equal(e.read().rest?.reason, 'gone')
    assertRests(e)
  })

  test('after a day without a word it saves the run without a driver and ends', async (t) => {
    const e = environment(t, { askFirst: true })
    let ahead = 0
    const c = e.start({ now: () => Date.now() + ahead })
    await until(() => e.logs.includes('Waiting for the person.'))
    ahead = 23 * 3_600_000
    await new Promise(resolve => setTimeout(resolve, 30))
    // Any word counts as one.
    e.act({ kind: 'edit', edit: { what: 'title', title: 'Cards' } })
    await until(() => !e.inbox().length)
    ahead = 46 * 3_600_000
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.ok(e.held())
    ahead = 48 * 3_600_000
    assert.deepEqual(await c.done, { code: 0, end: 'waiting' })
    assert.equal(e.read().status, 'waiting')
    assert.equal(e.read().title, 'Cards')
    assertRests(e)
  })
})

describe('whose the run is', side, () => {
  const takers: [string, (e: Environment) => void][] = [
    ['another computer saves it', e => {
      const run = e.read()
      assert.equal(new SharedFolders(e.home).put('runs', e.id, Date.now() + 1e6, Date.now() + 1e6, sliceEnvelope(JSON.stringify(run), false)), 'ok')
    }],
    ['another coordinator takes it', e => writeFileSync(join(e.own, 'o-test.owner'), '1\n')],
    ['it is deleted', e => {
      writeFileSync(join(e.shared.dir('runs'), 'o-test.gone'), '1\n')
      rmSync(join(e.shared.dir('runs'), 'o-test.json'))
      rmSync(join(e.shared.dir('runs'), 'o-test.at'))
    }],
  ]
  for (const [what, take] of takers) {
    for (const at of ['turn', 'run', 'land', 'waiting'] as const) {
      test(`${what} in the middle of ${at}: nothing more is written`, async (t) => {
        const e = environment(t, { askFirst: at === 'waiting' })
        let after = ''
        const taken = () => { take(e); after = e.everything() }
        const c = e.start({
          agent: at === 'turn' ? (job, o) => job.who === 'a' ? (setTimeout(() => { taken(); o.emit({ type: 'text', id: 'x', text: 'Going on.' }) }, 20), silent(() => o.emit({ type: 'turn-end', status: 'stopped' }))) : null : undefined,
          sim: { before: async (call) => {
            if (after || call.what !== at || (at === 'run' && call.place !== 'a')) return
            taken()
            await new Promise(resolve => setTimeout(resolve, 20))
          } },
        })
        if (at === 'waiting') {
          await until(() => e.logs.includes('Waiting for the person.'))
          taken()
        }
        assert.deepEqual(await c.done, { code: 0, end: 'lost' }, e.logs.join('\n'))
        await new Promise(resolve => setTimeout(resolve, 40))
        assert.equal(e.everything(), after)
      })
    }
  }

  test('a second coordinator, a run driven elsewhere and one that cannot be read are left alone', async (t) => {
    const e = environment(t)
    const before = e.everything()
    assert.deepEqual(await e.start({ store: s => ({ ...s, claim: () => false }) }).done, { code: 2, end: 'owned' })
    assert.deepEqual(await e.start({ dir: '/somewhere/else' }).done, { code: 2, end: 'unreadable' })
    assert.equal(e.everything(), before)
    const rev = e.shared.rev('runs', e.id)!
    e.shared.put('runs', e.id, rev, rev + 1, e.text().replace('"driver":"environment"', '"driver":"pc-1"'))
    assert.deepEqual(await e.start().done, { code: 2, end: 'owned' })
    e.shared.put('runs', e.id, rev + 1, rev + 2, '{"mango":"orchestration-v3"')
    assert.deepEqual(await e.start().done, { code: 2, end: 'unreadable' })
  })

  test('a copy older than the last save is not driven: the newest checkpoint is put back, with the person’s words', async (t) => {
    const e = environment(t, { askFirst: true })
    const old = e.read()
    const c = e.start()
    await until(() => e.read().status === 'waiting')
    e.control('stop')
    await c.done
    const saved = e.read()
    old.notes.push({ id: 'n-old', at: Date.now(), by: 'person', text: 'And cash.' })
    // Another change keeps the last save as a checkpoint, then the old copy comes.
    const rev = e.shared.rev('runs', e.id)!
    assert.equal(e.shared.put('runs', e.id, rev, rev + 1, sliceEnvelope(JSON.stringify(old), true), true), 'ok')
    const turns = e.turns.length
    assert.deepEqual(await e.start().done, { code: 2, end: 'behind' }, e.logs.join('\n'))
    const run = e.read()
    assert.equal(e.turns.length, turns)
    assert.equal(run.slices.length, saved.slices.length)
    assert.ok(run.seq > saved.seq)
    assert.ok(run.notes.some(n => n.text === 'And cash.'))
    assert.ok(!e.held())
  })
})

describe('starting', side, () => {
  test('a run cut off by a crash goes on; what is in the inbox is taken first', async (t) => {
    const e = environment(t)
    const crashed = e.start({ agent: heldAt('a') })
    await until(() => !!e.read().slices.find(s => s.id === 'a')?.now && e.read().slices[0]!.state === 'building' && e.turns.some(x => x.who === 'a'))
    // As a kill leaves it: the record stands as it was, with an owner that is no process.
    const text = e.text()
    writeFileSync(join(e.own, 'o-test.owner'), '1\n')
    await crashed.done
    assert.equal(e.text(), text)
    rmSync(join(e.own, 'o-test.owner'))
    e.act({ kind: 'say', id: 'n-1', slice: 'a', text: 'Use euros.' })
    assert.equal((await e.start().done).end, 'done', why(e))
    assert.match(e.turns.filter(x => x.who === 'a').at(-1)!.prompt, /Use euros\./)
    assert.ok(e.logs.some(l => l.includes('was cut off')))
    assertTarget(e.read(), e.disk)
  })

  test('one that waits is driven when its inbox makes it go on, else only written', async (t) => {
    const e = environment(t, { askFirst: true })
    const c = e.start()
    await until(() => e.logs.includes('Waiting for the person.'))
    c.terminate()
    await c.done
    e.act({ kind: 'edit', edit: { what: 'title', title: 'Cards' } })
    assert.deepEqual(await e.start().done, { code: 0, end: 'not-running' })
    assert.equal(e.read().title, 'Cards')
    assertRests(e)
    e.act({ kind: 'approve' })
    assert.equal((await e.start().done).end, 'done', why(e))
  })

  test('what may stay and the answer to a rule are written into a run that is done, and wake nothing', async (t) => {
    const e = environment(t)
    let rules = 'No blue.'
    const found = { title: 'Slow list', severity: 'minor', detail: 'After 1000 rows.' }
    const rule = { summary: 'All there.', checks: [], slices: [], rules: [{ text: 'Lists are never slow', why: 'One was.' }] }
    const turn: Simulation['turn'] = ({ who }) => {
      if (who === 'a:review') rules = 'No green.'
      return who === 'a:review' ? { text: block('review', { summary: 'Fine.', findings: [found], earlier: [] }) } : who === 'last' ? { text: block('last', rule) } : null
    }
    const o = { sim: { rules: () => rules, turn } }
    assert.equal((await e.start(o).done).end, 'done', why(e))
    assert.ok(e.turns.find(x => x.who === 'a')!.prompt.includes('> No blue.') && e.turns.find(x => x.who === 'b')!.prompt.includes('> No green.'))
    assert.doesNotMatch(e.logs.join('\n'), /No blue|No green|never slow/)
    const before = e.read()
    assert.deepEqual(before.hints, [{ id: 'h', text: 'Lists are never slow', why: 'One was.' }])
    const n = e.turns.length
    e.act({ kind: 'leave' })
    e.act({ kind: 'hint', id: 'h', ok: true })
    e.act({ kind: 'hint', id: 'h', ok: false })
    assert.deepEqual(await e.start(o).done, { code: 0, end: 'not-running' }, why(e))
    const run = e.read()
    assert.deepEqual([run.status, run.endedAt, run.summary, run.hints![0]!.answer, e.turns.length], ['done', before.endedAt, before.summary, 'yes', n])
    assert.ok(run.leftAt! >= before.endedAt!)
    assert.deepEqual(e.inbox(), [])
    assertRests(e)
  })

  test('a Stop that was there before it began', async (t) => {
    const e = environment(t)
    e.control('stop')
    assert.equal((await e.start().done).end, 'paused')
    assert.equal(e.turns.length, 0)
    assertRests(e)
  })
})

describe('saving', side, () => {
  test('a refused save fails nothing, is said once, and holds a landing back', async (t) => {
    const e = environment(t)
    let refusing = false
    let refused = 0
    const c = e.start({
      sim: {
        before: (call) => {
          if (call.what === 'seal' && !refused) { refusing = true; setTimeout(() => { refusing = false }, 150) }
          if (call.what === 'land') assert.ok(!refusing, 'nothing lands before the record says so')
        },
      },
      store: s => ({ ...s, put(k, id, base, rev, data, keep) {
        if (!refusing) return s.put(k, id, base, rev, data, keep)
        if (refused++ % 2) return 'busy'
        throw new Error('ENOSPC: no space left on device')
      } }),
    })
    assert.equal((await c.done).end, 'done', why(e))
    assert.ok(refused > 3)
    assert.equal(e.logs.filter(l => l.startsWith('The run could not be saved')).length, 1)
    assert.ok(e.logs.includes('The run is saved again.'))
    assert.ok(e.read().slices.every(s => s.state === 'merged' && s.tries.agent === 0))
  })

  const root = process.getuid?.() === 0 || process.platform === 'win32'
  test('a file the system refuses to write for a while', { skip: root }, async (t) => {
    const e = environment(t)
    // `put` sets the folder's rights itself, so the file it writes first stands in its way.
    const file = join(e.shared.dir('runs'), '.o-test.tmp')
    let closed = false
    const c = e.start({ sim: { before: (call) => {
      if (closed || call.what !== 'gather') return
      closed = true
      writeFileSync(file, '')
      chmodSync(file, 0o400)
      setTimeout(() => rmSync(file, { force: true }), 150)
    } } })
    assert.equal((await c.done).end, 'done', why(e))
    assert.match(e.logs.join('\n'), /could not be saved, tried again: EACCES/)
    assertTarget(e.read(), e.disk)
  })
})

describe('turns', side, () => {
  test('a chat deleted meanwhile is made anew', async (t) => {
    const e = environment(t, {}, planOf({ a: [] }))
    const first: string[] = []
    const c = e.start({ sim: { flaws: (s, turn) => turn === 1 ? ['checks'] : [], before: async (call) => {
      if (call.what !== 'run' || call.place !== 'a' || first.length || !e.turns.some(x => x.who === 'a')) return
      await until(() => !!e.read().chats.a)
      const id = e.read().chats.a!
      first.push(id)
      writeFileSync(join(e.shared.dir('chats'), `${id}.gone`), '1\n')
      for (const end of ['json', 'at']) rmSync(join(e.shared.dir('chats'), `${id}.${end}`), { force: true })
    } } })
    assert.equal((await c.done).end, 'done', why(e))
    assert.notEqual(e.read().chats.a, first[0])
    assert.ok(e.chat('a'))
    assert.ok(!existsSync(join(e.shared.dir('chats'), `${first[0]}.json`)), 'what was deleted stays deleted')
  })

  test('a session goes on in its slice, and one that is gone is begun anew once', async (t) => {
    const e = environment(t, {}, planOf({ a: [] }))
    let refused = 0
    const c = e.start({ sim: { flaws: (s, turn) => turn < 3 ? ['checks'] : [] }, agent: (job, o) => {
      if (job.who !== 'a' || !o.sessionId || refused || e.turns.filter(x => x.who === 'a').length < 3) return null
      refused++
      setImmediate(() => o.emit({ type: 'turn-end', status: 'error', error: 'Claude Code no longer has this conversation.' }))
      return silent()
    } })
    assert.equal((await c.done).end, 'done', why(e))
    const sessions = e.turns.filter(x => x.who === 'a').map(x => x.session)
    assert.equal(refused, 1)
    assert.equal(sessions.length, 4)
    assert.equal(sessions[0], null)
    assert.ok(sessions[1] && sessions[1] === sessions[2])
    assert.equal(sessions[3], null)
    assert.equal(e.read().slices[0]!.tries.agent, 0)
    const texts = JSON.stringify(e.chat('a')!.messages)
    assert.match(texts, /New conversation/)
    assert.doesNotMatch(texts, /no longer has this conversation/)
  })

  test('an OpenCode agent is interrupted long before its CLI is ended, also to stop what it left running', async (t) => {
    const e = environment(t, { builder: { agent: 'opencode', model: 'x', effort: null } }, planOf({ a: [] }))
    const order: string[] = []
    let at = 0
    let there = false
    const c = e.start({
      // Its own times, and the engine's.
      ending: undefined, sleep: undefined, leaveMs: 20_000, background: { graceMs: 5, remindMs: 10, limitMs: 30 },
      spawnFor: () => async (_args, handlers) => ({ async write() {}, async closeStdin() {}, async kill() { order.push(`kill ${Date.now() - at > 3500 ? 'late' : 'early'}`); handlers.onExit?.(null) } }),
      agent: (job, o) => {
        if (job.who === 'plan') {
          o.emit({ type: 'task-start', id: 'bg', kind: 'command', title: 'pnpm dev' })
          o.emit({ type: 'text', id: 'r', text: job.reply })
          o.emit({ type: 'answered' })
          return { ...silent(() => { order.push('cancel plan'); o.emit({ type: 'turn-end', status: 'stopped' }) })!, wrapUp: () => { order.push('wrapUp') } }
        }
        void o.spawn!([], { onLine() {} } as never).then(() => { there = true })
        return silent(() => { order.push('cancel a') })
      },
    })
    await until(() => there, () => why(e))
    at = Date.now()
    c.terminate()
    assert.equal((await c.done).code, 0)
    assert.deepEqual(order, ['cancel plan', 'cancel a', 'kill late'])
    assert.equal(e.read().slices[0]!.state, 'building')
  })

  test('a CLI that reacts to nothing does not hold up a stop, nor one that stays after its turn', async (t) => {
    const e = environment(t, {}, planOf({ a: [] }))
    const kills: string[] = []
    const spawnFor = () => async () => ({ async write() {}, async closeStdin() {}, async kill() { kills.push('kill') } })
    let there = false
    const agent: Agent = (job, o, reply) => {
      void o.spawn!([], { onLine() {} } as never).then(() => {
        if (job.who === 'a') there = true
        else reply()
      })
      return silent()
    }
    const c = e.start({ spawnFor, agent })
    await until(() => there, () => why(e))
    assert.ok(kills.length >= 1, 'the planner’s CLI stayed and was ended')
    const at = Date.now()
    e.control('stop')
    assert.equal((await c.done).end, 'paused')
    assert.ok(Date.now() - at < 3000)
    assert.equal(e.chat('a')!.messages.at(-1)!.role, 'agent')
    assert.notEqual(e.chat('a')!.status, 'running')
  })

  test('silence ends a turn as an error, and background work a turn left is stopped', async (t) => {
    const e = environment(t, {}, planOf({ a: [] }))
    let wrapped = 0
    let quiet = 0
    const c = e.start({
      silence: { everyMs: 5, silentMs: 60, busyMs: 60 }, background: { graceMs: 5, remindMs: 10, limitMs: 30 },
      agent: (job, o, reply) => {
        if (job.who === 'a' && !quiet++) return silent()
        if (job.who !== 'a:review') return null
        o.emit({ type: 'task-start', id: 'bg', kind: 'command', title: 'pnpm dev' })
        o.emit({ type: 'text', id: 'r', text: job.reply })
        o.emit({ type: 'answered' })
        const beat = setInterval(() => o.emit({ type: 'task-update', id: 'bg' } as never), 10)
        return { ...silent()!, wrapUp: () => { clearInterval(beat); wrapped++; o.emit({ type: 'turn-end', status: 'done' }) } }
      },
    })
    assert.equal((await c.done).end, 'done', why(e))
    assert.equal(wrapped, 1)
    assert.ok(e.turns.filter(x => x.who === 'a').length > 1)
    assert.match(e.logs.join('\n'), /background work that was left running is stopped/)
  })

  test('an approval is denied and a question dismissed; an agent without a key never starts', async (t) => {
    const e = environment(t, {}, planOf({ a: [] }))
    const answers: unknown[] = []
    const c = e.start({ agent: (job, o, reply) => {
      if (job.who !== 'plan') return null
      setImmediate(() => o.emit({ type: 'approval', id: 'p', tool: 'bash', title: 'rm' } as never))
      return { ...silent()!, respondApproval: (id, ok) => { answers.push([id, ok]); reply() } }
    } })
    assert.equal((await c.done).end, 'done', why(e))
    assert.deepEqual(answers, [['p', false]])

    const f = environment(t, { builder: { agent: 'deepseek', model: 'x', effort: null } }, planOf({ a: [] }))
    const d = f.start()
    await until(() => f.read().status === 'waiting', () => why(f))
    d.terminate()
    await d.done
    assert.equal(f.turns.length, 0)
    assert.match(JSON.stringify(f.read()), /No key for deepseek/)
  })

  test('a picture is kept with the attachments, only for its owner', async (t) => {
    const e = environment(t, {}, planOf({ a: [] }, { checks: [{ id: 'a-ok', text: 'It looks right', command: null }] }))
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(20)])
    let sim: ((request: never) => Promise<unknown>) | undefined
    const c = e.start({ sim: {}, around: (_run, d) => {
      const { op } = d
      sim ??= op as never
      return { ...d, picture: async (place, path) => { assert.equal(path, 'shots/page.png'); return await d.picture(place, path) } }
    }, store: s => ({ ...s, savePicture: () => s.savePicture({ name: 'page.png', mime: 'image/png', data: png.toString('base64') }) }), })
    await until(() => e.read().status === 'waiting', () => why(e))
    e.act({ kind: 'look', check: 'a-ok', ok: true })
    await c.done
    const kept = await c.store.savePicture({ name: 'page.png', mime: 'image/png', data: '' })
    assert.equal(kept.name, 'page.png')
    assert.deepEqual(readFileSync(kept.path), png)
    assert.equal(statSync(kept.path).mode & 0o777, process.platform === 'win32' ? statSync(kept.path).mode & 0o777 : 0o600)
  })
})

test('an action is taken only from a message that holds one', () => {
  const of = (payload: unknown) => actionOf({ id: 'x', payload })
  for (const bad of [null, 4, 'x', [], {}, { kind: 'slices' }, { kind: 'slices', action: 'approve' }, { kind: 'slices', action: { kind: 3 } }, { kind: 'other', action: { kind: 'approve' } }]) assert.equal(of(bad), null)
  assert.equal(actionOf(null), null)
  assert.deepEqual(of({ kind: 'slices', action: { kind: 'approve' } }), { kind: 'approve' })
  const said = of({ kind: 'slices', action: { kind: 'say', id: 'n', text: 'x', attachments: 'none' } })
  assert.deepEqual(said, { kind: 'say', id: 'n', text: 'x', attachments: [] })
  // Files come with a "no" too, and only what is an attachment gets through.
  let left = 0
  const picture = { id: 'f-1', name: 'wrong.png', mime: 'image/png', size: 12, kind: 'image', path: '/home/dev/.local/share/mango/attachments/f-1/wrong.png' }
  const no = { kind: 'look', check: 'a-ok', ok: false, text: 'The total is cut off.' }
  assert.deepEqual(actionOf({ payload: { kind: 'slices', action: { ...no, attachments: [picture, { path: 5 }] } } }, (n) => { left = n }), { ...no, attachments: [picture] })
  assert.equal(left, 1)
  assert.deepEqual(of({ kind: 'slices', action: no }), no)
})

/* ---------- crashes ---------- */

function numbers(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A run whose coordinator is killed again and again, before or after anything it writes or asks of the disk. */
async function crashes(t: { after(f: () => void): void }, seed: number): Promise<number> {
  const random = numbers(seed * 7919 + 3)
  const chance = (p: number) => random() < p
  const e = environment(t, { askFirst: chance(0.3), atOnce: 1 + Math.floor(random() * 3) }, planOf(chance(0.5) ? { a: [], b: ['a'] } : { a: [], b: [], c: ['a'] }))
  const breaches: unknown[] = []
  const guard = (check: () => void) => { try { check() } catch (x) { breaches.push(x) } }
  let died = 0
  let said = 0
  const words = new Set<string>()
  const wanted = 1 + Math.floor(random() * 5)
  for (let round = 0; round < 40; round++) {
    let dead = false
    let left = died < wanted ? 1 + Math.floor(random() * 90) : Infinity
    let gone = (): void => {}
    const killed = new Promise<'killed'>((resolve) => { gone = () => resolve('killed') })
    const kill = () => {
      dead = true
      e.disk = e.disk.copyOf()
      died++
      gone()
    }
    /** One thing that reaches the disk. Dead: it does not. */
    const step = <T>(work: () => T, none: T): T => {
      if (dead) return none
      const dies = --left <= 0
      if (dies && chance(0.5)) { kill(); return none }
      const result = work()
      if (dies) kill()
      return result
    }
    const at = round
    const c = e.start({
      sim: {
        seed: seed + at,
        flaws: () => chance(0.25) && died < wanted ? [(['checks', 'review', 'shared', 'question'] as const)[Math.floor(random() * 4)]!] : [],
        before: (call) => {
          if (dead) return never
          if (--left <= 0 && chance(0.5)) { kill(); return never }
          // The person sees what is saved, and nothing else.
          if (chance(0.03) && call.place === 'a' && e.read().slices.some(x => x.id === 'a')) {
            const id = `n-${++said}`
            words.add(id)
            e.act({ kind: 'say', id, slice: 'a', text: `Words ${id}` })
          }
        },
        after: (call) => {
          if (dead) return never
          if (call.what === 'land' && e.disk.branches.get(e.read().target!.branch) === call.detail) guard(() => assertProven(e.read(), e.disk, call.detail!))
          if (left <= 0) { kill(); return never }
        },
      },
      store: (s): SliceStore => ({
        ...s,
        put: (...a) => step(() => s.put(...a), 'stale' as const),
        writeTip: tip => step(() => s.writeTip!(tip), undefined),
        dropMessage: name => step(() => s.dropMessage(name), false),
        messages: () => dead ? [] : s.messages(),
        takeControl: () => dead ? null : s.takeControl(),
        owns: () => !dead && s.owns!(),
        alive: on => { if (!dead) s.alive(on) },
        release: () => { if (!dead) s.release!() },
      }),
    })
    const end = await Promise.race([c.done.then(x => x.end), killed, new Promise<'late'>(r => setTimeout(() => r('late'), 6000).unref()), (async () => {
      // The person answers whatever it waits for.
      while (!dead) {
        await new Promise(r => setTimeout(r, 6))
        if (dead || e.inbox().length) continue
        const run = e.read()
        if (run.status === 'waiting') answer(e, run, id => { words.add(id) }, () => `n-${++said}`)
        else if (['done', 'paused'].includes(run.status)) break
      }
      return await never
    })()])
    if (end === 'killed') {
      await c.done
      rmSync(join(e.own, 'o-test.owner'), { force: true })
    }
    if (breaches.length) throw breaches[0]
    assert.notEqual(end, 'late', why(e))
    if (end === 'killed') {
      // Either the desktop resumes it, or a coordinator starts on what is there.
      const run = e.read()
      if (chance(0.5) && run.status === 'running') {
        pauseRun(run, 'gone', Date.now())
        resumeRun(run, Date.now())
        e.handOver(run)
      } else if (run.status === 'waiting') answer(e, run, id => { words.add(id) }, () => `n-${++said}`)
      if (run.status === 'done') { assertTarget(e.read(), e.disk); return died }
      continue
    }
    const run = e.read()
    if (run.status === 'done') {
      assertTarget(run, e.disk)
      assert.ok(run.slices.every(isSettled))
      assert.ok(run.checks.every(x => x.state === 'passed'))
      assert.equal(e.disk.copies.size, 0)
      const notes = run.notes.map(n => n.id)
      assert.equal(new Set(notes).size, notes.length, 'no words twice')
      for (const id of words) assert.ok(notes.includes(id), `${id} is lost: ${why(e)}`)
      assertRests(e)
      return died
    }
    assert.fail(`${end}: ${why(e)}`)
  }
  assert.fail(`it does not end: ${why(e)}`)
}

function answer(e: Environment, run: SliceRun, note: (id: string) => void, id: () => string): void {
  const actions: RunAction[] = []
  if (run.rest?.reason === 'plan') actions.push({ kind: 'approve' })
  for (const s of run.slices.filter(x => x.state === 'aside')) {
    if (s.aside!.reason === 'question') { const n = id(); note(n); actions.push({ kind: 'say', id: n, slice: s.id, text: 'Yes.' }) } else actions.push({ kind: 'again', slice: s.id })
  }
  const copy = JSON.parse(JSON.stringify(run)) as SliceRun
  for (const a of actions) if (act(copy, a, Date.now())) e.act(a)
}

const SEEDS = Number(process.env.SEEDS ?? 40)
const FROM = Number(process.env.FROM ?? 1)
const PARTS = 5
describe('random crashes', { concurrency: PARTS, timeout: 600_000 }, () => {
  for (let part = 0; part < PARTS; part++) {
    test(`random crashes, part ${part + 1}: each slice lands once, nothing unproven lands, no words are lost`, async (t) => {
      for (let seed = FROM + part; seed < FROM + SEEDS; seed += PARTS) {
        try { await crashes(t, seed) } catch (x) { throw new Error(`SEEDS=1 FROM=${seed}: ${x instanceof Error ? x.stack : String(x)}`) }
      }
    })
  }
})
