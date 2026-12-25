import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Orchestration, Phase } from '~/types/orchestration'
import { applyInboxAction } from '~/utils/runInbox'
import type { Step } from '~/utils/runSteps'
import { createMockBackend } from '@/remote/mockBackend'
import { MOCK_RUNS, MOCK_RUNS_PATH, mockRunId, type MockRun } from '@/remote/mockRuns'
import { heldSteer, inboxFile, type SteerAction, type TeamRun } from '@/remote/teams'
import { runData } from '../data'
import type { RunDraft } from '../view'
import { canComment, canConfirm, canSteer, draftAbout, filePatches, fileRows, provenChecks, plannedTasks } from './facts'

// The stores bring React Native; the facts are worked out without them.
vi.mock('@/state/threads', () => ({ useThreads: () => undefined }))

let all: Record<MockRun, TeamRun>
const data = (team: TeamRun) => runData(team, { now: team.run.updatedAt, freshness: 'remote-current', observedAt: team.run.updatedAt })
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
beforeAll(async () => {
  const list = await createMockBackend(null, MOCK_RUNS).teamRuns(MOCK_RUNS_PATH)
  all = Object.fromEntries(MOCK_RUNS.map(name => [name, list.find(t => t.run.id === mockRunId(name))!])) as typeof all
})

describe('a phase\'s checks', () => {
  it('say how each was proven and list what belongs to none', () => {
    const { run } = all.done
    const checks = run.phases.map(p => provenChecks(run, p))
    expect(checks[1]!.rows.map(r => r.says)).toContain('teamUI.proof.observed')
    expect(checks.flatMap(c => c.rows.map(r => r.says))).toContain('teamUI.proof.manual')
    expect(checks[1]!.proven).toBe(checks[1]!.rows.filter(r => r.state === 'passed').length)
    expect(checks[1]!.others.length).toBeGreaterThan(3)
    const one = run.phases[1]!.criteria![0]!.id
    expect(provenChecks(run, run.phases[1]!, [one])).toMatchObject({ rows: [{ criterion: { id: one } }], named: [], others: [] })
  })

  it('of an older plan are only named', () => {
    const phase = { id: 'p', checks: ['It works'], rounds: [] } as unknown as Phase
    expect(provenChecks({ phases: [phase] } as Orchestration, phase)).toMatchObject({ rows: [], named: ['It works'], proven: 0 })
  })
})

describe('what the person may do', () => {
  it('only where this phone may write', () => {
    expect(canSteer(data(all.work))).toBe(true)
    expect(canSteer(data(all.paused))).toBe(true)
    for (const name of ['elsewhere', 'legacy'] as const) expect([name, canSteer(data(all[name]))]).toEqual([name, false])
    expect(canSteer(data({ ...all.work, driver: null }))).toBe(false)
    // Wherever the dock takes a message, a resting run too.
    for (const name of ['work', 'paused', 'failed', 'done'] as const) expect([name, canComment(data(all[name]))]).toEqual([name, true])
    expect(canComment(data(all.elsewhere))).toBe(false)
    const provider = { ...all.work, run: { ...all.work.run, personas: all.work.run.personas.map((p, i) => (i ? p : { ...p, agent: 'deepseek' as const })) } }
    expect([canSteer(data(provider)), canComment(data(provider))]).toEqual([false, false])
    // What the lead gets while a question waits answers it; a reviewer can still be written to.
    expect(canComment(data(all.question))).toBe(false)
    expect(canComment(data(all.question), { kind: 'review', who: 'r1' } as Step)).toBe(true)
  })

  it('confirms only a manual check of a phase that is not over', () => {
    const { run } = all.signoff
    const phase = run.phases[0]!
    const manual = phase.criteria!.find(c => c.method === 'manual')!
    expect(canConfirm(data(all.signoff), phase, manual)).toBe(true)
    expect(canConfirm(data(all.signoff), phase, phase.criteria!.find(c => c.method === 'test')!)).toBe(false)
    expect(canConfirm(data(all.signoff), { ...phase, status: 'done' }, manual)).toBe(false)
    expect(canConfirm(data({ ...all.signoff, driver: 'laptop' }), phase, manual)).toBe(false)
    const personas = run.personas.map(p => ({ ...p, agent: 'deepseek' as const }))
    expect(canConfirm(data({ ...all.signoff, run: { ...run, personas } }), phase, manual)).toBe(false)
  })
})

describe('a check confirmed on the phone', () => {
  const action = (team: TeamRun, revision?: number): SteerAction => {
    const phase = team.run.phases[0]!
    const id = phase.criteria!.find(c => c.method === 'manual')!.id
    return { kind: 'steer', team, payload: { kind: 'criterion', phase: phase.id, revision: revision ?? phase.revision ?? 0, id, summary: 'Tried it.', attachments: [] } }
  }

  it('is the file the desktop sends, and the shared reducer takes it', () => {
    const team = all.signoff
    const act = action(team)
    const file = inboxFile(team, act, 'msg-1')
    expect(file).toEqual({ v: 1, id: 'msg-1', text: 'criterion', goal: false, steer: false, payload: act.payload })
    const run = copy(team.run)
    expect(applyInboxAction(run, file.payload, file.id)).toBe(true)
    const phase = run.phases[0]!
    expect(provenChecks(run, phase).rows.find(r => r.criterion.method === 'manual')).toMatchObject({ state: 'passed', says: 'teamUI.proof.manual' })
    expect(phase.evidence!.at(-1)).toMatchObject({ actor: 'user', source: 'manual', summary: 'Tried it.' })
  })

  it('is saved into a run at rest without starting it', () => {
    const team: TeamRun = { ...all.signoff, driver: null, run: { ...copy(all.signoff.run), status: 'paused' } }
    const saved = heldSteer(team, action(team), 'msg-2')
    expect(saved.status).toBe('paused')
    expect(saved.phases[0]!.criteria!.find(c => c.method === 'manual')!.result).toBe('passed')
  })

  it('is refused once the phase has moved on', () => {
    const team = all.signoff
    expect(() => inboxFile(team, action(team, (team.run.phases[0]!.revision ?? 0) + 1), 'msg-3')).toThrow('changed')
  })
})

describe('a message begun about a step', () => {
  const draft: RunDraft = { text: '', to: 'w1', task: 'old', now: true }
  it('goes with its task, to its reviewer, or names what it is about', () => {
    const steps = [...data(all.review).steps.all.values()]
    const task = steps.find(s => s.kind === 'task')!
    const review = steps.find(s => s.kind === 'review')!
    expect(draftAbout(draft, task, 'Task')).toEqual({ text: '', to: '', task: task.task, now: false })
    expect(draftAbout(draft, review, 'Review')).toEqual({ text: 'Review: ', to: review.who, task: '', now: false })
    expect(draftAbout(draft, undefined, 'Refund model')).toEqual({ text: 'Refund model: ', to: '', task: '', now: false })
    expect(draftAbout({ ...draft, text: 'Wait' }, undefined, 'Refund model').text).toBe('Wait')
  })
})

it('plans tasks in the order they can start', () => {
  const d = data(all.approval)
  const phase = d.run.phases[0]!
  const rows = plannedTasks(d.steps.phases[0]!, phase)
  expect(rows.map(r => r.task.id).sort()).toEqual(phase.tasks!.map(t => t.id).sort())
  expect(rows.at(-1)!.after).toHaveLength(2)
  for (const [i, r] of rows.entries()) for (const a of r.after) expect(rows.findIndex(x => x.task === a)).toBeLessThan(i)
})

it('names each changed file with its part of the patch', () => {
  const patch = [
    'diff --git a/src/new.ts b/src/new.ts', 'new file mode 100644', '--- /dev/null', '+++ b/src/new.ts', '@@ -0,0 +1 @@', '+one', '',
  ].join('\n')
  const rows = fileRows({ files: ['src/new.ts', 'readme.md'], patch } as Parameters<typeof fileRows>[0])
  expect(rows).toMatchObject([{ path: 'src/new.ts', name: 'new.ts', folder: 'src', kind: 'A' }, { name: 'readme.md', folder: '', kind: 'M', patch: '' }])
  expect(rows[0]!.patch).toContain('+one')
  expect(fileRows(undefined)).toEqual([])
})

it('finds what was saved of a file in every phase that changed it', () => {
  const part = (path: string, line: string) => [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, '@@ -1 +1 @@', '-old', `+${line}`, ''].join('\n')
  const phase = (id: string, files: string[], patch: string) => ({ id, changes: { files, patch } }) as unknown as Phase
  const phases = [phase('p1', ['a.ts', 'b.ts'], part('a.ts', 'one') + part('b.ts', 'other')), phase('p2', ['b.ts'], part('b.ts', 'two')), phase('p3', ['a.ts'], ''), { id: 'p4' } as Phase]
  const found = filePatches(phases, 'a.ts')
  expect(found.map(f => f.phase.id)).toEqual(['p1', 'p3'])
  expect(found[0]!.patch).toContain('+one')
  expect(found[0]!.patch).not.toContain('+other')
  // Named, but nothing of it was saved: the sheet says so.
  expect(found[1]!.patch).toBe('')
  expect(filePatches(phases, 'c.ts')).toEqual([])
})
