import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GhRun, GhRunJob } from '~/types/ipc'
import type { ReleaseEntry } from '~/utils/releaseRuns'
import type { Release } from '@/remote/releases'
import { usePrefs } from '@/state/prefs'

const remote = vi.hoisted(() => ({ ghRuns: vi.fn(), ghRun: vi.fn(), ghReleases: vi.fn(), ghRunAction: vi.fn(), ghRepo: vi.fn() }))
vi.mock('@/remote', () => ({ backend: remote }))

const {
  agoWords, byline, downloadsText, entryLine, entryTitle, eventWord, githubLink, jobTook, jobsLine, matches, platformText, releaseMarks,
  runActions, runEta, runLine, runName, runQuestion, runTitle, runTook, sizeText,
} = await import('./releases')
const { hasMoreRuns, runListKey, useReleases } = await import('@/state/releases')

const NOW = Date.parse('2026-11-21T12:00:00Z')

function release(tag: string, over: Partial<Release> = {}): Release {
  return {
    id: 1, tag, name: `Mango ${tag}`, draft: false, prerelease: false, url: `https://github.com/a/b/releases/tag/${tag}`,
    author: { login: 'github-actions[bot]', avatarUrl: null }, createdAt: '2026-11-21T10:00:00Z', publishedAt: '2026-11-21T10:10:00Z',
    target: 'main', bodyHtml: '', body: '', assets: [], ...over,
  }
}
function run(over: Partial<GhRun> = {}): GhRun {
  return {
    id: 1, workflowId: 7, workflow: 'Release', title: 'fix: a thing', event: 'push', headBranch: 'v1', headSha: 'abc', state: 'success',
    url: 'https://github.com/a/b/actions/runs/1', number: 3, attempt: 1, createdAt: '2026-11-21T11:00:00Z', startedAt: '2026-11-21T11:00:00Z',
    updatedAt: '2026-11-21T11:10:00Z', ...over,
  }
}
const job = (state: GhRunJob['state'], over: Partial<GhRunJob> = {}): GhRunJob =>
  ({ id: 1, name: 'x', state, url: '', startedAt: '2026-11-21T11:00:00Z', completedAt: null, ...over })
const asset = (name: string, downloads = 0) => ({ name, size: 1, downloads, url: 'https://github.com/x', state: 'uploaded' })
const entry = (r: Release, build: GhRun | null = null): ReleaseEntry => ({ kind: 'release', key: `tag:${r.tag}`, release: r, run: build })
const build = (r: GhRun, why: 'trial' | 'tag' = 'tag'): ReleaseEntry => ({ kind: 'run', key: `run:${r.id}`, run: r, why })

beforeEach(() => usePrefs.setState({ locale: 'en' }))
afterEach(() => { usePrefs.setState({ locale: 'system' }); vi.useRealTimers() })

describe('links', () => {
  it('open only on github.com', () => {
    expect(githubLink('https://github.com/a/b/releases/download/v1/x.dmg')).toBe('https://github.com/a/b/releases/download/v1/x.dmg')
    expect(githubLink('https://evil.example/x')).toBeNull()
    expect(githubLink('http://github.com/a')).toBeNull()
    expect(githubLink('javascript:alert(1)')).toBeNull()
  })

  it('open only on the project\'s own GitLab server', () => {
    expect(githubLink('https://git.corp.io:8443/a/b/-/releases/v1', 'git.corp.io:8443')).toBe('https://git.corp.io:8443/a/b/-/releases/v1')
    expect(githubLink('http://git.corp.io/a/b/-/releases/v1', 'git.corp.io')).toBe('http://git.corp.io/a/b/-/releases/v1')
    expect(githubLink('https://evil.example/x', 'git.corp.io')).toBeNull()
    expect(githubLink('javascript:alert(1)', 'git.corp.io')).toBeNull()
  })
})

describe('words', () => {
  it('say when', () => {
    expect(agoWords('2026-11-21T11:54:00Z', NOW)).toBe('6 min ago')
    expect(agoWords('2026-11-21T09:00:00Z', NOW)).toBe('3 hours ago')
    expect(agoWords('2026-11-21T11:59:50Z', NOW)).toBe('just now')
    expect(agoWords(null, NOW)).toBeNull()
    usePrefs.setState({ locale: 'de' })
    expect(agoWords('2026-11-21T09:00:00Z', NOW)).toBe('vor 3 Stunden')
  })

  it('search every word anywhere', () => {
    expect(matches('', 'CI')).toBe(true)
    expect(matches(' main  ci ', 'CI', null, 'main')).toBe(true)
    expect(matches('main docs', 'CI', 'main')).toBe(false)
  })

  it('write numbers as the language does', () => {
    expect(sizeText(11_026_279)).toBe('10.5 MB')
    expect(sizeText(430)).toBe('430 B')
    expect(downloadsText(1)).toBe('1 download')
    expect(downloadsText(1204)).toBe('1,204 downloads')
    usePrefs.setState({ locale: 'de' })
    expect(sizeText(11_026_279)).toBe('10,5 MB')
    expect(downloadsText(1204)).toBe('1.204 Downloads')
    expect(platformText('Other')).toBe('Sonstige')
    expect(platformText('macOS')).toBe('macOS')
  })
})

describe('a run', () => {
  it('is named, and says what it is about', () => {
    expect(runName(run())).toBe('Release #3')
    expect(runLine(run({ headBranch: 'main' }), NOW)).toBe('main · 50 min ago · fix: a thing')
    // A schedule's run is titled after its workflow: said once.
    expect(runLine(run({ title: 'Release', headBranch: null, state: 'pending' }), NOW)).toBe('1 h ago')
    expect(runTitle(run({ title: '', workflow: 'Pipeline' }), 'gitlab')).toBe('Run #3')
    expect(runTitle(run({ title: '' }), 'github')).toBe('Release')
    expect(eventWord('workflow_dispatch')).toBe('by hand')
    expect(eventWord('merge_group')).toBe('merge_group')
  })

  it('is timed, its jobs too, and its end guessed', () => {
    expect(runTook(run(), NOW)).toBe('10m 0s')
    expect(runTook(run({ state: 'pending' }), NOW)).toBe('1h 0m')
    const past = [run({ id: 2 }), run({ id: 3 }), run({ id: 4 })]
    const live = run({ id: 9, state: 'pending', startedAt: '2026-11-21T11:55:00Z' })
    expect(runEta(live, past, NOW, () => '12:05')).toBe('Recent builds took about 10 min: done around 12:05.')
    expect(runEta({ ...live, startedAt: '2026-11-21T11:00:00Z' }, past, NOW)).toMatch(/longer than usual/)
    expect(runEta(run(), past, NOW)).toBeNull()
    expect(jobTook(job('queued'), NOW)).toBeNull()
    expect(jobTook(job('success', { completedAt: '2026-11-21T11:00:42Z' }), NOW)).toBe('42s')
  })

  it('sums up its jobs', () => {
    expect(jobsLine([job('success'), job('pending'), job('queued')])).toBe('1 of 3 done')
    expect(jobsLine([job('failure'), job('pending')])).toBe('1 failed, 1 running')
    expect(jobsLine([job('failure'), job('success')])).toBe('1 failed, 1 passed')
    expect(jobsLine([job('success'), job('skipped')])).toBe('passed, 1 skipped')
    expect(jobsLine([job('cancelled')])).toBe('Cancelled')
  })

  it('offers to cancel, or to run again what did not pass', () => {
    expect(runActions(null)).toEqual([])
    expect(runActions(run({ state: 'queued' }))).toEqual(['cancel'])
    expect(runActions(run({ state: 'failure' }))).toEqual(['rerun-failed', 'rerun'])
    expect(runActions(run({ state: 'cancelled' }))).toEqual(['rerun'])
    // A release that is out is not built again by a slip; any other run may be.
    expect(runActions(run())).toEqual([])
    expect(runActions(run(), true)).toEqual(['rerun'])
  })

  it('asks in the words of its forge', () => {
    const failed = run({ state: 'failure', headBranch: 'main' })
    expect(runQuestion('cancel', run({ state: 'pending' }), 'github', 'GitHub')).toMatchObject({ label: 'Cancel run', title: 'Cancel the run?', keep: 'Keep it running' })
    expect(runQuestion('rerun', failed, 'github', 'GitHub').label).toBe('Re-run all jobs')
    expect(runQuestion('rerun', run(), 'github', 'GitHub').label).toBe('Re-run')
    expect(runQuestion('rerun-failed', failed, 'gitlab', 'GitLab').label).toBe('Retry')
    expect(runQuestion('rerun', failed, 'gitlab', 'git.corp.io').message).toBe('A new pipeline for main starts on git.corp.io.')
  })
})

describe('a release', () => {
  it('counts files without signatures', () => {
    const r = release('v0.1.33', { assets: [asset('x.exe'), asset('x.exe.sig'), asset('y.dmg')] })
    expect(entryLine(entry(r), null, NOW)).toBe('v0.1.33 · 2 files · 2 h ago')
    expect(entryLine(entry(release('v2', { name: 'v2' })), null, NOW)).toBe('2 h ago')
  })

  it('says how far its build is', () => {
    const r = release('v3', { draft: true, publishedAt: null })
    const live = run({ state: 'pending', startedAt: '2026-11-21T11:58:00Z' })
    expect(entryLine(entry(r, live), [job('success'), job('pending')], NOW)).toBe('v3 · 1 of 2 jobs · 2m\u00a00s')
    expect(entryLine(build(live, 'trial'), null, NOW)).toBe('v1 · Run by hand, no release · 2m\u00a00s')
    expect(entryTitle(build(live, 'trial'))).toBe('Trial build')
    expect(entryTitle(build(live))).toBe('v1')
  })

  it('says what kind it is and who made it', () => {
    expect(releaseMarks(release('v1'), true)).toEqual(['Latest'])
    expect(releaseMarks(release('v1', { prerelease: true }), false)).toEqual(['Pre-release'])
    expect(releaseMarks(release('v1', { publishedAt: null }), false)).toEqual(['Upcoming'])
    expect(byline(entry(release('v1')), NOW)).toBe('github-actions published 2 hours ago')
    expect(byline(entry(release('v1', { draft: true, publishedAt: null, author: null })), NOW)).toBe('Someone drafted it 2 hours ago')
    expect(byline(build(run()), NOW)).toBe('Release started by the tag 1 hour ago')
    usePrefs.setState({ locale: 'ru' })
    expect(byline(entry(release('v1')), NOW)).not.toMatch(/published|\{/)
  })
})

describe('the lists of runs', () => {
  const PATH = 'env://h/dev/home/agent/work/mango'
  /** Answers the test gives by hand, in the order the reads were made. */
  function byHand() {
    const answers: Array<{ resolve: (r: GhRun[]) => void; reject: (e: Error) => void }> = []
    remote.ghRuns.mockImplementation(() => new Promise((resolve, reject) => { answers.push({ resolve, reject }) }))
    return answers
  }
  const listOf = (branch: string | null) => useReleases.getState().runLists[runListKey(PATH, branch)]
  beforeEach(() => { useReleases.setState({ runLists: {}, runs: {}, lists: {}, acting: {} }); remote.ghRuns.mockReset() })

  it('never shows a late answer for one branch as another\'s', async () => {
    const answers = byHand()
    const main = useReleases.getState().loadRuns(PATH, 'main')
    const all = useReleases.getState().loadRuns(PATH, null)
    answers[1]!.resolve([run({ id: 2 })])
    await all
    answers[0]!.resolve([run({ id: 1 })])
    await main
    expect(listOf(null)?.runs?.map(r => r.id)).toEqual([2])
    expect(listOf('main')?.runs?.map(r => r.id)).toEqual([1])
  })

  it('keeps the newest read of a list, whichever answers last', async () => {
    const answers = byHand()
    const old = useReleases.getState().loadRuns(PATH, null, { quiet: true })
    const asked = useReleases.getState().loadRuns(PATH, null)
    answers[1]!.resolve([run({ id: 2 })])
    await asked
    answers[0]!.reject(new Error('late'))
    await old
    expect(listOf(null)).toMatchObject({ loading: false, error: null, runs: [{ id: 2 }] })
  })

  it('keeps an earlier answer when a read fails', async () => {
    remote.ghRuns.mockResolvedValueOnce([run()]).mockRejectedValueOnce(new Error('unreachable'))
    await useReleases.getState().loadRuns(PATH, null)
    await useReleases.getState().loadRuns(PATH, null)
    expect(listOf(null)).toMatchObject({ error: 'unreachable', runs: [{ id: 1 }] })
  })

  it('asks for a page more, up to a hundred, and goes on only after a full page', async () => {
    const page = (n: number) => Array.from({ length: n }, (_, i) => run({ id: i + 1 }))
    const { loadRuns, moreRuns } = useReleases.getState()
    const more = () => hasMoreRuns(listOf('main'))
    expect(more()).toBe(false)
    remote.ghRuns.mockResolvedValueOnce(page(12))
    await loadRuns(PATH, 'main')
    expect(remote.ghRuns).toHaveBeenLastCalledWith(PATH, 'main', 30)
    expect(more()).toBe(false)
    remote.ghRuns.mockResolvedValueOnce(page(30))
    await loadRuns(PATH, 'main')
    expect(more()).toBe(true)
    const answers = byHand()
    const next = moreRuns(PATH, 'main')
    expect(remote.ghRuns).toHaveBeenLastCalledWith(PATH, 'main', 60)
    // The button that asked stays while it is read.
    expect(more()).toBe(true)
    answers[0]!.resolve(page(45))
    await next
    expect(more()).toBe(false)
    for (const n of [90, 100]) {
      remote.ghRuns.mockResolvedValueOnce(page(n))
      await moreRuns(PATH, 'main')
    }
    expect(remote.ghRuns).toHaveBeenLastCalledWith(PATH, 'main', 100)
    expect(more()).toBe(false)
  })

  it('does an action once until its outcome is read', async () => {
    vi.useFakeTimers()
    remote.ghRunAction.mockReset().mockResolvedValue(undefined)
    remote.ghRun.mockResolvedValue({ run: run({ state: 'cancelled' }), jobs: [] })
    remote.ghReleases.mockRejectedValue(new Error('none'))
    const first = useReleases.getState().act(PATH, 'run:1', 1, 'cancel')
    await vi.advanceTimersByTimeAsync(1000)
    await useReleases.getState().act(PATH, 'run:1', 1, 'cancel')
    expect(remote.ghRunAction).toHaveBeenCalledTimes(1)
    expect(useReleases.getState().acting[1]).toBe('cancel')
    await vi.advanceTimersByTimeAsync(1000)
    await first
    expect(useReleases.getState().acting[1]).toBeUndefined()
  })
})
