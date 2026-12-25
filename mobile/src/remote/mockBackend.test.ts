import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseShared } from './chatSyncCore'
import { MOCK_ENVS, createMockBackend } from './mockBackend'
import { deleteBranch, listBranches } from './gitBatch'
import { commit } from './gitBatch/changes'
import { readCommit, readGraph } from './gitBatch/graph'
import { FAILURE, parseMockState, SLOW_MS } from './mockStates'
import { validHostKey } from './shareLink'
import { yesNoQuestion } from '~/utils/yesNo'

describe('mock backend', () => {
  const [forge, shared] = MOCK_ENVS as [typeof MOCK_ENVS[0], typeof MOCK_ENVS[0]]

  it('has two environments with instances and projects', async () => {
    const b = createMockBackend()
    expect(b.real).toBe(false)
    expect(validHostKey(forge.endpoint.hostKey)).toBe(true)
    expect((await b.instances(forge)).map(i => i.state)).toEqual(['running', 'running', 'stopped'])
    expect((await b.instances(shared))).toEqual([{ name: 'shop', state: 'running', kind: null }])
    const projects = await b.projects(forge, 'dev')
    expect(projects[0]).toEqual({ path: 'env://mock-forge/dev/home/agent/work/mango', name: 'mango', branch: 'main' })
    await expect(b.projects(forge, 'build-vm')).rejects.toThrow(/not running/)
  })

  it('keeps chats in the shared form, with the scripts\' revision rules', async () => {
    const b = createMockBackend()
    const at = { hostId: forge.id, instance: 'dev' }
    const list = await b.chatsList(at)
    expect(list.length).toBeGreaterThan(0)
    const [json] = await b.chatsFetch(at, [list[0]!.id])
    expect(json).toContain('env://@/home/agent/work/mango')
    expect(parseShared(json!, at)?.projectPath).toBe('env://mock-forge/dev/home/agent/work/mango')
    expect(await b.chatsPut(at, list[0]!.id, 0, 1, '{}')).toBe('stale')
    await b.chatsRemove(at, [list[0]!.id])
    expect(await b.chatsPut(at, list[0]!.id, list[0]!.rev!, list[0]!.rev! + 1, '{}')).toBe('gone')
  })

  it('shows every state of a project\'s chats, with stable ids and marked simulated', async () => {
    const read = async () => {
      const b = createMockBackend()
      const at = { hostId: forge.id, instance: 'dev' }
      return (await b.chatsFetch(at, (await b.chatsList(at)).map(e => e.id))).map(json => parseShared(json!, at)!)
    }
    const [chats, again] = await Promise.all([read(), read()])
    expect(again.map(t => t.id)).toEqual(chats.map(t => t.id))
    const shop = chats.filter(t => t.projectPath.endsWith('/shop-api'))
    expect(shop.length).toBeGreaterThanOrEqual(8)
    expect(shop.every(t => t.simulated)).toBe(true)
    // More than the five a list shows first, and one each settled and put away.
    expect(shop.filter(t => !t.archived && t.status !== 'done').length).toBeGreaterThan(5)
    expect(shop.some(t => t.status === 'done' && t.seen && !t.archived)).toBe(true)
    expect(shop.some(t => t.archived)).toBe(true)
    expect(shop.some(t => t.title.length > 100 && (t.branch?.length ?? 0) > 50)).toBe(true)
    expect(shop.some((t) => {
      const last = t.messages.at(-1)!.parts.at(-1)!
      return last.type === 'text' && yesNoQuestion(last.text)?.question === 'Should I push it?'
    })).toBe(true)
    const long = (await createMockBackend().projects(forge, 'dev')).find(p => p.name.length > 40)!
    expect(chats.some(t => t.projectPath === long.path)).toBe(true)
  })

  it('commits and pushes', async () => {
    const b = createMockBackend()
    const path = 'env://mock-forge/dev/home/agent/work/mango'
    const before = await b.gitState(path)
    expect(before.changes.length).toBeGreaterThan(0)
    expect(await b.gitDiff(path, 'src/orders/checkout.ts')).toContain('@@')
    const taking = before.changes.filter(c => c.staged).length
    const id = await commit(b, path, 'Orders\n\nBy hand.')
    expect((await b.gitState(path)).changes).toHaveLength(before.changes.length - taking)
    // The history has it on top, and the remote's mark follows with the push.
    const marks = async () => (await readGraph(b, path, { limit: 4 })).commits.map(c => c.refs.map(r => r.name))
    expect(await readCommit(b, path, id)).toMatchObject({ subject: 'Orders', body: 'By hand.', author: 'You', files: expect.arrayContaining([expect.objectContaining({ status: 'M' })]) })
    expect(await marks()).toEqual([['main'], [], [], ['origin/main']])
    expect(await b.gitPush(path)).toMatch(/^Pushed 3 commits/)
    expect((await marks())[0]).toEqual(['main', 'origin/main'])
    expect((await b.gitState('env://mock-forge/dev/home/agent/work/shop-api')).changes).toEqual([])
  })

  it('adds a worktree beside the project, which then has its own clean branch', async () => {
    const b = createMockBackend()
    const path = 'env://mock-forge/dev/home/agent/work/mango'
    const wt = await b.gitWorktreeAdd(path, 'fix-login')
    expect(wt).toEqual({ path: 'env://mock-forge/dev/home/agent/work/mango.worktrees/fix-login', branch: 'fix-login', isMain: false })
    expect(await b.gitState(wt.path)).toMatchObject({ repo: true, branch: 'fix-login', changes: [] })
    expect((await b.gitWorktrees(path)).worktrees.map(w => w.branch)).toEqual(['main', 'fix-login'])
    await expect(b.gitWorktreeAdd(path, 'fix-login')).rejects.toThrow(/already exists/)
  })

  afterEach(() => { vi.useRealTimers() })

  it('lists releases with Markdown notes, their builds and the build jobs\' logs', async () => {
    const b = createMockBackend()
    const path = 'env://mock-forge/dev/home/agent/work/mango'
    const r = await b.ghReleases(path, 5)
    expect(r.releases).toHaveLength(5)
    expect(r.releases.every(x => x.bodyHtml === '')).toBe(true)
    expect(r.releases[1]!.body).toContain('Simulated')
    const d = await b.ghTagRun(path, r.releases[1]!.tag)
    expect(d?.jobs.length).toBeGreaterThan(0)
    expect((await b.ghJob(path, d!.jobs[0]!.url)).name).toBe(d!.jobs[0]!.name)
    expect(await b.ghTagRun(path, 'nope')).toBeNull()
    // The trial build is still going: it cannot be re-run yet.
    await expect(b.ghRunAction(path, 9002, 'rerun')).rejects.toThrow(/can't re-run it yet/)
  }, 20_000)

  it('shows pull requests in full: checks, jobs with logs, merging, linking and opening', async () => {
    // The mock's delays pass at once.
    vi.useFakeTimers({ now: Date.now() })
    const settle = async <T>(p: Promise<T>): Promise<T> => {
      p.catch(() => {})
      await vi.advanceTimersByTimeAsync(2000)
      return p
    }
    const b = createMockBackend()
    const shop = 'env://mock-forge/dev/home/agent/work/shop-api'
    const ref = { kind: 'pr' as const, host: 'github.com', owner: 'acme', repo: 'shop-api', number: 134 }
    const pr = await settle(b.ghDetail(shop, ref))
    expect(pr).toMatchObject({ state: 'open', mergeState: 'unstable', canMerge: true, defaultMergeMethod: 'squash' })
    expect(pr.body).toMatch(/^## Why/)
    expect(new Set(pr.checkRuns.map(c => c.state))).toEqual(new Set(['success', 'failure', 'pending', 'skipped']))
    expect(pr.checkRuns.some(c => c.workflow === null && c.description)).toBe(true)

    const failing = await settle(b.ghJob(shop, pr.checkRuns.find(c => c.state === 'failure')!.url!))
    expect(failing).toMatchObject({ state: 'failure', logReady: true })
    const lines = failing.steps.flatMap(s => s.lines)
    expect(lines.some(l => l.startsWith('##[group]'))).toBe(true)
    expect(lines.some(l => l.startsWith('##[error]'))).toBe(true)
    expect(lines.some(l => l.startsWith('##[warning]'))).toBe(true)
    expect(lines.some(l => l.startsWith('[command]'))).toBe(true)
    expect(lines.some(l => l.includes('\x1b['))).toBe(true)
    // Every step that ran got its own lines from the split.
    expect(failing.steps.filter(s => s.state !== 'skipped').every(s => s.lines.length > 0)).toBe(true)
    const running = await settle(b.ghJob(shop, pr.checkRuns.find(c => c.state === 'pending')!.url!))
    expect(running).toMatchObject({ state: 'pending', logReady: false })
    expect(running.steps.some(s => s.state === 'pending') && running.steps.some(s => s.state === 'queued')).toBe(true)

    await expect(settle(b.ghMerge(shop, ref, 'squash', '0'.repeat(40)))).rejects.toThrow(/new commits/)
    await settle(b.ghMerge(shop, ref, 'squash', pr.headSha!))
    expect((await settle(b.ghDetail(shop, ref))).state).toBe('merged')

    // The desktop's demo chats link one in a repository of their own.
    expect(await settle(b.ghDetail(shop, { ...ref, owner: 'you', repo: 'mango', number: 178 }))).toMatchObject({ state: 'open', headRef: 'ci/apt-cache-fallback' })

    expect((await settle(b.ghResolve(shop, '#97'))).kind).toBe('issue')
    expect((await settle(b.ghResolve(shop, 'https://github.com/acme/shop-api/pull/128'))).state).toBe('merged')
    await expect(settle(b.ghResolve(shop, '#999'))).rejects.toThrow('There is no pull request or issue #999 in acme/shop-api.')
    await expect(settle(b.ghResolve(shop, 'https://gitlab.com/a/b/pull/1'))).rejects.toThrow(/merge request or issue link/)
    await expect(settle(b.ghResolve(shop, 'https://ghe.example.com/a/b/pull/1'))).rejects.toThrow(/github\.com/)
    await expect(settle(b.ghDetail(shop, { ...ref, repo: 'shop-admin', number: 42 }))).rejects.toThrow(/not signed in/)

    const opened = await settle(b.ghPrCreate(shop, null))
    expect(opened).toMatchObject({ state: 'open', headRef: 'feat/orders', baseRef: 'main', owner: 'acme', repo: 'shop-api' })
    expect((await settle(b.ghPrCreate(shop, 'main'))).number).toBe(opened.number)
    await expect(settle(b.ghPrCreate('env://mock-forge/dev/home/agent/work/mango', null))).rejects.toThrow(/no commits/)
    await expect(settle(b.ghPrCreate(shop, '--force'))).rejects.toThrow(/not a valid branch name/)
  })
})

describe('mock backend on GitLab', () => {
  afterEach(() => { vi.useRealTimers() })

  it('shows the scratch project as a GitLab one: merge request, pipeline job log, merging, releases', async () => {
    vi.useFakeTimers({ now: Date.now() })
    const settle = async <T>(p: Promise<T>): Promise<T> => {
      p.catch(() => {})
      await vi.advanceTimersByTimeAsync(2000)
      return p
    }
    const b = createMockBackend()
    const scratch = 'env://mock-forge/sandbox/home/agent/work/scratch'
    expect(await settle(b.ghRepo(scratch))).toEqual({ provider: 'gitlab', host: 'gitlab.com', owner: 'acme/labs', repo: 'scratch' })
    expect(await settle(b.ghRepo('env://mock-forge/dev/home/agent/work/shop-api'))).toMatchObject({ provider: 'github' })

    const ref = { provider: 'gitlab' as const, kind: 'pr' as const, host: 'gitlab.com', owner: 'acme/labs', repo: 'scratch', number: 12 }
    const mr = await settle(b.ghDetail(scratch, ref))
    expect(mr).toMatchObject({ provider: 'gitlab', state: 'open', mergeMethods: ['merge', 'squash'] })
    const failing = await settle(b.ghJob(scratch, mr.checkRuns.find(c => c.state === 'failure')!.url!))
    expect(failing).toMatchObject({ provider: 'gitlab', state: 'failure', logReady: true })
    expect(failing.steps.map(s => s.name)).toContain('Executing "step_script" stage of the job script')
    expect(failing.steps.flatMap(s => s.lines)).toContain('##[group]Install dependencies')

    expect((await settle(b.ghResolve(scratch, '#5'))).kind).toBe('issue')
    expect((await settle(b.ghResolve(scratch, '!12'))).number).toBe(12)
    await expect(settle(b.ghMerge(scratch, ref, 'rebase', mr.headSha!))).rejects.toThrow(/rebasing/)
    await settle(b.ghMerge(scratch, ref, 'squash', mr.headSha!))
    expect((await settle(b.ghDetail(scratch, ref))).state).toBe('merged')

    const rel = await settle(b.ghReleases(scratch, 30))
    expect(rel).toMatchObject({ provider: 'gitlab', host: 'gitlab.com' })
    expect(rel.releases[0]!.url).toMatch(/^https:\/\/gitlab\.com\/acme\/labs\/scratch\/-\/releases\//)
    const run = await settle(b.ghTagRun(scratch, 'v0.4.0'))
    expect(run?.run.state).toBe('pending')
    await settle(b.ghRunAction(scratch, run!.run.id, 'cancel'))
    expect((await settle(b.ghRun(scratch, run!.run.id))).run.state).toBe('cancelled')
  })
})

describe('mock backend: picking, files, power and states', () => {
  afterEach(() => { vi.useRealTimers() })
  const mango = 'env://mock-forge/dev/home/agent/work/mango'
  const scratch = 'env://mock-forge/sandbox/home/agent/work/scratch'
  const [forge, shared] = MOCK_ENVS as [typeof MOCK_ENVS[0], typeof MOCK_ENVS[0]]
  const settle = async <T>(p: Promise<T>, ms = 4000): Promise<T> => {
    p.catch(() => {})
    await vi.advanceTimersByTimeAsync(ms)
    return p
  }

  it('lists open items on both forges, each of which can be linked', async () => {
    vi.useFakeTimers({ now: Date.now() })
    const b = createMockBackend()
    for (const path of [mango, scratch]) {
      const { items } = await settle(b.ghOpenItems(path))
      expect(items.length).toBeGreaterThanOrEqual(8)
      expect(items.some(i => i.state === 'draft') && items.some(i => i.kind === 'issue') && items.some(i => i.title.length > 120)).toBe(true)
      expect(items.map(i => i.updatedAt)).toEqual(items.map(i => i.updatedAt).sort().reverse())
      for (const i of items) expect((await settle(b.ghResolve(path, i.url))).title).toBe(i.title)
    }
    const shop = 'env://mock-forge/dev/home/agent/work/shop-api'
    expect((await settle(b.ghOpenItems(shop))).items.map(i => i.number)).toEqual(expect.arrayContaining([131, 134]))
  })

  it('starts and stops an instance, and installs into a running one', async () => {
    vi.useFakeTimers({ now: Date.now() })
    const b = createMockBackend()
    await expect(settle(b.installComponent(forge.id, 'build-vm', 'gh'))).rejects.toThrow(/not running/)
    await settle(b.power(forge, 'build-vm', 'start'))
    await settle(b.power(forge, 'dev', 'stop'))
    expect((await settle(b.instances(forge))).map(i => i.state)).toEqual(['stopped', 'running', 'running'])
    await settle(b.installComponent(forge.id, 'build-vm', 'gh'))
    await expect(settle(b.projects(forge, 'dev'))).rejects.toThrow(/not running/)
    await expect(settle(b.power(shared, 'shop', 'stop'))).rejects.toThrow(/owner/)
    // Another preview starts afresh.
    expect((await settle(createMockBackend().instances(forge))).map(i => i.state)).toEqual(['running', 'running', 'stopped'])
  })

  it('has an empty folder, a long name and a picture among its files', async () => {
    vi.useFakeTimers({ now: Date.now() })
    const b = createMockBackend()
    const list = async (file: string) => (await settle(b.projectFile(mango, { kind: 'list', file }))).entries!
    expect(await list('')).toEqual([{ name: '.env', folder: false }, { name: 'README.md', folder: false }, { name: 'logs', folder: true }, { name: 'product-page.png', folder: false }, { name: 'src', folder: true }])
    expect(await list('logs')).toEqual([])
    expect((await list('src/orders')).some(e => e.name.length > 80)).toBe(true)
    await expect(settle(b.projectFile(mango, { kind: 'read', file: 'product-page.png' }))).rejects.toThrow(/Unsupported/)
    expect((await settle(b.chatImage(mango, 'product-page.png'))).mime).toBe('image/png')
    const { version } = await settle(b.projectFile(mango, { kind: 'read', file: 'src/main.ts' }))
    await settle(b.projectFile(mango, { kind: 'save', file: 'src/main.ts', version: version!, content: 'x' }))
    expect((await settle(b.projectFile(mango, { kind: 'read', file: 'src/main.ts' }))).content).toBe('x')
    await expect(settle(b.projectFile(mango, { kind: 'save', file: 'src/main.ts', version: version!, content: 'y' }))).rejects.toThrow(/changed/)
  })

  it('runs git batches against the project', async () => {
    vi.useFakeTimers({ now: Date.now() })
    const b = createMockBackend()
    const staged = async () => (await settle(b.gitState(mango))).changes.filter(c => c.staged).length
    const before = await staged()
    expect((await settle(b.gitBatch(mango, [{ args: ['add', '--', 'src/orders/checkout.ts'] }], { write: true })))[0]!.code).toBe(0)
    expect(await staged()).toBe(before + 1)
    await expect(settle(b.gitBatch(mango, [{ args: ['push'] }]))).rejects.toThrow(/can't run/)
    await expect(settle(b.gitBatch('env://mock-forge/dev/tmp', [{ args: ['status'] }]))).rejects.toThrow(/not inside/)
  })

  it('has branches with a story in shop-api, and stops where the address asks', async () => {
    vi.useFakeTimers({ now: Date.now() })
    const shop = 'env://mock-forge/dev/home/agent/work/shop-api'
    const b = createMockBackend()
    const list = await settle(listBranches(b, shop))
    expect(list.local.find(x => x.name === 'fix/rounding')!.worktree!.path).toBe(`${shop}.worktrees/fix-rounding`)
    expect((await settle(b.gitWorktrees(shop))).worktrees.map(w => w.branch)).toEqual(['feat/orders', 'fix/rounding'])
    await expect(settle(b.gitWorktreeRemove(shop, shop))).rejects.toThrow(/main worktree can't be removed/)
    expect(await settle(deleteBranch(b, shop, 'fix/rounding', true, true), 20_000)).toBe(`${shop}.worktrees/fix-rounding`)
    expect((await settle(b.gitWorktrees(shop))).worktrees).toHaveLength(1)
    // A new worktree's branch is there for the others too.
    await settle(b.gitWorktreeAdd(shop, 'fix/rounding'))
    expect((await settle(listBranches(b, shop))).local.find(x => x.name === 'fix/rounding')!.worktree).not.toBeNull()
    expect([await settle(b.gitOperation(shop)), await settle(b.gitOperation(mango)), (await settle(b.gitState(shop))).changes]).toEqual([null, null, []])

    const merging = createMockBackend(null, [], 'merge')
    expect(await settle(merging.gitOperation(shop))).toMatchObject({ kind: 'merge', incoming: 'feat/pricing' })
    expect((await settle(merging.gitState(shop))).changes.filter(c => c.kind === 'conflicted')).toHaveLength(3)
    expect(await settle(merging.gitOperation(mango))).toBeNull()
    expect(await settle(createMockBackend(null, [], 'rebase').gitOperation(shop))).toMatchObject({ kind: 'rebase', branch: 'feat/orders' })
    expect(await settle(createMockBackend('empty', [], 'merge').gitOperation(shop))).toBeNull()
    await expect(settle(createMockBackend('fail').gitOperation(shop))).rejects.toThrow(FAILURE)
  })

  it('reads its state from the address', () => {
    expect([undefined, '', '?mock=slow', '?tool=files&mock=empty', '?mock=fail', '?mock=none', '?mock=else'].map(parseMockState)).toEqual([null, null, 'slow', 'empty', 'fail', 'none', null])
  })

  it('fails, empties or slows down reads only', async () => {
    vi.useFakeTimers({ now: Date.now() })
    const failing = createMockBackend('fail')
    for (const read of [
      () => failing.ghRuns(mango, null, 30), () => failing.projectFile(mango, { kind: 'list', file: '' }),
      () => failing.gitBatch(mango, [{ args: ['status'] }]), () => failing.projects(forge, 'dev'),
    ]) {
      await expect(settle<unknown>(read())).rejects.toThrow(FAILURE)
    }
    await expect(settle(failing.terminal(mango, { onLine() {} }))).rejects.toThrow(FAILURE)
    await settle(failing.terminal(mango, { onLine() {} }, { agent: 'claude', action: 'login' }))
    await settle(failing.power(forge, 'build-vm', 'start'))
    expect((await settle(failing.gitBatch(mango, [{ args: ['add', '-A'] }], { write: true })))[0]!.code).toBe(0)

    const empty = createMockBackend('empty')
    expect(await settle(empty.instances(forge))).toEqual([])
    expect(await settle(empty.instances(shared))).toHaveLength(1)
    expect(await settle(empty.projects(forge, 'dev'))).toEqual([])
    expect(await settle(empty.chatsList({ hostId: forge.id, instance: 'dev' }))).toEqual([])
    expect((await settle(empty.gitState(mango))).changes).toEqual([])
    expect(await settle(empty.ghRuns(mango, null, 30))).toEqual([])
    expect((await settle(empty.ghReleases(mango, 5))).releases).toEqual([])
    expect((await settle(empty.ghOpenItems(scratch))).items).toEqual([])
    expect((await settle(empty.projectFile(mango, { kind: 'list', file: '' }))).entries).toEqual([])

    const slow = createMockBackend('slow')
    let done = false
    const read = slow.ghRepo(mango).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(SLOW_MS - 1)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    await read
    expect(done).toBe(true)
  })
})
