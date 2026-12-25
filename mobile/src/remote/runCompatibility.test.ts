/**
 * The phone and the environment's coordinator agree on runs: which envelopes the phone reads (a legacy run of format 1,
 * the current format 2, and nothing newer than it knows), and what it writes is taken by the coordinator's own rules.
 * The phone's real backend runs over a fake SSH that executes its commands with `sh` in a scratch HOME (in place of
 * /home/agent), so its own scripts write the run and the inbox, and a real coordinator (`tests/runDrivers.ts`, fake
 * CLIs) reads them.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RunOptions, SshApi } from '@/ssh/types'
import { RUN_PUT, createSshBackend } from './sshBackend'
import { REFUSED, applySteer, putAway, readTeam, type SteerAction, type TeamRun } from './teams'
import type { Env } from './types'
import type { Orchestration } from '~/types/orchestration'
import { newOrchestration, newPersona, startRun } from '~/utils/orchestration'
import { patchRun } from '~/utils/runDraft'
import { runEnvelope, wrapRun } from '~/utils/sharedRuns'
import { setWorkerGroups } from '~/utils/runWorkflow'
import { DIR, control, handOver, home, readRun, runCoordinator, saved, world } from '../../../tests/runDrivers'

const HOST_KEY = 'AAAAC3NzaC1lZDI1NTE5AAAAIAUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUF'
/** A joined environment: SSH is the agent user, whose home is /home/agent. */
const ENV: Env = {
  id: 'j', name: 'dev (shared)',
  endpoint: { host: '203.0.113.24', port: 22001, user: 'agent', keyId: 'k2', hostKey: HOST_KEY },
  joined: { instance: 'dev', sharedFrom: 'forge/dev', shareId: 's1', expiresAt: null },
  addedAt: 0,
}
const AT = { hostId: 'j', instance: 'dev' }
/** The project as the phone names it, and as the environment's shared files name it. */
const PHONE = `env://j/dev${DIR}`
const D = { agent: 'claude' as const, model: 'haiku', effort: 'low' }

const cleanups: (() => void)[] = []
afterEach(() => { while (cleanups.length) cleanups.pop()!() })
const t = { after: (f: () => void) => cleanups.push(f) }

/** Git Bash (or any sh) names a Windows folder /c/…; elsewhere the path is as it is. */
const shPath = (p: string) => process.platform === 'win32' ? p.replace(/^([A-Za-z]):\\/, (_, d: string) => '/' + d.toLowerCase() + '/').replaceAll('\\', '/') : p

/** The phone's backend, its SSH commands run here by `sh` with /home/agent being `h`. */
function phone(h: string) {
  mkdirSync(join(h, 'work', 'shop'), { recursive: true })
  const ssh: SshApi = {
    real: true,
    async importKey() {}, async generateKey() { return 'ssh-ed25519 AAAA test' }, async publicKey() { return null }, async deleteKey() {},
    async probeHostKey() { return { type: 'ssh-ed25519', key: HOST_KEY, fingerprint: 'SHA256:x' } },
    async run(_ep, command: string, options?: RunOptions) {
      const r = spawnSync('sh', ['-c', command.replaceAll('/home/agent', shPath(h))], { input: options?.stdin ?? '', encoding: 'utf8', timeout: 20_000 })
      return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
    },
    async exec() { throw new Error('No streaming command in these tests.') },
    async disconnect() {},
  }
  let n = 0
  const b = createSshBackend({ ssh, newId: () => 'phone-' + ++n, now: () => Date.now() })
  b.setEnvLookup(id => id === 'j' ? ENV : null)
  return b
}

function record(): Orchestration {
  const o = newOrchestration(`env://@${DIR}`, { ...D, mode: 'auto' }, 1000)
  o.title = 'Shop'
  o.goal = 'A small shop'
  o.personas[0]!.id = 'lead'
  // Plan first: the run waits for the person's approval. In an environment the lead must be Codex (read-only turns).
  o.personas[0]!.agent = 'codex'
  o.personas.push({ ...newPersona('reviewer', D), id: 'r0', name: 'Reviewer' })
  o.settings.reviewRounds = 2
  o.settings.where = 'environment'
  o.settings.planFirst = true
  startRun(o, 1000)
  return o
}
const pendingPlan = (o: Orchestration) => o.decisions?.find(d => d.kind === 'plan' && d.status === 'pending')

describe('run envelopes on the phone', () => {
  const o = record()
  const revisions = new Map([[o.id, 7]])

  it('reads a legacy run (no format) and the current format 2, each in the phone\'s own name for the project', () => {
    const legacy: Orchestration = JSON.parse(JSON.stringify(o))
    delete legacy.format
    const v1 = (runEnvelope(JSON.stringify(legacy), 'environment'))
    expect(JSON.parse(v1)).toMatchObject({ mango: 'orchestration', v: 1 })
    const a = readTeam(AT, v1, revisions)!
    expect(a.run.projectPath).toBe(PHONE)
    expect(a.run.format).toBeUndefined()
    expect(a.driver).toBe('environment')
    const v2 = (runEnvelope(JSON.stringify(o), 'environment', 2))
    expect(JSON.parse(v2)).toMatchObject({ mango: 'orchestration-v2', v: 2 })
    const b = readTeam(AT, v2, revisions)!
    expect(b.run.format).toBe(2)
    expect(b.run.projectPath).toBe(PHONE)
    expect(b.rev).toBe(7)
  })

  it('never reads, nor writes, a run newer than it knows', () => {
    const newer = { ...JSON.parse(JSON.stringify(o)), format: 3 }
    for (const envelope of [
      `{"mango":"orchestration-v3","v":3,"driver":"environment","run":${JSON.stringify(newer)}}`,
      `{"mango":"orchestration-v2","v":3,"driver":"environment","run":${JSON.stringify(o)}}`,
      `{"mango":"orchestration-v2","v":2,"driver":"environment","run":${JSON.stringify(newer)}}`,
      `{"mango":"orchestration","v":1,"driver":"environment","run":${JSON.stringify(newer)}}`,
    ]) expect(readTeam(AT, envelope, revisions)).toBeNull()
    expect(() => runEnvelope(JSON.stringify(newer), null, 3)).toThrow(/Update Mango/)
    expect(() => wrapRun(JSON.stringify(newer), null, AT)).toThrow(/Update Mango/)
  })
})

describe('what the phone writes, the coordinator takes', () => {
  it('a running run: the person\'s message and plan approval reach the coordinator through the inbox, and the run goes on', { timeout: 30_000 }, async () => {
    const h = home(t)
    const o = record()
    handOver(h, o)
    const w = world()
    const running = runCoordinator(h, o.id, w)
    await saved(h, o.id, x => !!pendingPlan(x))
    const b = phone(h)
    const team = async () => (await b.teamRuns(PHONE)).find((x: TeamRun) => x.run.id === o.id)!
    const live = await team()
    expect(live.driver).toBe('environment')
    expect(live.run.status).toBe('running')
    await b.teamAction(PHONE, { kind: 'steer', team: live, text: 'Keep the checkout page in English.', payload: { kind: 'message' } })
    const plan = pendingPlan(live.run)!
    // Resolves only once the coordinator's receipt says it accepted the answer.
    await b.teamAction(PHONE, { kind: 'steer', team: await team(), payload: { kind: 'answer', id: plan.id, revision: plan.revision, answer: '', action: 'approve' } })
    const end = await running
    expect(end.end).toBe('done')
    const after = readRun(h, o.id)
    expect(after.plan?.approved).toBe(after.plan?.revision)
    expect(after.messages?.find(m => m.text === 'Keep the checkout page in English.')?.answered).toBeTruthy()
    expect(after.receipts?.filter(r => r.accepted).length).toBeGreaterThanOrEqual(1)
  })

  it('a paused run: the answer the phone saves is a copy the next coordinator accepts and drives on', { timeout: 30_000 }, async () => {
    const h = home(t)
    const o = record()
    handOver(h, o)
    const w = world()
    // The person pauses while the plan waits for approval.
    const first = runCoordinator(h, o.id, w)
    await saved(h, o.id, x => !!pendingPlan(x))
    control(h, o.id, 'pause')
    expect((await first).end).toBe('paused')
    const b = phone(h)
    const paused = (await b.teamRuns(PHONE)).find(x => x.run.id === o.id)!
    expect(paused.run.status).toBe('paused')
    const plan = pendingPlan(paused.run)!
    const rev = paused.rev
    await b.teamAction(PHONE, { kind: 'steer', team: paused, payload: { kind: 'answer', id: plan.id, revision: plan.revision, answer: '', action: 'approve' } })
    const written = readRun(h, o.id)
    expect(written.status).toBe('paused')
    expect(written.plan?.approved).toBe(written.plan?.revision)
    expect(written.revision).toBeGreaterThan(o.revision ?? 0)
    expect(Number(readFileSync(join(h, '.local/share/mango/runs', o.id + '.at'), 'utf8').split('\n')[0])).toBeGreaterThan(rev)
    // Resume (here without the phone's launcher, which needs setsid and flock): the copy is accepted and driven to the end.
    written.status = 'running'
    handOver(h, written)
    const end = await runCoordinator(h, o.id, w)
    expect(end.end).toBe('done')
    expect(readRun(h, o.id).decisions?.filter(d => d.kind === 'plan')).toHaveLength(1)
  })

  it('a goal, a message to one persona, one about a task and an answer give the record the reducers give', { timeout: 30_000 }, async () => {
    const h = home(t)
    const o = record()
    o.status = 'draft'
    expect(setWorkerGroups(o, [{ id: 'builders', count: 2, ...D }])).toBe(true)
    o.status = 'running'
    handOver(h, o)
    const running = runCoordinator(h, o.id, world())
    // Asleep on the plan's approval: nothing but what the phone sends changes the record.
    await saved(h, o.id, x => !!pendingPlan(x))
    const b = phone(h)
    const team = async () => (await b.teamRuns(PHONE)).find(x => x.run.id === o.id)!
    /** What the message itself says and changes; without what the team did about it since. */
    const taken = (x: Orchestration) => ({ goal: x.goal, policy: x.policy,
      messages: x.messages?.map(({ id, text, goal, recipient, task }) => ({ id, text, goal, recipient, task })) })
    const all = (x: Orchestration) => ({ ...taken(x), plan: x.plan, decisions: x.decisions, phases: x.phases, checks: x.checks, outcome: x.outcome })
    /** Sends it, and gives the record the coordinator saved with it and the one the reducers make of the record before. */
    const send = async (over: Omit<SteerAction, 'kind' | 'team'>) => {
      const action: SteerAction = { kind: 'steer', team: await team(), ...over }
      const reduced = readRun(h, o.id)
      const had = new Set(reduced.messages?.map(m => m.id))
      await b.teamAction(PHONE, action)
      const isNew = (m: { id: string }) => !had.has(m.id)
      await saved(h, o.id, x => !!x.messages?.some(isNew))
      const record = readRun(h, o.id)
      const { id } = record.messages!.find(isNew)!
      expect(id).toMatch(/^msg-[a-z0-9]+$/)
      applySteer(reduced, action, id, 0)
      return { record, reduced }
    }
    // Neither of these wakes a run that waits for the plan's approval: the whole record can be compared.
    const one = await send({ text: 'Look at the receipts first', payload: { kind: 'message', recipient: 'r0' } })
    expect(all(one.record)).toEqual(all(one.reduced))
    expect(one.record.messages?.at(-1)).toMatchObject({ recipient: 'r0' })
    const task = one.record.phases[0]!.tasks![0]!.id
    const about = await send({ text: 'Keep this one small', payload: { kind: 'message', task } })
    expect(all(about.record)).toEqual(all(about.reduced))
    expect(about.record.messages?.at(-1)?.task).toBe(task)
    // A new goal makes the lead look at the plan again at once.
    const goal = 'A small shop\n\n' + 'With receipts. '.repeat(400).trim()
    const edited = await send({ text: goal, goal: true })
    expect(taken(edited.record)).toEqual(taken(edited.reduced))
    expect(edited.record.goal).toBe(goal)
    const asked = await saved(h, o.id, x => !!pendingPlan(x) && x.messages!.every(m => m.recipient || !!m.answered)).then(() => readRun(h, o.id))
    const plan = pendingPlan(asked)!
    const answer: SteerAction = { kind: 'steer', team: await team(), payload: { kind: 'answer', id: plan.id, revision: plan.revision, answer: 'Go on', action: 'approve' } }
    await b.teamAction(PHONE, answer)
    applySteer(asked, answer, 'x', 0)
    const done = readRun(h, o.id)
    const settled = (x: Orchestration) => ({ approved: x.plan?.approved, decision: { ...x.decisions?.find(d => d.id === plan.id), answeredAt: 0, deliveredAt: 0 } })
    expect(settled(done)).toEqual(settled(asked))
    expect(done.decisions?.find(d => d.id === plan.id)).toMatchObject({ status: 'answered', answer: 'Go on', action: 'approve' })
    expect(done.receipts?.at(-1)?.accepted).toBe(true)
    control(h, o.id, 'stop')
    await running
  })

  it('writes the inbox file the desktop writes, field by field', { timeout: 30_000 }, async () => {
    const h = home(t)
    const o = record()
    o.phases = [{ id: 'p1', title: 'Shop', goal: 'Shop', status: 'working', rounds: [], tasks: [{ id: 'k1', persona: 'lead', title: 'Page', brief: 'Page', status: 'working' }] }]
    o.planned = true
    o.settings.planFirst = false
    handOver(h, o)
    const own = join(h, '.local/share/mango/coordinator')
    mkdirSync(own, { recursive: true })
    const fresh = () => writeFileSync(join(own, o.id + '.alive'), '')
    fresh()
    const b = phone(h)
    const live = (await b.teamRuns(PHONE)).find(x => x.run.id === o.id)!
    expect(live.driver).toBe('environment')
    const file = { id: 'a1', path: '/home/agent/.local/share/mango/attachments/a1/shot.png', name: 'shot.png', kind: 'image' as const, mime: 'image/png', size: 3 }
    const sent = async (over: Omit<SteerAction, 'kind' | 'team'>) => {
      const box = join(own, o.id + '.inbox')
      rmSync(box, { recursive: true, force: true })
      await b.teamAction(PHONE, { kind: 'steer', team: live, ...over })
      const files = readdirSync(box)
      expect(files).toHaveLength(1)
      const m = JSON.parse(readFileSync(join(box, files[0]!), 'utf8'))
      expect(files[0]).toBe(m.id + '.json')
      expect(m.id).toMatch(/^[A-Za-z0-9-]{1,64}$/)
      expect(Object.keys(m).sort()).toEqual(['goal', 'id', 'payload', 'steer', 'text', 'v'])
      const { id, ...rest } = m
      return rest
    }
    const quoted = 'It\'s "done"; $(rm -rf /)\nnext line'
    expect(await sent({ text: `  ${quoted} ` })).toEqual({ v: 1, text: quoted, goal: false, steer: false, payload: { kind: 'message' } })
    expect(await sent({ text: 'Now', now: true })).toEqual({ v: 1, text: 'Now', goal: false, steer: true, payload: { kind: 'message' } })
    expect(await sent({ text: 'New goal', goal: true, now: true })).toEqual({ v: 1, text: 'New goal', goal: true, steer: true, payload: { kind: 'message' } })
    expect(await sent({ text: 'You', now: true, payload: { kind: 'message', recipient: 'r0', task: 'k1' } }))
      .toEqual({ v: 1, text: 'You', goal: false, steer: false, payload: { kind: 'message', recipient: 'r0', task: 'k1' } })
    expect(await sent({ text: 'See', now: true, payload: { kind: 'message', attachments: [file] } }))
      .toEqual({ v: 1, text: 'See', goal: false, steer: false, payload: { kind: 'message', attachments: [file] } })
    // Refused before anything is sent.
    rmSync(join(own, o.id + '.inbox'), { recursive: true, force: true })
    const say = (over: Omit<SteerAction, 'kind' | 'team'>) => b.teamAction(PHONE, { kind: 'steer', team: live, ...over })
    await expect(say({ text: 'x'.repeat(4001) })).rejects.toThrow(REFUSED.messageLong)
    await expect(say({ text: 'x'.repeat(20_001), goal: true })).rejects.toThrow(REFUSED.goalLong)
    await expect(say({ text: 'x', payload: { kind: 'message', recipient: 'gone' } })).rejects.toThrow(REFUSED.message)
    await expect(say({ payload: { kind: 'answer', id: 'gone', revision: 0, answer: '', action: 'approve' } })).rejects.toThrow(REFUSED.answer)
    await expect(b.teamAction(PHONE, { kind: 'change', team: live, change: o => patchRun(o, { title: 'New' }) })).rejects.toThrow(REFUSED.driven)
    expect(() => readdirSync(join(own, o.id + '.inbox'))).toThrow()
  })

  it('changes a paused, failed or finished run on its revision, and never one driven elsewhere or alive again', { timeout: 30_000 }, async () => {
    const h = home(t)
    const b = phone(h)
    const read = async (id: string) => (await b.teamRuns(PHONE)).find(x => x.run.id === id)!
    for (const status of ['paused', 'failed', 'done'] as const) {
      const o = { ...record(), id: 'o-' + status, status }
      handOver(h, o)
      const seen = await read(o.id)
      await b.teamAction(PHONE, { kind: 'steer', team: seen, text: 'Add receipts', goal: true })
      const after = await read(o.id)
      expect(after.run).toMatchObject({ goal: 'Add receipts', status: status === 'done' ? 'paused' : status })
      expect(after.rev).toBeGreaterThan(seen.rev)
      // The copy seen before is stale now.
      await expect(b.teamAction(PHONE, { kind: 'steer', team: seen, text: 'Again' })).rejects.toThrow(REFUSED.changed)
      await expect(b.teamAction(PHONE, { kind: 'change', team: seen, change: o => patchRun(o, { title: 'Old' }) })).rejects.toThrow(REFUSED.changed)
      await b.teamAction(PHONE, { kind: 'change', team: after, change: o => patchRun(o, { title: 'Receipts' }) && putAway()(o) })
      const put = await read(o.id)
      expect(put.run).toMatchObject({ title: 'Receipts', archived: true })
      mkdirSync(join(h, '.local/share/mango/coordinator'), { recursive: true })
      // A coordinator that started meanwhile keeps the record: the script refuses, whatever the phone read.
      writeFileSync(join(h, '.local/share/mango/coordinator', o.id + '.alive'), '')
      await expect(b.teamAction(PHONE, { kind: 'change', team: put, change: putAway(false) })).rejects.toThrow(REFUSED.driven)
      expect(readRun(h, o.id).archived).toBe(true)
    }
    const away = { ...record(), id: 'o-away' }
    writeFileSync(join(h, '.local/share/mango/runs/o-away.json'), runEnvelope(JSON.stringify(away), 'studio', 2))
    writeFileSync(join(h, '.local/share/mango/runs/o-away.at'), Date.now() + '\n')
    const elsewhere = await read('o-away')
    const was = readFileSync(join(h, '.local/share/mango/runs/o-away.json'), 'utf8')
    for (const action of [{ kind: 'steer', team: elsewhere, text: 'Hi' }, { kind: 'pause', team: elsewhere }, { kind: 'stop', team: elsewhere },
      { kind: 'change', team: elsewhere, change: (o: Orchestration) => patchRun(o, { title: 'Mine' }) }] as const) {
      await expect(b.teamAction(PHONE, action)).rejects.toThrow(REFUSED.elsewhere)
    }
    expect(readFileSync(join(h, '.local/share/mango/runs/o-away.json'), 'utf8')).toBe(was)
  })

  it('saves a run with the desktop\'s own script', () => {
    const rust = readFileSync(join(__dirname, '../../../src-tauri/src/chats_remote.rs'), 'utf8').replace(/\r\n/g, '\n')
    expect(/const RUN_PUT: &str = r#"([\s\S]*?)"#;/.exec(rust)?.[1]).toBe(RUN_PUT)
  })
})
