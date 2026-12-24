import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Attachment } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { GOAL_MAX, addMessage, normalizeOrchestration } from '~/utils/orchestration'
import { changeRunPersona, patchRun } from '~/utils/runDraft'
import { setWorkerGroups } from '~/utils/runWorkflow'
import { t } from '@/i18n'
import { createMockBackend } from '@/remote/mockBackend'
import { MOCK_RUNS, MOCK_RUNS_PATH, mockRunId, type MockRun } from '@/remote/mockRuns'
import { REFUSED, heldChange, heldSteer, inboxFile, putAway, type TeamRun } from '@/remote/teams'
import { keyOfText } from '@/i18n/ofText'
import { runData } from '../data'
import { breaksTeam, changes, editAction, withEdits, type Edit } from './edits'
import { mayEdit, menuEntries } from './entries'
import { goalAction, goalDraft, goalProblem, pristine } from './goal'
import { made, members, numbers, openFindings, workerLoad } from './people'

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }))
// The stores bring React Native; what is tested here is worked out without them.
vi.mock('@/state/threads', () => ({ useThreads: () => undefined }))

let all: Record<MockRun, TeamRun>
const data = (team: TeamRun) => runData(team, { now: team.run.updatedAt, freshness: 'remote-current', observedAt: team.run.updatedAt })
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
beforeAll(async () => {
  const list = await createMockBackend(null, MOCK_RUNS).teamRuns(MOCK_RUNS_PATH)
  all = Object.fromEntries(MOCK_RUNS.map(name => [name, list.find(x => x.run.id === mockRunId(name))!])) as typeof all
})

describe('the menu', () => {
  const ids = (team: TeamRun, others = true, folds = {}) =>
    menuEntries(data(team), folds, others).map(g => g.map(e => (e.disabled ? `(${e.id})` : e.id)).join(' '))

  it('of a run that works stops it, and says what a pause is needed for', () => {
    for (const name of ['work', 'review', 'question', 'signoff'] as const) {
      expect([name, ...ids(all[name])]).toEqual([name, 'goal team (settings) (name)', expect.stringMatching(/fold/), 'earlier', 'stop'])
    }
    // Nothing to fold before there is a plan.
    expect(ids(all.plan)).toEqual(['goal team (settings) (name)', 'earlier', 'stop'])
    expect(menuEntries(data(all.work), {}, false).flat().filter(e => e.hint)).toEqual([
      { id: 'settings', hint: 'pauseToChange', disabled: true }, { id: 'name', hint: 'pauseFirst', disabled: true },
    ])
  })

  it('of a resting run changes it, puts it away and starts another', () => {
    for (const name of ['paused', 'failed', 'notmet'] as const) {
      const [first, , last, end] = ids(all[name])
      expect([name, first, last, end]).toEqual([name, 'goal team settings name', 'new earlier', 'archive'])
    }
    // It ended well: its settings no longer count.
    expect(ids(all.done)[0]).toBe('goal team name issue')
    expect(ids(all.done).at(-1)).toBe('archive')
    expect(ids(all.legacy)[0]).toBe('goal team name')
  })

  it('of a run that is only looked at keeps what reads', () => {
    expect(all.elsewhere.driver).toBe('studio-desktop')
    expect(ids(all.elsewhere)).toEqual(['readGoal team', expect.stringMatching(/fold/), 'earlier'])
    const archived = copy(all.done)
    archived.run.archived = true
    expect(ids(archived)).toEqual(['readGoal team issue', 'unfold', 'new earlier'])
  })

  it('of a team with an API provider reads and changes nothing, on any page', () => {
    for (const name of ['work', 'paused', 'failed', 'signoff', 'done'] as const) {
      const provider = copy(all[name])
      provider.run.personas[1]!.agent = 'deepseek'
      const d = data(provider)
      expect([name, d.mine, mayEdit(d), ids(provider)[0]]).toEqual([name, false, false, expect.stringMatching(/^readGoal team/)])
      expect(ids(provider).join(' ')).not.toMatch(/settings|name|stop|archive/)
      const say = () => inboxFile(provider, { kind: 'steer', team: provider, text: 'Go on', payload: { kind: 'message' } }, 'm')
      if (provider.run.status === 'running') expect(say).toThrow(REFUSED.provider)
      else {
        expect(() => heldSteer(provider, { kind: 'steer', team: provider, text: 'Go on', payload: { kind: 'message' } }, 'm')).toThrow(REFUSED.provider)
        expect(() => heldChange(provider, editAction(provider, [o => patchRun(o, { settings: { reviewRounds: 2 } })]))).toThrow(REFUSED.provider)
      }
    }
  })

  it('offers to unfold and fold what there is to unfold and fold', () => {
    const phases = data(all.done).steps.phases.filter(p => p.layers.length)
    const every = (open: boolean) => Object.fromEntries(phases.map(p => [p.id, open]))
    expect(ids(all.done, false, every(true))).toContain('fold')
    expect(ids(all.done, false, every(false))).toContain('unfold')
    expect(ids(all.done, false, { [phases[0]!.id]: true })).toContain('unfold fold')
    expect(ids(all.done, false).join(' ')).not.toContain('earlier')
  })

  it('renames and archives with the shared rules', () => {
    const renamed = heldChange(all.paused, { kind: 'change', team: all.paused, change: o => patchRun(o, { title: 'Limits' }) })
    expect([renamed.title, renamed.status, renamed.revision]).toEqual(['Limits', 'paused', (all.paused.run.revision ?? 0) + 1])
    expect(heldChange(all.failed, { kind: 'change', team: all.failed, change: putAway() }).archived).toBe(true)
    expect(() => heldChange(all.work, { kind: 'change', team: all.work, change: putAway() })).toThrow(REFUSED.driven)
  })
})

describe('a new goal', () => {
  const file: Attachment = { id: 'a1', path: '/home/agent/.local/share/mango/attachments/a1/plan.pdf', name: 'plan.pdf', kind: 'file', mime: 'application/pdf', size: 12 }

  it('is checked before it is saved', () => {
    const { run } = all.paused
    const draft = goalDraft(run)
    expect(pristine(draft)).toBe(true)
    expect(goalProblem(run, draft)).toBe('same')
    expect(goalProblem(run, { ...draft, text: `  ${run.goal}\n` })).toBe('same')
    expect(goalProblem(run, { ...draft, text: ' \n' })).toBe('empty')
    expect(goalProblem(run, { ...draft, text: 'x'.repeat(GOAL_MAX) })).toBeNull()
    expect(goalProblem(run, { ...draft, text: 'x'.repeat(GOAL_MAX + 1) })).toBe('long')
    // Another file alone makes another goal.
    expect(goalProblem(run, { ...draft, files: [file] })).toBeNull()
    expect(pristine({ ...draft, text: 'Mine' })).toBe(false)
  })

  it('is not written over one changed meanwhile without a look at it', () => {
    const draft = { ...goalDraft(all.paused.run), text: 'Mine' }
    expect(goalProblem({ goal: 'Theirs' }, draft)).toBe('stale')
    expect(goalProblem({ goal: 'Mine' }, draft)).toBe('same')
  })

  it('is written as the desktop writes it, on a resting run and to the coordinator', () => {
    const now = 1_800_000_000_000
    const draft = { ...goalDraft(all.paused.run), text: 'Limit calls per key and per shop.', files: [file] }
    const saved = heldSteer(all.paused, goalAction(all.paused, draft), 'msg-1', now)
    const desktop = copy(all.paused.run)
    expect(addMessage(desktop, draft.text, { id: 'msg-1', goal: true, attachments: [file] }, now)).toBeTruthy()
    expect(saved.goal).toBe(draft.text)
    expect(saved.status).toBe('paused')
    expect(saved.goalAttachments).toEqual([file])
    expect(saved.messages).toEqual(desktop.messages)
    expect(copy(saved.phases)).toEqual(copy(desktop.phases))

    expect(inboxFile(all.work, goalAction(all.work, { ...goalDraft(all.work.run), text: 'Search by email too.' }), 'msg-2')).toEqual({
      v: 1, id: 'msg-2', text: 'Search by email too.', goal: true, steer: false, payload: { kind: 'message', attachments: [] },
    })
    // Taking every file away says so: left out, the old ones would stay.
    const withFile = copy(all.paused)
    withFile.run.goalAttachments = [file]
    expect(heldSteer(withFile, goalAction(withFile, { ...goalDraft(withFile.run), files: [] }), 'msg-3', now).goalAttachments).toEqual([])
  })
})

describe('the settings of a resting run', () => {
  const saved = (team: TeamRun, edits: Edit[]) => heldChange(team, editAction(team, edits))
  const read = (o: Orchestration) => normalizeOrchestration(copy(o))!

  it('may be changed only while it is paused or failed and this phone may write it', () => {
    expect(MOCK_RUNS.filter(name => mayEdit(data(all[name])))).toEqual(['paused', 'failed', 'notmet'])
  })

  it('are taken and still there when the run is read again', () => {
    for (const name of ['paused', 'failed', 'notmet'] as const) {
      const settings = {
        unattended: true, reviewRounds: 5, requireTests: true, signOff: true, commit: false, holdBlockers: false, recheckApprovers: true, extraTurns: 2, freshPhases: false,
      }
      const next = read(saved(all[name], [o => patchRun(o, { settings })]))
      expect(next.settings).toMatchObject({ ...settings, mode: 'auto', where: 'environment' })
      expect([next.status, next.id]).toEqual([all[name].run.status, all[name].run.id])
    }
    const capped = saved(all.paused, [o => patchRun(o, { settings: { reviewRounds: 9 } })])
    expect(capped.settings.reviewRounds).toBe(5)
    // Settled when the run started.
    expect(saved(all.paused, [o => patchRun(o, { settings: { workspace: 'isolated' } })]).settings.workspace).toBe(all.paused.run.settings.workspace)
  })

  it('take each member\'s model and a reviewer\'s strictness', () => {
    const { run } = all.paused
    const reviewer = run.personas.find(p => p.role === 'reviewer')!
    const next = read(saved(all.paused, [
      o => changeRunPersona(o, 'lead', { model: 'sonnet', effort: 'low' }),
      o => changeRunPersona(o, reviewer.id, { strictness: 2, agent: 'codex', model: 'default', effort: null }),
      o => setWorkerGroups(o, o.workerGroups!.map(g => ({ ...g, model: 'opus' }))),
    ]))
    expect(next.personas.find(p => p.id === 'lead')).toMatchObject({ model: 'sonnet', effort: 'low' })
    expect(next.personas.find(p => p.id === reviewer.id)).toMatchObject({ strictness: 2, agent: 'codex', model: 'default' })
    expect(next.personas.filter(p => p.role === 'worker').map(p => [p.id, p.model])).toEqual(run.personas.filter(p => p.role === 'worker').map(p => [p.id, 'opus']))
    expect(next.chats).toEqual(run.chats)
  })

  it('are saved together or not at all, and only when something changed', () => {
    const { run } = all.paused
    const on: Edit = o => patchRun(o, { settings: { requireTests: !run.settings.requireTests } })
    const off: Edit = o => patchRun(o, { settings: { requireTests: !!run.settings.requireTests } })
    expect(changes(run, [])).toBe(false)
    expect(changes(run, [on])).toBe(true)
    expect(changes(withEdits(run, [off]), [on, off])).toBe(false)
    expect(() => saved(all.paused, [on, () => false])).toThrow(REFUSED.change)
    expect(() => heldChange({ ...all.paused, rev: all.paused.rev + 1 }, editAction(all.paused, [on]))).toThrow(REFUSED.changed)
    expect(run.settings.requireTests).toBe(all.paused.run.settings.requireTests)
  })

  it('never leave a reviewer without a name', () => {
    const { run } = all.paused
    const reviewer = run.personas.find(p => p.role === 'reviewer')!
    expect(breaksTeam(run, withEdits(run, [o => changeRunPersona(o, reviewer.id, { name: ' ' })]))).toBe(true)
    expect(breaksTeam(run, withEdits(run, [o => changeRunPersona(o, reviewer.id, { name: 'Lead' })]))).toBe(true)
    expect(breaksTeam(run, withEdits(run, [o => changeRunPersona(o, reviewer.id, { strictness: 5 })]))).toBe(false)
  })
})

describe('the team', () => {
  const words = {
    t,
    personaName: (p?: { name: string }) => p?.name ?? '', roleShown: (p?: { role: string }) => p?.role ?? '', strictnessText: (p?: { strictness?: number }) => (p?.strictness ? `s${p.strictness}` : ''),
    modelText: (_: string, model: string) => model, doer: (s: { who: string | null }) => s.who, doing: () => 'at work', title: (s: { title?: string }) => s.title ?? '', reason: () => 'held',
  } as unknown as Parameters<typeof members>[1]

  it('puts those that need the person first and says what the others do', () => {
    const asked = members(data(all.question), words)
    const asker = all.question.run.decisions!.find(d => d.status === 'pending')!.persona
    expect(asked[0]).toMatchObject({ id: asker, dot: 'waiting', live: { text: t('teamUI.hasQuestion'), tone: 'waiting' } })
    expect(asked).toHaveLength(all.question.run.personas.length)

    const work = members(data(all.work), words)
    const busy = work.filter(m => m.dot === 'running')
    expect(busy).toHaveLength(3)
    expect(busy.every(m => m.live?.text)).toBe(true)
    expect(work.find(m => m.persona?.strictness === 4)?.about).toContain('s4')
    // Nobody's chat has come yet.
    expect(work.every(m => m.chat === null)).toBe(true)
    expect(workerLoad(data(all.work), work, t)).toContain(t('runUI.workerLoad', { active: 3, total: 4 }))
    expect(workerLoad(data(all.paused), members(data(all.paused), words), t)).toBe('')
  })

  it('lists what is open and what was made', () => {
    const open = openFindings(data(all.review))
    expect(open.length).toBeGreaterThan(0)
    expect(open.every(f => f.group.status !== 'fixed' && f.step)).toBe(true)
    expect(openFindings(data(all.done))).toEqual([])
    expect(made(data(all.done))).toMatchObject({ pulls: [140, 141] })
    expect(made(data(all.plan))).toEqual({ files: 0, commits: 0, pictures: 0, pulls: [] })
  })

  it('says the numbers of every run', () => {
    for (const name of MOCK_RUNS) {
      const rows = numbers(data(all[name]), t, ms => `${ms} ms`)
      expect(rows.length).toBeGreaterThan(4)
      expect(rows.every(([label, value]) => label && value)).toBe(true)
    }
  })
})

it('a refusal is said in the person\'s language', () => {
  for (const key of ['driven', 'changed', 'change', 'elsewhere', 'goalLong', 'large'] as const) expect([key, keyOfText(REFUSED[key])]).toEqual([key, expect.stringMatching(/^m\./)])
})
