import { beforeAll, describe, expect, it } from 'vitest'
import { canRecheck, nextJob, normalizeOrchestration, titleOf } from '~/utils/orchestration'
import { runOutcome } from '~/utils/runFacts'
import { evidenceKind } from '~/utils/runEvidenceView'
import { projectRun } from '~/utils/runGraph'
import { runSteps } from '~/utils/runSteps'
import { patchRun } from '~/utils/runDraft'
import { captureGroups, capturesOf, splitPatch } from '~/utils/runWorkspace'
import { ENVIRONMENT, wrapRun } from '~/utils/sharedRuns'
import type { Orchestration } from '~/types/orchestration'
import type { Thread } from '~/types/chat'
import { parseShared } from './chatSyncCore'
import { createMockBackend } from './mockBackend'
import { MOCK_RUNS, MOCK_RUNS_PATH, createMockRuns, mockRunId, parseMockRuns, type MockRun } from './mockRuns'
import { REFUSED, putAway, readTeam, type TeamRun } from './teams'

const AT = { hostId: 'mock-forge', instance: 'dev' }
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

describe('the simulated runs', () => {
  let all: Record<MockRun, TeamRun>
  beforeAll(async () => {
    const list = await createMockBackend(null, MOCK_RUNS).teamRuns(MOCK_RUNS_PATH)
    all = Object.fromEntries(MOCK_RUNS.map(name => [name, list.find(t => t.run.id === mockRunId(name))!])) as typeof all
  })

  it('come from the address, none without it', async () => {
    expect(parseMockRuns('?runs=work')).toEqual(['work'])
    expect(parseMockRuns('?mock=slow&runs=review,done,nothing')).toEqual(['review', 'done'])
    expect(parseMockRuns('?runs=all')).toEqual([...MOCK_RUNS])
    for (const none of [undefined, '', '?runs=', '?runs=ALL']) expect(parseMockRuns(none)).toEqual([])
    expect(await createMockBackend().teamRuns(AT)).toEqual([])
  })

  it('are each in the state their name says', () => {
    const pending = (name: MockRun) => all[name].run.decisions?.filter(d => d.status === 'pending').map(d => d.kind)
    const is = (name: MockRun, status: Orchestration['status'], result: string) => expect([name, all[name].run.status, runOutcome(all[name].run)]).toEqual([name, status, result])
    is('plan', 'running', 'running')
    expect(all.plan.run.phases).toEqual([])
    is('approval', 'running', 'running')
    expect(pending('approval')).toEqual(['plan'])
    is('work', 'running', 'running')
    expect(all.work.run.phases[1]!.tasks!.map(t => t.status)).toEqual(['working', 'working', 'working', 'pending'])
    is('review', 'running', 'running')
    const under = all.review.run.phases[1]!
    expect(under.rounds).toHaveLength(2)
    expect(under.rounds[0]!.fixed).toBeTruthy()
    const found = under.rounds[0]!.reviews.flatMap(v => v.findings).map(f => f.status)
    expect(found).toContain('open')
    expect(found).toContain('fixed')
    is('question', 'running', 'running')
    expect(pending('question')).toEqual(['question'])
    expect(all.question.run.decisions![0]!.options).toHaveLength(3)
    is('signoff', 'running', 'running')
    expect(pending('signoff')).toEqual(['closure'])
    is('paused', 'paused', 'paused')
    is('failed', 'failed', 'failed')
    is('notmet', 'paused', 'incomplete')
    expect(canRecheck(all.notmet.run)).toBe(true)
    is('done', 'done', 'complete')
    is('elsewhere', 'running', 'running')
    expect(all.elsewhere).toMatchObject({ driver: 'studio-desktop', run: { settings: { where: 'here' } } })
    is('legacy', 'done', 'complete')
    expect(all.legacy.run.format).toBeUndefined()
  })

  it('show a finished run with everything it can have', () => {
    const { run } = all.done
    expect(run.summary).toContain('pull request')
    expect(run.phases.map(p => p.delivery?.pull?.url)).toEqual([140, 141].map(n => `https://github.com/acme/shop-api/pull/${n}`))
    expect(new Set(run.phases.flatMap(p => p.evidence!.map(e => evidenceKind(p, e)))))
      .toEqual(new Set(['observed', 'failed', 'reused', 'reported', 'manual', 'stale', 'interrupted', 'unavailable']))
    const shots = [...run.phases.map(p => p.screenshot), ...run.phases.flatMap(p => p.tasks!.map(t => t.screenshot))].filter(s => !!s)
    expect(shots.some(s => s.file)).toBe(true)
    expect(shots.some(s => !s.file && s.caption)).toBe(true)
    // A picture before and after, and files of every kind that the shared reader takes back.
    expect(captureGroups(capturesOf(run)).map(g => g.length).sort()).toEqual([1, 1, 2])
    const patches = run.phases.flatMap(p => splitPatch(p.changes!))
    expect(patches.map(p => p.file)).toEqual(run.phases.flatMap(p => p.changes!.files))
    expect(patches.every(p => p.added + p.deleted > 0)).toBe(true)
    expect(run.attempts!.every(a => a.endedAt! >= a.startedAt)).toBe(true)
    expect(run.attempts!.some(a => a.tokensIn)).toBe(true)
  })

  it('include long names, long goals and many reviewers', () => {
    const runs = Object.values(all).map(t => t.run)
    expect(Math.max(...runs.map(o => titleOf(o).length))).toBeGreaterThan(100)
    expect(Math.max(...runs.map(o => o.goal.length))).toBeGreaterThan(1200)
    expect(Math.max(...runs.map(o => o.personas.filter(p => p.role === 'reviewer').length))).toBe(8)
  })

  for (const name of MOCK_RUNS) it(`${name}: is a record a real environment could hold, and draws`, () => {
    const t = all[name]
    expect(readTeam(MOCK_RUNS_PATH, wrapRun(JSON.stringify(t.run), t.driver, AT), new Map([[t.run.id, t.rev]]))).toEqual(t)
    if (t.run.status !== 'running') expect(clone(normalizeOrchestration(clone(t.run)))).toEqual(clone(t.run))
    expect(t.run.observationsPartial).toBeUndefined()
    const now = Date.now()
    expect(t.run.updatedAt).toBeLessThanOrEqual(now)
    expect(t.run.createdAt).toBeGreaterThan(now - 90 * 24 * 60 * 60_000)
    const view = projectRun(t.run, { now, freshness: 'local', observedAt: null })
    expect(runSteps(t.run, view.graph, view.live).all.size).toBeGreaterThan(0)
  })

  it('bring one chat per persona that worked, stable over reloads', async () => {
    const b = createMockBackend(null, ['work', 'done'])
    const ids = (await b.chatsList(AT)).map(c => c.id).filter(id => id.startsWith('o-mock-'))
    const chats = (await b.chatsFetch(AT, ids)).map(json => parseShared(json, AT)!)
    for (const name of ['work', 'done'] as const) {
      const { run } = all[name]
      expect(ids).toEqual(expect.arrayContaining(Object.values(run.chats)))
      for (const [persona, chat] of Object.entries(run.chats)) {
        expect(chats.find(t => t.id === chat)).toMatchObject({ simulated: true, team: { run: run.id, persona }, projectPath: MOCK_RUNS_PATH })
      }
    }
    expect(Object.keys(all.done.run.chats).sort()).toEqual(all.done.run.personas.map(p => p.id).sort())
  })
})

/** The runs with a team that answers in a few milliseconds. */
function live(...names: MockRun[]) {
  const chats = new Map<string, Thread>()
  let pulls = 140
  const runs = createMockRuns(names, { pace: () => 5, pull: () => pulls++, chat: t => void chats.set(t.id, clone(t)) })
  let n = 0
  const get = async (name: MockRun | string) => (await runs.list(MOCK_RUNS_PATH)).find(t => t.run.id === (MOCK_RUNS.includes(name as MockRun) ? mockRunId(name as MockRun) : name))!
  return {
    runs, chats, get,
    act: (action: Parameters<typeof runs.act>[1]) => runs.act(MOCK_RUNS_PATH, action, () => 'id' + ++n),
    async until(name: MockRun | string, ok: (t: TeamRun) => boolean) {
      for (let i = 0; i < 400; i++) {
        const t = await get(name)
        if (ok(t)) return t
        await new Promise(r => setTimeout(r, 10))
      }
      throw new Error('Never happened: ' + JSON.stringify((await get(name)).run.events.slice(-5)))
    },
  }
}

describe('acting on a simulated run', () => {
  it('stays as it is until someone acts, and what is read is a copy', async () => {
    const m = live('work')
    const seen = await m.get('work')
    seen.run.title = 'Changed'
    await new Promise(r => setTimeout(r, 60))
    const later = await m.get('work')
    expect(later.rev).toBe(seen.rev)
    expect(later.run.title).toBe('Order search')
  })

  it('answers a message to a team at work, marked simulated', async () => {
    const m = live('work')
    await m.act({ kind: 'steer', team: await m.get('work'), text: 'Also search by phone number' })
    const { run, driver } = await m.until('work', t => !!t.run.messages?.[0]?.answered)
    expect(driver).toBe(ENVIRONMENT)
    expect(run.messages![0]!.answer).toMatch(/simulated/i)
    expect(run.events.some(e => e.kind === 'paused')).toBe(false)
  })

  it('takes a new goal, an answer and a plan approval, and goes on', async () => {
    const m = live('approval', 'question', 'signoff')
    const goal = await m.get('approval')
    await m.act({ kind: 'steer', team: goal, text: 'Only the export', goal: true })
    expect((await m.get('approval')).run.goal).toBe('Only the export')
    for (const [name, action] of [['question', 'answer'], ['signoff', 'approve']] as const) {
      const team = await m.get(name)
      const d = team.run.decisions!.find(d => d.status === 'pending')!
      await m.act({ kind: 'steer', team, payload: { kind: 'answer', id: d.id, revision: d.revision, answer: 'Postmark', action } })
      const now = await m.until(name, t => t.run.status === 'done')
      expect(now.run.decisions!.find(x => x.id === d.id)).toMatchObject({ status: 'answered', action })
      expect(now.run.receipts?.at(-1)?.accepted).toBe(true)
      await expect(m.act({ kind: 'steer', team: now, payload: { kind: 'answer', id: d.id, revision: d.revision, answer: 'x', action } })).rejects.toThrow(REFUSED.answer)
    }
  })

  it('pauses, stops and resumes', async () => {
    const m = live('work', 'review', 'approval', 'paused', 'failed')
    await m.act({ kind: 'pause', team: await m.get('work') })
    expect((await m.get('work')).run).toMatchObject({ status: 'paused' })
    expect((await m.get('work')).run.attempts!.some(a => a.status === 'running')).toBe(false)
    await m.act({ kind: 'stop', team: await m.get('review') })
    expect(runOutcome((await m.get('review')).run)).toBe('stopped')
    await m.act({ kind: 'stop', team: await m.get('approval') })
    expect((await m.get('approval')).run).toMatchObject({ status: 'paused', noteCode: { code: 'stopped' } })
    for (const name of ['paused', 'failed'] as const) {
      await m.act({ kind: 'resume', team: await m.get(name) })
      expect((await m.get(name)).run.status).toBe('running')
      expect(runOutcome((await m.until(name, t => t.run.status === 'done')).run)).toBe('complete')
    }
    // No chat is left saying its agent works.
    expect([...m.chats.values()].filter(t => ['o-mock-paused', 'o-mock-failed', 'o-mock-work'].includes(t.team!.run) && t.status === 'running')).toEqual([])
  })

  it('stops a turn that is going', async () => {
    const m = live('paused')
    await m.act({ kind: 'resume', team: await m.get('paused') })
    await m.act({ kind: 'stop', team: await m.get('paused') })
    const { run } = await m.until('paused', t => t.run.status === 'paused')
    expect(run.noteCode?.code).toBe('stopped')
  })

  it('checks once more when asked, and follows a finished run\'s new message only after Resume', async () => {
    const m = live('notmet', 'done')
    await m.act({ kind: 'resume', team: await m.get('notmet'), recheck: true })
    expect((await m.until('notmet', t => t.run.status === 'done')).run.lastCheck).toBe('complete')
    await m.act({ kind: 'steer', team: await m.get('done'), text: 'Add a phase for partial refunds' })
    const queued = await m.get('done')
    expect(queued.run.status).toBe('paused')
    expect(nextJob(queued.run).kind).toBe('steer')
    await m.act({ kind: 'resume', team: queued })
    const { run } = await m.until('done', t => t.run.status !== 'running')
    expect([run.status, run.note]).toEqual(['done', undefined])
    expect(run.phases).toHaveLength(3)
    expect(run.phases[2]!.delivery?.pull?.number).toBe(142)
  })

  it('refuses what the real one refuses', async () => {
    const m = live('elsewhere', 'legacy', 'work')
    const away = await m.get('elsewhere')
    for (const action of [{ kind: 'steer', team: away, text: 'Hi' }, { kind: 'pause', team: away }, { kind: 'change', team: away, change: (o: Orchestration) => patchRun(o, { title: 'x' }) }] as const) {
      await expect(m.act(action)).rejects.toThrow(REFUSED.elsewhere)
    }
    const old = await m.get('legacy')
    await m.act({ kind: 'change', team: old, change: o => patchRun(o, { title: 'Codes' }) && putAway()(o) })
    expect((await m.get('legacy')).run).toMatchObject({ title: 'Codes', archived: true })
    await expect(m.act({ kind: 'change', team: old, change: o => patchRun(o, { title: 'Late' }) })).rejects.toThrow(REFUSED.changed)
    const team = await m.get('work')
    await expect(m.act({ kind: 'steer', team, text: 'x'.repeat(4001) })).rejects.toThrow(REFUSED.messageLong)
    await expect(m.act({ kind: 'change', team, change: o => patchRun(o, { title: 'x' }) })).rejects.toThrow(REFUSED.driven)
  })

  it('plays a new run from its plan to the end', async () => {
    const m = live('plan')
    const draft = clone((await m.get('plan')).run)
    Object.assign(draft, { id: 'o-new', status: 'draft', attempts: [], events: [], chats: {} })
    delete draft.startedAt
    await m.act({ kind: 'start', run: draft })
    await expect(m.act({ kind: 'start', run: draft })).rejects.toThrow(REFUSED.changed)
    const { run } = await m.until('o-new', t => t.run.status === 'done')
    expect(run.phases.length).toBeGreaterThan(1)
    expect(run.summary).toMatch(/simulated/i)
  })
})
