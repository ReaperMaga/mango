import { describe, expect, it, vi } from 'vitest'

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }))

import type { AgentId } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { newOrchestration, normalizeOrchestration, reviewersOf, teamProblems, workersOf } from '~/utils/orchestration'
import { addRunPersona, changeRunPersona, patchRun, withWorker, withWorkerOn } from '~/utils/runDraft'
import { setWorkerGroups } from '~/utils/runWorkflow'
import { wrapRun } from '~/utils/sharedRuns'
import type { AgentAuth } from '@/remote/auth'
import { readTeam } from '@/remote/teams'
import { bindPolicy } from '@/remote/teamWorkflow'
import { newDraft, type RunDraft } from './draft'
import { finishedRuns, startFacts, startRecord, startStops, type StartContext } from './start'

const path = 'env://host/dev/home/agent/shop'
const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }
const ALL: AgentId[] = ['claude', 'codex', 'opencode']
const github = { provider: 'github', host: 'github.com', owner: 'org', repo: 'shop' } as const
const ctx: StartContext = { installed: ALL, auth: [], repo: github, runs: [] }
const auth = (agent: AgentId, loggedIn: boolean) => ({ agent, installed: true, loggedIn }) as AgentAuth
const none = () => D
let n = 0
const newId = () => `group-${++n}`

function draft(goal = 'Build a basket', pulls = false): RunDraft {
  const d = newDraft(path, D)
  patchRun(d.run, { goal })
  return { ...d, pulls }
}

describe('what stops a start', () => {
  it('is nothing for a goal and a lead that is there and signed in', () => {
    expect(startStops(draft(), { ...ctx, auth: [auth('claude', true)] })).toEqual([])
  })

  it('names the goal, a missing agent, a sign-in, a lead that cannot plan, and a member once each', () => {
    const d = draft('')
    d.run.settings.planFirst = true
    addRunPersona(d.run, 'reviewer', undefined, none)
    const codex = addRunPersona(d.run, 'reviewer', 'qa', none)!
    changeRunPersona(d.run, codex.id, { agent: 'codex', model: 'default' })
    const open = addRunPersona(d.run, 'reviewer', 'security', none)!
    changeRunPersona(d.run, open.id, { agent: 'opencode', model: 'default' })
    const stops = startStops(d, { ...ctx, installed: ['claude', 'codex'], auth: [auth('claude', true), auth('codex', false)] })
    expect(stops).toContainEqual({ kind: 'problem', code: 'no-goal' })
    expect(stops).toContainEqual({ kind: 'problem', code: 'unnamed', persona: reviewersOf(d.run)[0]!.id })
    expect(stops).toContainEqual({ kind: 'install', agent: 'opencode' })
    expect(stops).toContainEqual({ kind: 'signIn', agent: 'codex' })
    expect(stops).toContainEqual({ kind: 'planLead', persona: d.run.personas[0]!.id })
    expect(new Set(stops.map(s => JSON.stringify(s))).size).toBe(stops.length)
  })

  it('waits for the agents, but not for a sign-in or a repository nobody could read', () => {
    expect(startStops(draft(), { ...ctx, installed: null })).toEqual([{ kind: 'problem', code: 'environment-checking' }])
    expect(startStops(draft('Build it', true), { ...ctx, auth: null, repo: undefined })).toEqual([])
  })

  it('leads to the run of this project that is still open, never another project or a done or archived one', () => {
    const run = (id: string, more: object) => ({ run: { ...newOrchestration(path, D), id, ...more } })
    const runs = [run('done', { status: 'done' }), run('away', { status: 'paused', archived: true }), run('other', { status: 'running', projectPath: path + '2' })]
    expect(startStops(draft(), { ...ctx, runs })).toEqual([])
    expect(startStops(draft(), { ...ctx, runs: [...runs, run('open', { status: 'paused' })] })).toEqual([{ kind: 'run', id: 'open' }])
  })

  it('puts away only the finished runs of this project that its environment drove', () => {
    const run = (id: string, more: Partial<Orchestration>, where: 'environment' | 'here' = 'environment') => {
      const o = { ...newOrchestration(path, D), id, ...more }
      o.settings = { ...o.settings, where }
      return { run: o }
    }
    const runs = [run('done', { status: 'done' }), run('put', { status: 'done', archived: true }), run('open', { status: 'paused' }),
      run('laptop', { status: 'done' }, 'here'), run('other', { status: 'done', projectPath: path + '2' })]
    expect(finishedRuns(runs, path).map(r => r.run.id)).toEqual(['done'])
  })

  it('asks for GitHub only where something is published', () => {
    for (const repo of [null, { ...github, provider: 'gitlab' } as unknown as typeof github]) {
      expect(startStops(draft(), { ...ctx, repo })).toEqual([])
      expect(startStops(draft('Build it', true), { ...ctx, repo })).toEqual([{ kind: 'github' }])
    }
  })
})

describe('the record that starts', () => {
  it('has no problem left and survives being read back', () => {
    const record = startRecord(draft(), 5000)
    expect(teamProblems(record, { environment: { node: 'v22', nodeOk: true, clis: { claude: true, codex: true, opencode: true }, gh: 'ready' } })).toEqual([])
    expect(record.createdAt).toBe(5000)
    const read = normalizeOrchestration(JSON.parse(JSON.stringify(record)))!
    expect(read.settings).toMatchObject({ commit: true, unattended: true, where: 'environment', mode: 'auto' })
    expect(read.personas).toEqual(record.personas)
  })

  it('lets explicit instructions in the goal win over the switches, and leaves the draft alone', () => {
    const d = draft('Add a basket. Do not commit. Require code review.')
    d.run.settings.reviewRounds = 0
    const before = JSON.stringify(d)
    const record = startRecord(d)
    expect(record.settings.commit).toBe(false)
    expect(record.settings.reviewRounds).toBeGreaterThan(0)
    expect(reviewersOf(record).map(p => p.template)).toEqual(['code-quality'])
    expect(startFacts(d)).toContain('reviewerJoins')
    expect(JSON.stringify(d)).toBe(before)
  })

  it('carries eight workers on different models and eleven strict reviewers through the environment', () => {
    const d = draft()
    const models = ['opus', 'sonnet', 'haiku', 'gpt-5.5', 'gpt-5.5-codex', 'default', 'glm-5', 'fable']
    const agents: AgentId[] = ['claude', 'claude', 'claude', 'codex', 'codex', 'opencode', 'opencode', 'claude']
    models.forEach((model, i) => {
      setWorkerGroups(d.run, withWorker(d.run, newId))
      setWorkerGroups(d.run, withWorkerOn(d.run, i, { agent: agents[i]!, model, effort: i % 2 ? 'high' : null }, newId))
    })
    for (let i = 0; i < 11; i++) {
      const p = addRunPersona(d.run, 'reviewer', undefined, none)!
      changeRunPersona(d.run, p.id, { name: `Reviewer ${i}`, focus: `Part ${i}`, strictness: i % 5 + 1 as 1 | 2 | 3 | 4 | 5 })
    }
    const record = startRecord(d)
    bindPolicy(record, false)
    expect(startStops(d, ctx)).toEqual([])
    const at = { hostId: 'host', instance: 'dev' }
    const read = readTeam(path, wrapRun(JSON.stringify(record), null, at), new Map([[record.id, 17]]))!.run
    expect(workersOf(read).map(p => [p.agent, p.model, p.effort ?? null])).toEqual(models.map((m, i) => [agents[i], m, i % 2 ? 'high' : null]))
    expect(reviewersOf(read).map(p => [p.name, p.strictness ?? 3])).toEqual(Array.from({ length: 11 }, (_, i) => [`Reviewer ${i}`, i % 5 + 1]))
  })
})

describe('what is said before a start', () => {
  it('is quota and nothing leaving the environment for a plain goal', () => {
    expect(startFacts(draft())).toEqual(['fullAuto', 'atWork', 'commits', 'nothingLeaves'])
  })
  it('names the issues, branches and pull requests of a published one, and a merge only when asked for', () => {
    const facts = startFacts(draft('Build it', true))
    expect(facts).toEqual(expect.arrayContaining(['issues', 'pushPhases', 'pulls']))
    expect(facts).not.toContain('merges')
    expect(startFacts(draft('Build it. Merge the pull requests automatically.'))).toContain('merges')
  })
  it('says who commits and pushes when the goal forbids it', () => {
    expect(startFacts(draft('Build it. Do not commit. Never push.', true))).toEqual(expect.arrayContaining(['commitYourself', 'pushYourself', 'pulls']))
  })
})
