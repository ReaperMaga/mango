/**
 * The phone and the environment's coordinator agree on runs: which envelopes the phone reads (a legacy run of format 1,
 * the current format 2, and nothing newer than it knows), and what it writes is taken by the coordinator's own rules.
 * The phone's real backend runs over a fake SSH that executes its commands with `sh` in a scratch HOME (in place of
 * /home/agent), so its own scripts write the run and the inbox, and a real coordinator (`tests/runDrivers.ts`, fake
 * CLIs) reads them.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RunOptions, SshApi } from '@/ssh/types'
import { createSshBackend } from './sshBackend'
import { readTeam, type TeamRun } from './teams'
import type { Env } from './types'
import type { Orchestration } from '~/types/orchestration'
import { newOrchestration, newPersona, startRun } from '~/utils/orchestration'
import { runEnvelope, wrapRun } from '~/utils/sharedRuns'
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
})
