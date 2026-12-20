import { describe, expect, it } from 'vitest'
import { newOrchestration, startRun } from '~/utils/orchestration'
import { wrapRun } from '~/utils/sharedRuns'
import { readTeam } from './teams'
import { prepareTeam, teamLink, teamOptions } from './teamWorkflow'

const path = 'env://host/dev/home/agent/shop'
const github = { provider: 'github', host: 'github.com', owner: 'org', repo: 'shop' } as const
const draft = (goal: string) => {
  const run = newOrchestration(path, { agent: 'codex', model: 'default' })
  run.settings.where = 'environment'
  run.settings.commit = false
  run.goal = goal
  return run
}

describe('phone team handoff', () => {
  it('respects manual publication and commit instructions in a confirmed PR workflow', async () => {
    const run = draft('Add a basket.\r\n\r\n\r\nNever push. Do not commit. Require code review.')
    const options = teamOptions(run.goal, true, true, false)
    expect(options).toMatchObject({ commit: false, push: false, pulls: true, review: true, merge: false })
    await prepareTeam(run, options.pulls, async () => github)
    const data = wrapRun(JSON.stringify(run), null, { hostId: 'host', instance: 'dev' })
    const saved = readTeam(path, data, new Map([[run.id, 17]]))!.run
    startRun(saved)
    expect(saved.tracker?.repo).toBe('org/shop')
    expect(saved.policy).toMatchObject({ commit: false, push: false, issues: true, pullRequests: true, branches: true })
    expect(teamLink(saved, 'pull', 38)).toBe('https://github.com/org/shop/pull/38')
    expect(teamLink(saved, 'issues', -1)).toBeNull()
  })
  it('keeps German PR requirements and manual pushes through the coordinator handoff', async () => {
    const run = draft('Immer einen PR erstellen. Nicht pushen.')
    const options = teamOptions(run.goal, false, false, false)
    expect(options).toMatchObject({ pulls: true, fixedPulls: true, push: false, merge: false })
    await prepareTeam(run, options.pulls, async () => github)
    const data = wrapRun(JSON.stringify(run), null, { hostId: 'host', instance: 'dev' })
    const saved = readTeam(path, data, new Map([[run.id, 17]]))!.run
    startRun(saved)
    expect(saved.policy).toMatchObject({ issues: true, branches: true, pullRequests: true, push: false })
    expect(saved.tracker?.push).toBeUndefined()
  })
  it('pins push-only runs without creating issues and rejects an unexpected repository', async () => {
    const run = draft('Commit and push all changes.')
    await prepareTeam(run, false, async () => github)
    expect(run.policy?.origin).toBe('org/shop')
    expect(run.tracker).toBeUndefined()
    await expect(prepareTeam(draft('Always create pull requests.'), false, async () => null)).rejects.toThrow(/GitHub/)
    await expect(prepareTeam(draft('Repository: other/shop'), true, async () => github)).rejects.toThrow(/repository/)
    await expect(prepareTeam(draft('Build it'), true, async () => ({ ...github, provider: 'gitlab' }))).rejects.toThrow(/GitHub/)
  })
  it('leaves normal drafts private and does not resolve a repository', async () => {
    const run = draft('Build the shop')
    await prepareTeam(run, false, async () => { throw new Error('unexpected lookup') })
    expect(run.settings.commit).toBe(false)
    expect(run.tracker).toBeUndefined()
    expect(teamLink(run, 'issues', 12)).toBeNull()
  })
})
