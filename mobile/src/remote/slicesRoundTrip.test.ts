import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunOptions, SshApi } from '@/ssh/types'
import { newRun } from '~/slices/record'
import type { SliceRun } from '~/types/slices'
import { DIR, environment, until, type Environment } from '../../../tests/slicesCoordinatorWorld'
import { SLICE_REFUSED, type SliceTeam } from './slices'
import { createSshBackend } from './sshBackend'
import type { Env } from './types'

/**
 * The phone and the coordinator on the same real files: the phone's scripts run by `sh` in a folder that stands for the
 * environment's home, the coordinator of `app/coordinator/` with simulated agents. What one side writes the other has to read.
 */

/** Stands for the coordinator where only its start matters: says how it was started, and ends. No agent runs. */
vi.mock('./coordinatorCode', () => ({
  chatRunCode: null,
  componentScripts: {},
  coordinatorCode: 'import { writeFileSync } from "node:fs"\nimport { homedir } from "node:os"\nwriteFileSync(homedir() + "/started.json", JSON.stringify(process.argv.slice(2)))\n',
}))

const HOST_KEY = 'AAAAC3NzaC1lZDI1NTE5AAAAIAUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUF'
const ENV: Env = {
  id: 'j', name: 'dev (shared)',
  endpoint: { host: '203.0.113.24', port: 22001, user: 'agent', keyId: 'k2', hostKey: HOST_KEY },
  joined: { instance: 'dev', sharedFrom: 'forge/dev', shareId: 's1', expiresAt: null },
  addedAt: 0,
}
const PHONE = `env://j/dev${DIR}`

const cleanups: (() => void)[] = []
afterEach(() => { while (cleanups.length) cleanups.pop()!() })
const t = { after: (f: () => void) => { cleanups.push(f) } }

function phone(home: string) {
  mkdirSync(join(home, 'work', 'shop'), { recursive: true })
  const ssh: SshApi = {
    real: true,
    async importKey() {}, async generateKey() { return 'ssh-ed25519 AAAA test' }, async publicKey() { return null }, async deleteKey() {},
    async probeHostKey() { return { type: 'ssh-ed25519', key: HOST_KEY, fingerprint: 'SHA256:x' } },
    async run(_ep, command: string, options?: RunOptions) {
      const r = spawnSync('sh', ['-c', command.replaceAll('/home/agent', home)], { input: options?.stdin ?? '', encoding: 'utf8', timeout: 20_000, env: { ...process.env, HOME: home } })
      return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
    },
    async exec() { throw new Error('No streaming command in these tests.') },
    async disconnect() {},
  }
  let n = 0
  const b = createSshBackend({ ssh, newId: () => `phone-${++n}`, now: () => Date.now() })
  b.setEnvLookup(id => (id === 'j' ? ENV : null))
  b.agentsInstalled = async () => ['claude', 'codex']
  const look = async (id = 'o-test'): Promise<SliceTeam> => (await b.allRuns(PHONE)).slices.find(x => x.run.id === id)!
  return { b, look }
}
const started = (home: string) => existsSync(join(home, 'started.json')) && JSON.parse(readFileSync(join(home, 'started.json'), 'utf8')) as string[]
/** The run comes to rest for the person, its coordinator still there. */
const waits = (e: Environment) => until(() => e.held() && e.read().status === 'waiting', 'the plan waits')

describe('the phone and the coordinator on the same files', () => {
  it('a plan is read, approved and built, and words arrive', { timeout: 30_000 }, async () => {
    const e = environment(t, { askFirst: true })
    const coordinator = e.start()
    await waits(e)
    const { b, look } = phone(e.home)
    const plan = await look()
    expect(plan).toMatchObject({ held: true, run: { status: 'waiting', projectPath: PHONE, rest: { reason: 'plan' } } })
    expect((await b.teamRuns(PHONE))).toEqual([])
    expect(await b.sliceAction(PHONE, { kind: 'act', team: plan, action: { kind: 'say', id: 'n-phone', text: 'Keep the old route, "as is" $HOME.' } })).toBeNull()
    await until(() => e.read().notes.some(n => n.id === 'n-phone' && !!n.taken), 'the planner has the words')
    expect(e.read().notes.find(n => n.id === 'n-phone')?.text).toBe('Keep the old route, "as is" $HOME.')
    await waits(e)
    // Its plan was written again since, so a yes to the first one is refused and changes nothing.
    const now = await look()
    if (now.run.plan!.at !== plan.run.plan!.at) {
      await expect(b.sliceAction(PHONE, { kind: 'act', team: plan, action: { kind: 'approve' } })).rejects.toThrow(SLICE_REFUSED.replanned)
    }
    await b.sliceAction(PHONE, { kind: 'act', team: now, action: { kind: 'approve' } })
    expect((await coordinator.done).end).toBe('done')
    const done = await look()
    expect(done).toMatchObject({ held: false, run: { status: 'done' } })
    expect(done.run.slices.every(s => s.state === 'merged')).toBe(true)
  })

  it('Stop reaches it while it plans, and what it leaves is not held', { timeout: 30_000 }, async () => {
    const e = environment(t)
    const coordinator = e.start({ agent: (_job, o) => ({ respondApproval() {}, interrupt: () => o.emit({ type: 'turn-end', status: 'stopped' }), steer: async () => true }) })
    await until(() => e.turns.length > 0 && e.has('alive'))
    const { b, look } = phone(e.home)
    await b.sliceAction(PHONE, { kind: 'stop', team: await look() })
    expect((await coordinator.done).end).toBe('paused')
    expect(await look()).toMatchObject({ held: false, run: { status: 'paused', rest: { reason: 'stopped' } } })
  })

  it('a run nobody has: what the phone saves is what the next coordinator drives', { timeout: 30_000 }, async () => {
    const e = environment(t, { askFirst: true })
    const first = e.start()
    await waits(e)
    first.terminate()
    await first.done
    const { b, look } = phone(e.home)
    const left = await look()
    expect(left).toMatchObject({ held: false, run: { status: 'waiting' } })
    // It waits, so leaving a slice out only changes the plan.
    const less = await b.sliceAction(PHONE, { kind: 'act', team: left, action: { kind: 'edit', edit: { what: 'remove-slice', id: 'b' } } })
    expect(less).toMatchObject({ held: false, run: { status: 'waiting' } })
    expect(e.held()).toBe(false)
    expect(e.read().projectPath).toBe(`env://@${DIR}`)
    expect(started(e.home)).toBe(false)
    // The yes makes it go on: handed over, and a coordinator started for it.
    const went = await b.sliceAction(PHONE, { kind: 'act', team: less!, action: { kind: 'approve' } })
    expect(went).toMatchObject({ held: true, run: { status: 'running' } })
    expect(e.held()).toBe(true)
    await until(() => !!started(e.home), 'a coordinator started')
    expect(started(e.home)).toEqual(['--run', 'o-test', '--dir', join(e.home, 'work/shop'), '--host', 'env://@'])
    const end = await e.start().done
    expect(end.end).toBe('done')
    expect(e.read().slices.filter(s => s.state === 'merged').map(s => s.id)).toEqual(['a'])
  })

  it('one whose coordinator died: at work it shows as paused, and Resume hands it over again', { timeout: 30_000 }, async () => {
    const e = environment(t)
    const { b, look } = phone(e.home)
    // Handed over by a desktop, and nobody came.
    const dead = await look()
    expect(dead).toMatchObject({ held: false, run: { status: 'paused', rest: { reason: 'gone' } } })
    expect(e.read().status).toBe('running')
    await b.sliceAction(PHONE, { kind: 'resume', team: dead })
    expect(e.read()).toMatchObject({ status: 'running' })
    expect(e.read().seq).toBeGreaterThan(dead.run.seq)
    await until(() => !!started(e.home), 'a coordinator started')
  })

  it('Resume of a run that another device handed over meanwhile is its coordinator’s word to try again', async () => {
    const e = environment(t)
    const { b, look } = phone(e.home)
    const paused = await look()
    e.handOver({ ...e.read(), status: 'waiting', rest: { reason: 'failed', at: 1 }, seq: 99 }, true)
    mkdirSync(e.own, { recursive: true })
    writeFileSync(join(e.own, 'o-test.alive'), '')
    expect(await b.sliceAction(PHONE, { kind: 'resume', team: paused })).toBeNull()
    const inbox = join(e.own, 'o-test.inbox')
    const said = readdirSync(inbox).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(join(inbox, f), 'utf8')))
    expect(said).toMatchObject([{ payload: { kind: 'slices', action: { kind: 'now' } } }])
    expect(started(e.home)).toBe(false)
  })

  it('a new run is written and started; a second one beside it is refused', { timeout: 30_000 }, async () => {
    const e = environment(t)
    const { b, look } = phone(e.home)
    const draft = (id: string): SliceRun => newRun({ id, projectPath: PHONE, goal: 'Export orders', settings: e.read().settings }, Date.now())
    await expect(b.sliceAction(PHONE, { kind: 'start', run: draft('o-second') })).rejects.toThrow(SLICE_REFUSED.unfinished)
    e.handOver({ ...e.read(), status: 'done', seq: 99 }, false)
    const made = await b.sliceAction(PHONE, { kind: 'start', run: draft('o-second') })
    expect(made).toMatchObject({ held: true, run: { id: 'o-second', status: 'running' } })
    await until(() => !!started(e.home), 'a coordinator started')
    expect((await look('o-second')).run.goal).toBe('Export orders')
  })

  it('one that cannot be started is left paused, with what the person did', { timeout: 30_000 }, async () => {
    const e = environment(t, { askFirst: true })
    const first = e.start()
    await waits(e)
    first.terminate()
    await first.done
    const { b, look } = phone(e.home)
    // The file its start locks cannot be opened.
    mkdirSync(join(e.own, 'o-test.start.lock'), { recursive: true })
    await expect(b.sliceAction(PHONE, { kind: 'act', team: await look(), action: { kind: 'approve' } })).rejects.toThrow(SLICE_REFUSED.start)
    const left = await look()
    expect(left).toMatchObject({ held: false, run: { status: 'paused' } })
    expect(left.run.plan?.approvedAt).toBeTruthy()
  })
})
