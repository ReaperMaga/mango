import { describe, expect, it, vi } from 'vitest'
import type { Decision, Orchestration, PhaseTask } from '~/types/orchestration'
import { noteText, backgroundStoppedNote } from '~/utils/orchestrationEngine'
import { demoOrchestration } from '~/utils/orchestration'
import { runOutcomeView } from '~/utils/orchestratorView'
import { dockNote, dockRetry } from '~/utils/runDock'
import type { RunLookup } from '~/utils/runWords'
import { translate, type Key, type Translate } from '@/i18n/translate'
import { runData } from './data'
import { problemText } from './problem'
import { saidNote, saidRun } from './saidRun'

// The stores bring React Native; the texts are worked out without them.
vi.mock('@/state/threads', () => ({ useThreads: () => undefined }))

const IN = (locale: 'en' | 'de' | 'ru'): Translate => (key, params, count) => translate(locale, key, params, count)
const TONGUES = [IN('en'), IN('de'), IN('ru')]
const lookup = (t: Translate): RunLookup => (key, values, count) => t(key as Key, values, count)
const demo = demoOrchestration('env://h/dev/app')
const run = (patch: Partial<Orchestration> = {}): Orchestration => ({ ...demo, status: 'paused', outcome: undefined, decisions: [], messages: [], ...patch })
/** What `show` says of `o` in English, German and Russian. */
const each = (o: Orchestration, show: (o: Orchestration, t: Translate) => string | undefined) => TONGUES.map(t => show(saidRun(o, t), t) ?? '')
/** English as it is kept, and words of their own in the others. */
const said = (all: string[], english: string) => {
  expect(all[0]).toBe(english)
  expect(new Set(all).size, english).toBe(3)
}
const held = (detail: string) => run({ note: detail, noteCode: { code: 'workflow', detail } })

describe('a run in the person\'s language', () => {
  it('says why it is held, each reason on its line, and leaves a check as the team wrote it', () => {
    const [en, de, ru] = each(held('A refund runs only once\nPhase sign-off required\nReview required after rewrite. Increase review rounds to continue.'), o => o.note)
    expect(en).toBe('A refund runs only once\nPhase sign-off required\nReview required after rewrite. Increase review rounds to continue.')
    for (const one of [de!, ru!]) {
      const lines = one.split('\n')
      expect(lines[0]).toBe('A refund runs only once')
      expect(lines).toHaveLength(3)
      expect(one).not.toMatch(/sign-off|Increase|required/)
    }
    // The box draws it on one line.
    said(each(held('Phase sign-off required'), (o, t) => dockNote(o, null, lookup(t))), 'Phase sign-off required')
  })

  it('says what refused a turn, a push or an issue inside the note around it', () => {
    const lead = demo.personas[0]!
    const cases = [
      { code: 'turnError', persona: lead.id, detail: 'The agent gave no sign of life and was stopped' },
      { code: 'turnError', persona: lead.id, detail: backgroundStoppedNote(['pnpm dev', 'vitest']) },
      { code: 'pushFailed', detail: 'Check out a branch with at least one commit before pushing' },
      { code: 'trackerFailed', detail: 'Could not close issue #12: GitHub did not report the issue state.' },
    ] as const
    for (const noteCode of cases) {
      const o = run({ status: 'failed', noteCode, note: noteText(noteCode, () => lead.name) })
      const all = each(o, (r, t) => dockNote(r, null, lookup(t)))
      expect(new Set(all).size, noteCode.detail).toBe(3)
      for (const one of all.slice(1)) expect(one).not.toMatch(/sign of life|background work was|Check out|Could not|did not/)
      if (noteCode.detail.includes('`')) for (const one of all) expect(one).toContain('`pnpm dev`, `vitest`')
      expect(TONGUES.map(t => saidNote(o, t))[1]).not.toMatch(/sign of life|Resume to/)
    }
    // What a server said stays, without its secrets.
    const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'
    for (const one of each(run({ noteCode: { code: 'pushFailed', detail: `remote: denied for ${token}` }, note: 'x' }), (r, t) => dockNote(r, null, lookup(t)))) {
      expect(one).toContain('remote: denied for ')
      expect(one).not.toContain(token)
    }
  })

  it('says how it ended and what is not proven', () => {
    const waived = 'Not proven: A refund runs only once; Required tests have no current result; its review is incomplete'
    const o = run({
      status: 'done',
      outcome: { kind: 'unverified', reason: 'verification', detail: 'No goal check could confirm that the goal is met.' },
      policy: { ...demo.policy, dropped: 'The remote phase branch already exists at a different commit.' } as Orchestration['policy'],
      phases: demo.phases.map((p, i) => (i ? p : { ...p, waived, closure: { at: 1, revision: p.revision ?? 0, exception: `Mango went on by itself. ${waived}` } })),
    })
    said(each(o, (r, t) => problemText(runOutcomeView(r, { kind: 'done' })?.detail ?? '', t)),
      'No goal check could confirm that the goal is met.\nNot delivered through GitHub: The remote phase branch already exists at a different commit.')
    for (const read of [(r: Orchestration) => r.phases[0]!.waived, (r: Orchestration) => r.phases[0]!.closure!.exception]) {
      const [, de, ru] = each(o, read)
      for (const one of [de!, ru!]) {
        expect(one).toContain('A refund runs only once; ')
        expect(one).not.toMatch(/Not proven|Required|incomplete|went on/)
      }
    }
    // One the person accepted is in their words, whatever they are.
    const own = run({ phases: demo.phases.map(p => ({ ...p, closure: { at: 1, revision: 0, exception: 'Waiting for integration.' } })) })
    expect(each(own, r => r.phases[0]!.closure!.exception)).toEqual(Array(3).fill('Waiting for integration.'))
  })

  it('says why a task came back, and never touches what an agent reported', () => {
    const task = (patch: Partial<PhaseTask>): PhaseTask => ({ id: 't', persona: 'w', title: 'Search', brief: 'Build it', status: 'done', ...patch })
    const of = (patch: Partial<PhaseTask>) => run({ phases: [{ ...demo.phases[0]!, tasks: [task(patch)] }] })
    const report = (r: Orchestration) => r.phases[0]!.tasks![0]!.report
    said(each(of({ status: 'failed', report: 'Nobody in the team could take this task.' }), report), 'Nobody in the team could take this task.')
    said(each(of({ report: 'Done.' }), report), 'Done.')
    said(each(of({ handoff: { persona: 'w', at: 1, report: 'The worker\'s turn failed: the agent stopped unexpectedly' } }), r => r.phases[0]!.tasks![0]!.handoff!.report),
      'The worker\'s turn failed: the agent stopped unexpectedly')
    const agent = 'Waiting for integration.\nThe required merge is done.'
    expect(each(of({ report: agent }), report)).toEqual([agent, agent, agent])
    const stopped = each(of({ report: `${backgroundStoppedNote(['pnpm dev'])}\n\n${agent}` }), report)
    expect(new Set(stopped).size).toBe(3)
    for (const one of stopped) expect(one.endsWith(`\n\n${agent}`)).toBe(true)
  })

  it('says what Mango asked and decided, and leaves questions and answers of people and agents', () => {
    const d = (patch: Partial<Decision>): Decision => ({ id: 'd', kind: 'closure', revision: 0, question: 'Phase sign-off required', status: 'answered', at: 1, ...patch })
    const one = (patch: Partial<Decision>) => run({ decisions: [d(patch)] })
    said(each(one({}), r => r.decisions![0]!.question), 'Phase sign-off required')
    said(each(one({ auto: true, answer: 'The lead takes the failed task over.' }), r => r.decisions![0]!.answer), 'The lead takes the failed task over.')
    expect(each(one({ answer: 'The lead takes the failed task over.' }), r => r.decisions![0]!.answer)).toEqual(Array(3).fill('The lead takes the failed task over.'))
    expect(each(one({ kind: 'question', question: 'Waiting for a decision.' }), r => r.decisions![0]!.question)).toEqual(Array(3).fill('Waiting for a decision.'))
    const lead = demo.personas[0]!
    const advised = each(one({ kind: 'question', answer: `Advisory response from ${lead.id}: Use one table.\nIt is simpler.` }), r => r.decisions![0]!.answer)
    expect(advised[1]).toBe(`Rat von ${lead.name}: Use one table.\nIt is simpler.`)
  })

  it('says why it waits', () => {
    const o = run({ status: 'running', unattended: { tries: {}, total: 0, retryAt: 1, waiting: 'Mango hit an error: Could not save this run on disk.' } })
    expect(new Set(TONGUES.map(t => dockRetry(saidRun(o, t), lookup(t), 'en')[1])).size).toBe(3)
  })

  it('is a copy to look at: what is sent comes from the record', () => {
    const o = held('Awaiting plan approval.')
    const before = JSON.stringify(o)
    const team = { run: o, driver: null, rev: 1 }
    const data = runData(team, { now: o.updatedAt, freshness: 'remote-current', observedAt: o.updatedAt, t: IN('de') })
    expect(data.run.note).toBe('Der Plan muss noch freigegeben werden.')
    expect(data.team).toBe(team)
    expect(JSON.stringify(o)).toBe(before)
  })
})
