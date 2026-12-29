import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentId, Thread } from '~/types/chat'
import type { SpawnFn } from '~/agents/types'
import { projectChats } from '@/screens/projectRows'

const remote = vi.hoisted(() => ({
  spawnFor: vi.fn((_agent: AgentId, _path: string): SpawnFn => { throw new Error('no spawning here') }),
  gitWorktrees: vi.fn(async (_path: string): Promise<{ worktrees: { path: string; branch: string | null; isMain: boolean }[]; branches: string[] }> => ({ worktrees: [], branches: [] })),
  gitWorktreeAdd: vi.fn(async (_path: string, branch: string): Promise<{ path: string; branch: string | null; isMain: boolean }> => ({ path: `env://h1/dev/home/agent/shop.worktrees/${branch}`, branch, isMain: false })),
}))
vi.mock('@/remote', () => ({ backend: { real: true, gitState: async () => ({ branch: null }), hasScreen: async () => false, ...remote } }))
vi.mock('@/remote/chatSync', async () => ({
  attachRemoteChats: vi.fn(), noteSaved: vi.fn(), syncEnv: vi.fn(async () => {}), envOf: (await import('@/remote/chatSyncCore')).envOf,
}))

const { setStatusHook, useThreads } = await import('@/state/threads')
const { usePrefs } = await import('@/state/prefs')
const { refreshAgentModels } = await import('@/agents/models')
const { memoryChatFiles } = await import('@/state/chatHistory')
const chatSync = await import('@/remote/chatSync')

const PROJECT = 'env://h1/dev/home/agent/shop'
const store = () => useThreads.getState()
/** The chats a project's page lists. */
const listed = () => projectChats(Object.values(store().threads).filter(t => t.projectPath === PROJECT), [])

beforeEach(() => {
  usePrefs.setState({ chatDefaults: {} })
  vi.mocked(chatSync.noteSaved).mockClear()
  vi.mocked(chatSync.attachRemoteChats).mockClear()
})

/** A chat as an older desktop build left it: mid-run, an old status, an open approval. */
const oldChat = (over: Partial<Thread> = {}): Thread => ({
  id: 't-old1',
  projectPath: PROJECT,
  title: 'Old one',
  agent: 'claude',
  model: '',
  mode: 'weird' as Thread['mode'],
  status: 'idle' as Thread['status'],
  messages: [
    { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hi' }], createdAt: 1, attachments: [{ bogus: true } as never] },
    {
      id: 'm2',
      role: 'agent',
      createdAt: 2,
      parts: [
        { type: 'tool', id: 'x', tool: 'bash', target: 'ls', status: 'running' },
        { type: 'approval', id: 'p', command: 'rm', reason: '', state: 'pending' },
      ],
    },
  ],
  createdAt: 1,
  updatedAt: 2,
  seen: false,
  ...over,
})

describe('the chat store', () => {
  it('saves chats and reads them back the same', async () => {
    const files = memoryChatFiles()
    await store().load(files)
    const a = store().create({ projectPath: PROJECT, agent: 'codex', model: 'gpt-5.5', mode: 'edits' })
    store()._appendUser(a.id, 'Make it faster', [])
    store().rename(a.id, 'Faster')
    const b = store().create({ projectPath: 'env://h1/dev/home/agent/other', agent: 'claude' })
    await store().flush()
    expect([...files.data.keys()].sort()).toEqual([a.id, b.id].sort())

    const before = { ...store().threads }
    await store().load(files)
    expect(store().threads).toEqual(before)
    expect(listed().live.map(t => t.title)).toEqual(['Faster'])
    expect(store().byId(a.id)).toMatchObject({ agent: 'codex', model: 'gpt-5.5', mode: 'edits', status: 'working' })
  })

  it('writes only the chats that changed, and tells chat sync', async () => {
    const files = memoryChatFiles()
    await store().load(files)
    const a = store().create({ projectPath: PROJECT, agent: 'claude' })
    const b = store().create({ projectPath: 'env://h1/dev/x', agent: 'claude' })
    await store().flush()
    const write = vi.spyOn(files, 'write')
    vi.mocked(chatSync.noteSaved).mockClear()
    store().setMode(b.id, 'auto')
    await store().flush()
    expect(write.mock.calls.map(([id]) => id)).toEqual([b.id])
    expect(vi.mocked(chatSync.noteSaved)).toHaveBeenCalledWith([store().byId(b.id)], [])
    expect(files.data.has(a.id)).toBe(true)
  })

  it('deletes a chat with its sub-agents, from disk too', async () => {
    const files = memoryChatFiles()
    await store().load(files)
    const t = store().create({ projectPath: PROJECT, agent: 'claude' })
    const child = store()._createSubagent(t.id, { toolId: 'tool1', title: 'Look around' })!
    const grandchild = store()._createSubagent(child.id, { toolId: 'tool2', title: 'Deeper' })!
    await store().flush()
    expect(files.data.size).toBe(3)
    store().setDraft(t.id, 'half written')
    vi.mocked(chatSync.noteSaved).mockClear()
    store().remove(t.id)
    await store().flush()
    expect(files.data.size).toBe(0)
    expect(store().drafts[t.id]).toBeUndefined()
    const removed = vi.mocked(chatSync.noteSaved).mock.calls.flatMap(([, removed]) => removed)
    expect(removed.map(r => r.id).sort()).toEqual([t.id, child.id, grandchild.id].sort())
    expect(removed.every(r => r.projectPath === PROJECT)).toBe(true)
  })

  it('tells the environment about a deleted chat it never saved here', async () => {
    const files = memoryChatFiles()
    await store().load(files)
    const source = vi.mocked(chatSync.attachRemoteChats).mock.calls[0]![0] as ReturnType<ReturnType<typeof store>['remoteSource']>
    // A chat pulled from the environment a moment ago: its own save has not run yet.
    source.adopt([oldChat({ id: 't-fresh' })])
    expect(store().byId('t-fresh')).not.toBeNull()
    vi.mocked(chatSync.noteSaved).mockClear()

    store().remove('t-fresh')
    const removed = vi.mocked(chatSync.noteSaved).mock.calls.flatMap(([, gone]) => gone)
    expect(removed).toEqual([{ id: 't-fresh', projectPath: PROJECT }])
    // Once, not again from the save the adoption left pending.
    await store().flush()
    expect(vi.mocked(chatSync.noteSaved).mock.calls.flatMap(([, gone]) => gone)).toHaveLength(1)
  })

  it('tolerates chats written by older builds', async () => {
    const files = memoryChatFiles({ 't-old1': JSON.stringify(oldChat()), broken: '{nope', 'x': JSON.stringify({ id: '../escape', messages: [] }) })
    await store().load(files)
    expect(Object.keys(store().threads)).toEqual(['t-old1'])
    const t = store().byId('t-old1')!
    expect(t).toMatchObject({ status: 'working', mode: 'ask', model: 'default', effort: null })
    expect(t.messages[0]!.attachments).toEqual([])
    expect(t.messages[1]!.parts).toEqual([
      { type: 'tool', id: 'x', tool: 'bash', target: 'ls', status: 'error', summary: 'did not finish' },
      { type: 'approval', id: 'p', command: 'rm', reason: '', state: 'cancelled' },
    ])
    // The normalised chat is saved back, and chat sync is attached to the store.
    await store().flush()
    expect(JSON.parse(files.data.get('t-old1')!).status).toBe('working')
    expect(vi.mocked(chatSync.attachRemoteChats)).toHaveBeenCalledOnce()
  })

  it('adopts chats from the environment and drops deleted ones', async () => {
    await store().load(memoryChatFiles())
    const source = vi.mocked(chatSync.attachRemoteChats).mock.calls[0]![0] as ReturnType<ReturnType<typeof store>['remoteSource']>
    const adopted = source.adopt([oldChat({ id: 't-remote', status: 'running' }), oldChat({ id: '../../etc' })])
    expect(adopted.map(t => t.id)).toEqual(['t-remote'])
    expect(store().byId('t-remote')!.status).toBe('working')
    expect(source.busy(store().byId('t-remote')!)).toBe(false)
    // A newer copy replaces the one here.
    source.adopt([{ ...store().byId('t-remote')!, title: 'Renamed elsewhere' }])
    expect(store().byId('t-remote')!.title).toBe('Renamed elsewhere')
    source.drop(['t-remote'])
    expect(store().byId('t-remote')).toBeNull()
  })

  it('marks a result read without opening it or changing a run on another computer', async () => {
    await store().load(memoryChatFiles())
    store().remoteSource().adopt([oldChat({ id: 'a', status: 'done' }), oldChat({ id: 'b', status: 'running' })])
    store().setViewing('other')
    store().markRead('a')
    store().markRead('b')
    expect(store().viewing).toBe('other')
    expect(store().byId('a')).toMatchObject({ status: 'done', seen: true })
    expect(store().byId('b')?.seen).toBe(false)
    store().setViewing(null)
  })

  it('remembers a run another computer has going, until a newer copy says it ended', async () => {
    await store().load(memoryChatFiles())
    const source = vi.mocked(chatSync.attachRemoteChats).mock.calls[0]![0] as ReturnType<ReturnType<typeof store>['remoteSource']>
    source.adopt([oldChat({ id: 't-pc', status: 'running', updatedAt: 42 })])
    // The copy here is plain Working (nothing runs here), but the phone knows who is running it.
    expect(store().byId('t-pc')!.status).toBe('working')
    expect(store().elsewhere['t-pc']).toMatchObject({ status: 'running', at: 42 })
    // It still takes the next copy: the chat is not "running here".
    expect(source.busy(store().byId('t-pc')!)).toBe(false)
    source.adopt([oldChat({ id: 't-pc', status: 'waiting', updatedAt: 50 })])
    expect(store().elsewhere['t-pc']).toMatchObject({ status: 'waiting', at: 50, asks: 'approval' })
    // The run ended there: the chat is just Working again, with no one running it.
    source.adopt([oldChat({ id: 't-pc', status: 'working', updatedAt: 60 })])
    expect(store().elsewhere['t-pc']).toBeUndefined()
    source.adopt([oldChat({ id: 't-pc2', status: 'running' })])
    expect(store().elsewhere['t-pc2']).toBeDefined()
    // Deleting the chat forgets it too.
    store().remove('t-pc2')
    expect(store().elsewhere['t-pc2']).toBeUndefined()
  })

  it('never saves what it knows of another computer\'s run into the chat', async () => {
    const files = memoryChatFiles()
    await store().load(files)
    const source = vi.mocked(chatSync.attachRemoteChats).mock.calls[0]![0] as ReturnType<ReturnType<typeof store>['remoteSource']>
    source.adopt([oldChat({ id: 't-pc', status: 'running' })])
    await store().flush()
    const saved = JSON.parse(files.data.get('t-pc')!)
    expect(saved.status).toBe('working')
    expect(JSON.stringify(saved)).not.toContain('elsewhere')
  })

  it('reuses an untouched new chat, and keeps busy chats from being archived', async () => {
    await store().load(memoryChatFiles())
    const a = store().create({ projectPath: PROJECT, agent: 'claude' })
    const again = store().create({ projectPath: PROJECT, agent: 'codex' })
    expect(again.id).toBe(a.id)
    expect(again).toMatchObject({ agent: 'codex', model: 'default' })
    store().edit(a.id, (d) => { d.status = 'running' })
    store().archive(a.id)
    expect(store().byId(a.id)!.archived).toBeUndefined()
    store().edit(a.id, (d) => { d.status = 'working' })
    store().archive(a.id)
    expect(listed().live).toEqual([])
    expect(listed().archived.map(t => t.id)).toEqual([a.id])
  })

  it('starts a chat with the model and effort chosen for its agent', async () => {
    await store().load(memoryChatFiles())
    usePrefs.setState({ chatDefaults: { codex: { model: 'gpt-5.5', effort: 'high' }, claude: { model: 'opus' } } })
    const a = store().create({ projectPath: PROJECT, agent: 'codex' })
    expect(a).toMatchObject({ agent: 'codex', model: 'gpt-5.5', effort: 'high' })
    // The untouched chat it reuses for another agent takes that one's.
    expect(store().create({ projectPath: PROJECT, agent: 'claude' })).toMatchObject({ id: a.id, model: 'opus', effort: null })
    expect(store().create({ projectPath: PROJECT, agent: 'opencode' })).toMatchObject({ id: a.id, model: 'default', effort: null })
    store().setAgent(a.id, 'codex')
    expect(store().byId(a.id)).toMatchObject({ agent: 'codex', model: 'gpt-5.5', effort: 'high' })

    // What is asked for wins; the chosen effort goes only with the chosen model.
    const make = (over: object) => store().create({ projectPath: PROJECT, agent: 'codex', fresh: true, ...over })
    expect(make({ model: 'gpt-5.4' })).toMatchObject({ model: 'gpt-5.4', effort: null })
    expect(make({ model: 'gpt-5.5' })).toMatchObject({ model: 'gpt-5.5', effort: 'high' })
    expect(make({ effort: null })).toMatchObject({ model: 'gpt-5.5', effort: null })
  })

  it('starts with the agent\'s own model where the environment does not offer the chosen one', async () => {
    await store().load(memoryChatFiles())
    usePrefs.setState({ chatDefaults: { codex: { model: 'gpt-reserve', effort: 'medium' } } })
    const make = () => store().create({ projectPath: 'env://h1/listed/home/agent/shop', agent: 'codex', fresh: true })
    expect(make()).toMatchObject({ model: 'default', effort: null })
    const { simulatedSpawn } = await import('@/agents/simulated')
    remote.spawnFor.mockImplementationOnce((agent, path) => simulatedSpawn(agent, path, { pace: 0 }))
    await refreshAgentModels('codex', 'env://h1/listed/home/agent/shop')
    expect(make()).toMatchObject({ model: 'gpt-reserve', effort: 'medium' })
  })

  it('sets a chat working or settled as the desktop does, and leaves a run its status', async () => {
    const files = memoryChatFiles()
    await store().load(files)
    const a = store().create({ projectPath: PROJECT, agent: 'claude' })
    store().edit(a.id, (d) => { d.seen = false })
    await store().flush()
    vi.mocked(chatSync.noteSaved).mockClear()

    store().setStatus(a.id, 'done')
    expect(store().byId(a.id)).toMatchObject({ status: 'done', seen: true })
    await store().flush()
    expect(JSON.parse(files.data.get(a.id)!)).toMatchObject({ status: 'done' })
    expect(vi.mocked(chatSync.noteSaved)).toHaveBeenCalledWith([store().byId(a.id)], [])

    // Picking a status brings an archived chat back.
    store().archive(a.id)
    store().setStatus(a.id, 'working')
    expect(store().byId(a.id)).toMatchObject({ status: 'working', archived: false })
    expect(listed().live.map(t => t.id)).toEqual([a.id])

    // While a run is active (or waits for the user) it owns the status.
    for (const busy of ['queued', 'running', 'waiting'] as const) {
      store().edit(a.id, (d) => { d.status = busy })
      store().setStatus(a.id, 'done')
      expect(store().byId(a.id)!.status).toBe(busy)
    }
    // A failed run can be moved on from.
    store().edit(a.id, (d) => { d.status = 'error' })
    store().setStatus(a.id, 'done')
    expect(store().byId(a.id)!.status).toBe('done')
    // An unknown chat is ignored.
    expect(() => store().setStatus('t-nope', 'done')).not.toThrow()
    expect(store().byId('t-nope')).toBeNull()
  })

  it('answers a question, keeping secret answers out of the chat', async () => {
    await store().load(memoryChatFiles())
    const t = store().create({ projectPath: PROJECT, agent: 'claude' })
    const m = store()._pushAgentMessage(t.id)!
    store()._pushPart(t.id, m.id, {
      type: 'question',
      id: 'q1',
      state: 'pending',
      questions: [{ question: 'Which?', options: [{ label: 'A' }] }, { question: 'Token?', options: [], freeText: true, secret: true }],
    })
    store().edit(t.id, (d) => { d.status = 'waiting' })
    store().answerQuestion(t.id, m.id, 0, [['A'], ['s3cret']])
    const part = store().byId(t.id)!.messages[0]!.parts[0]!
    expect(part).toMatchObject({ state: 'answered', answers: [['A'], ['••••••']] })
    expect(store().byId(t.id)!.status).toBe('running')
  })

  describe('a new chat in a worktree', () => {
    beforeEach(() => {
      remote.gitWorktrees.mockClear()
      remote.gitWorktreeAdd.mockClear()
    })

    it('is its own blank chat, waiting for the worktree', async () => {
      await store().load(memoryChatFiles())
      const plain = store().create({ projectPath: PROJECT, agent: 'claude' })
      const wt = store().create({ projectPath: PROJECT, agent: 'claude', inWorktree: true })
      expect(wt.id).not.toBe(plain.id)
      expect(wt.awaitingWorktree).toBe(true)
      expect(store().create({ projectPath: PROJECT, agent: 'codex', inWorktree: true }).id).toBe(wt.id)
      expect(plain.awaitingWorktree).toBeUndefined()
    })

    it('adds the worktree on a branch named from the first message, skipping taken names, then runs there', async () => {
      await store().load(memoryChatFiles())
      remote.gitWorktrees.mockResolvedValueOnce({
        worktrees: [
          { path: 'env://h1/dev/home/agent/shop', branch: 'main', isMain: true },
          { path: 'env://h1/dev/home/agent/shop.worktrees/fix-the-login-redirect', branch: 'other', isMain: false },
        ],
        branches: ['main', 'fix-the-login-redirect-2'],
      })
      // Taken since the list was read: the next number is tried.
      remote.gitWorktreeAdd.mockRejectedValueOnce(new Error('env://h1/dev/home/agent/shop.worktrees/fix-the-login-redirect-3 already exists; pick another branch name'))
      const t = store().create({ projectPath: PROJECT, agent: 'claude', inWorktree: true })
      await store().send(t.id, 'Fix the login redirect!')
      expect(remote.gitWorktreeAdd.mock.calls.map(c => c[1])).toEqual(['fix-the-login-redirect-3', 'fix-the-login-redirect-4'])
      const after = store().byId(t.id)!
      expect(after).toMatchObject({ worktree: 'env://h1/dev/home/agent/shop.worktrees/fix-the-login-redirect-4', branch: 'fix-the-login-redirect-4' })
      expect(after.awaitingWorktree).toBeUndefined()
      expect(store().workdirFor(t.id)).toBe(after.worktree)
      // The (fake) agent then ran and ended: the chat is not left working.
      expect(['queued', 'running', 'waiting']).not.toContain(after.status)
    })

    it('ends cleanly with the reason when the worktree cannot be made, and tries again on the next message', async () => {
      await store().load(memoryChatFiles())
      remote.gitWorktreeAdd.mockRejectedValueOnce(new Error('/home/agent/notes in dev is not inside a git repository'))
      const t = store().create({ projectPath: PROJECT, agent: 'claude', inWorktree: true })
      await store().send(t.id, 'Tidy up')
      let now = store().byId(t.id)!
      expect(now.status).toBe('error')
      expect(now.awaitingWorktree).toBe(true)
      const notice = now.messages.at(-1)!.parts[0]!
      expect(notice).toMatchObject({ type: 'notice', level: 'error' })
      expect((notice as { text: string }).text).toBe('Could not make a worktree for this chat: /home/agent/notes in dev is not inside a git repository. Nothing ran yet; send a message to try again (what you wrote goes along).')
      // Other failures are not retried under another name.
      expect(remote.gitWorktreeAdd).toHaveBeenCalledOnce()

      await store().send(t.id, 'and the tests')
      now = store().byId(t.id)!
      // Named from the first message still.
      expect(remote.gitWorktreeAdd.mock.calls.at(-1)![1]).toBe('tidy-up')
      expect(now.worktree).toBe('env://h1/dev/home/agent/shop.worktrees/tidy-up')
    })

    it('does not start the agent when stopped while the worktree is made', async () => {
      await store().load(memoryChatFiles())
      let release!: () => void
      remote.gitWorktreeAdd.mockImplementationOnce(async (_p, branch) => {
        await new Promise<void>((r) => { release = r })
        return { path: `env://h1/dev/home/agent/shop.worktrees/${branch}`, branch, isMain: false }
      })
      const t = store().create({ projectPath: PROJECT, agent: 'claude', inWorktree: true })
      const sending = store().send(t.id, 'Slow one')
      await vi.waitFor(() => expect(remote.gitWorktreeAdd).toHaveBeenCalled())
      expect(store().byId(t.id)!.status).toBe('queued')
      store().stop(t.id)
      expect(store().byId(t.id)!.status).toBe('working')
      release()
      await sending
      const now = store().byId(t.id)!
      expect(now).toMatchObject({ status: 'working', worktree: 'env://h1/dev/home/agent/shop.worktrees/slow-one' })
      // Only the user's message: no agent turn was started.
      expect(now.messages.map(m => m.role)).toEqual(['user'])
    })
  })

  describe('status hook', () => {
    it('hears a change with what the chat was, how it ended and what is on screen', () => {
      const t = store().create({ projectPath: PROJECT, agent: 'claude' })
      const heard: unknown[][] = []
      setStatusHook((c, before, outcome, ctx) => { heard.push([c.id, before, c.status, outcome, ctx]) })
      store()._setStatus(t.id, 'running')
      store().setViewing(t.id)
      store()._setStatus(t.id, 'working', 'done')
      expect(heard).toEqual([
        [t.id, 'working', 'running', undefined, { viewing: null, queued: 0 }],
        [t.id, 'running', 'working', 'done', { viewing: t.id, queued: 0 }],
      ])
      store().setViewing(null)
    })

    it('never lets a listener that throws break the chat', () => {
      const t = store().create({ projectPath: PROJECT, agent: 'claude' })
      setStatusHook(() => { throw new Error('boom') })
      expect(() => store()._setStatus(t.id, 'running')).not.toThrow()
      expect(store().byId(t.id)!.status).toBe('running')
      setStatusHook(null)
    })
  })
})

describe('message actions', () => {
  const chat = (): Thread => ({
    ...oldChat({ id: 't-act1', status: 'working', sessionId: 's1' }),
    messages: [
      { id: 'a', role: 'user', parts: [{ type: 'text', text: 'first' }], createdAt: 1 },
      { id: 'b', role: 'agent', parts: [{ type: 'text', text: 'answer' }], createdAt: 2 },
      { id: 'c', role: 'user', parts: [{ type: 'text', text: 'second' }], createdAt: 3, pinned: true },
    ],
  })
  const seed = () => useThreads.setState(s => ({ threads: { ...s.threads, 't-act1': chat() } }))

  it('pins and unpins a message', () => {
    seed()
    store().togglePin('t-act1', 'a')
    expect(store().byId('t-act1')!.messages[0]!.pinned).toBe(true)
    store().togglePin('t-act1', 'a')
    expect(store().byId('t-act1')!.messages[0]!.pinned).toBeUndefined()
  })

  it('counts what a cut would remove', () => {
    seed()
    expect(store().cutCount('t-act1', 'b')).toBe(2)
    expect(store().cutCount('t-act1', 'nope')).toBe(0)
  })

  it('branches a new chat with the earlier messages as text and nothing pinned', () => {
    seed()
    const made = store().branchFrom('t-act1', 'b')!
    expect(made.id).not.toBe('t-act1')
    expect(made.title).toBe('Old one (branch)')
    expect(made.messages.map(m => m.role)).toEqual(['user', 'agent'])
    expect(made.messages.every(m => !m.pinned)).toBe(true)
    expect(made.history).toMatch(/User: first\n\nAssistant: answer/)
    expect(made.sessionId).toBeUndefined()
    // The source is untouched.
    expect(store().byId('t-act1')!.messages).toHaveLength(3)
  })
})

describe('restoreMark (the undo of a swipe)', () => {
  beforeEach(async () => { await store().load(memoryChatFiles()) })
  const make = () => store().create({ projectPath: PROJECT, agent: 'claude' })

  it('puts a settled chat back as it was', async () => {
    const t = make()
    const { markOf } = await import('@/state/threadModel')
    const before = markOf(store().byId(t.id)!)
    store().setStatus(t.id, 'done')
    const after = markOf(store().byId(t.id)!)
    store().restoreMark(t.id, before, after)
    expect(store().byId(t.id)!.status).toBe(before.status)
    expect(store().byId(t.id)!.archived).toBe(before.archived)
  })

  it('brings an archived chat back to the list', async () => {
    const t = make()
    const { markOf } = await import('@/state/threadModel')
    store().setStatus(t.id, 'working')
    const before = markOf(store().byId(t.id)!)
    store().archive(t.id)
    expect(store().byId(t.id)!.archived).toBe(true)
    store().restoreMark(t.id, before, markOf(store().byId(t.id)!))
    expect(store().byId(t.id)!.archived).toBeFalsy()
  })

  it('does nothing once the chat has been moved on since the swipe', async () => {
    const t = make()
    const { markOf } = await import('@/state/threadModel')
    const before = markOf(store().byId(t.id)!)
    store().setStatus(t.id, 'done')
    const after = markOf(store().byId(t.id)!)
    store().setStatus(t.id, 'working') // someone put it back by hand, or another change
    store().archive(t.id)
    store().restoreMark(t.id, before, after)
    expect(store().byId(t.id)!.archived).toBe(true)
  })
})

it('preserves provider identity and prevents edits or sends to team and provider chats', async () => {
  const { normalizeLoaded } = await import('./threadModel')
  for (const raw of [oldChat({ agent: 'kimi', model: 'kimi-k2' }), oldChat({ team: { run: 'r', persona: 'a' } })]) {
    const chat = normalizeLoaded(raw)
    expect(chat.agent).toBe(raw.agent)
    if (chat.agent === 'kimi') expect(chat.model).toBe('kimi-k2')
    useThreads.setState({ threads: { [chat.id]: chat } })
    await store().send(chat.id, 'no')
    await store().regenerate(chat.id, chat.messages[0]!.id)
    expect(store().byId(chat.id)).toBe(chat)
  }
})

describe('/handoff', () => {
  /** Every message the simulated Claude Code was sent, as its agent reads it. */
  let sent: string[] = []
  beforeEach(async () => {
    const { simulatedSpawn } = await import('@/agents/simulated')
    sent = []
    remote.spawnFor.mockImplementation((agent, path) => {
      const spawn = simulatedSpawn(agent, path, { pace: 1 })
      return async (args, handlers, env) => {
        const p = await spawn(args, handlers, env)
        return {
          ...p,
          write: (line: string) => {
            const m = JSON.parse(line)
            if (m.type === 'user') sent.push(typeof m.message.content === 'string' ? m.message.content : m.message.content.map((c: { text?: string }) => c.text ?? '').join(''))
            return p.write(line)
          },
        }
      }
    })
    await store().load(memoryChatFiles())
    useThreads.setState({ followUp: 'queue', replying: {}, viewing: null })
  })
  afterEach(() => { remote.spawnFor.mockImplementation(() => { throw new Error('no spawning here') }) })

  const textOf = (t: Thread, i: number) => t.messages.at(i)!.parts.map(p => (p.type === 'text' ? p.text : '')).join('')
  const notices = (t: Thread, i: number) => t.messages.at(i)!.parts.flatMap(p => (p.type === 'notice' ? [p.text] : []))

  /** A chat with one answered message behind it. */
  async function talked(over: Partial<Thread> = {}): Promise<string> {
    const t = store().create({ projectPath: PROJECT, agent: 'claude', model: 'opus', mode: 'plan', effort: 'high', branch: 'fix/greeting' })
    await store().send(t.id, 'Fix the greeting')
    store().edit(t.id, (d) => { Object.assign(d, over) })
    sent = []
    return t.id
  }
  const made = (from: string) => store().byId(store().continued[from])!

  it('starts a new chat with the handoff, in the same folder and with the same settings', async () => {
    const worktree = `${PROJECT}.worktrees/greeting`
    const id = await talked({ worktree })
    await store().send(id, '/handoff the tests come next')

    // The chat keeps the command as typed; the agent got the instructions, with the notes.
    const old = store().byId(id)!
    expect(textOf(old, -2)).toBe('/handoff the tests come next')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatch(/^Write a handoff so a fresh agent/)
    expect(sent[0]).toMatch(/the tests come next$/)

    const next = made(id)
    const handoff = textOf(old, -1)
    expect(handoff).toMatch(/^## Goal/)
    expect(next).toEqual({
      id: next.id,
      projectPath: PROJECT,
      title: 'Fix the greeting (continued)',
      agent: 'claude',
      model: 'opus',
      mode: 'plan',
      effort: 'high',
      status: 'working',
      messages: [{
        id: next.messages[0]!.id,
        role: 'agent',
        parts: [
          { type: 'notice', level: 'info', text: 'Continues “Fix the greeting”. Claude Code gets this handoff with your first message, not the conversation before it.' },
          { type: 'text', text: handoff },
        ],
        createdAt: next.createdAt,
        outcome: 'done',
      }],
      createdAt: next.createdAt,
      updatedAt: next.createdAt,
      seen: true,
      branch: 'fix/greeting',
      continues: id,
      history: expect.stringContaining(`<handoff>\n${handoff}\n</handoff>`),
      worktree,
    })
    expect(notices(old, -1)).toEqual(['Continued in a new chat: “Fix the greeting (continued)”.'])
    expect(old).toMatchObject({ status: 'working', title: 'Fix the greeting' })
  })

  it('gives the handoff to the agent once, with the first message', async () => {
    const id = await talked()
    await store().send(id, '/handoff')
    const next = made(id)
    sent = []
    await store().send(next.id, 'Go on')
    await store().send(next.id, 'And then?')
    expect(sent[0]).toBe(`${next.history}\n\nGo on`)
    expect(sent[1]).toBe('And then?')
    expect(store().byId(next.id)!.history).toBeUndefined()
    expect(store().byId(next.id)!.title).toBe('Fix the greeting (continued)')
  })

  it('says so when there is nothing to hand off, and never becomes a title', async () => {
    const t = store().create({ projectPath: PROJECT, agent: 'claude', mode: 'plan' })
    await store().send(t.id, '/handoff')
    const now = store().byId(t.id)!
    expect(now).toMatchObject({ title: 'New chat', status: 'working' })
    expect(notices(now, -1)).toEqual(['Nothing to hand off yet: /handoff starts a new chat from a conversation that has gone on for a while.'])
    expect(sent).toEqual([])
    expect(store().continued).toEqual({})
    await store().send(t.id, 'Fix the header')
    expect(store().byId(t.id)!.title).toBe('Fix the header')
  })

  it('makes no new chat from a stopped, failed or empty reply', async () => {
    const id = await talked()
    const stopping = store().send(id, '/handoff')
    await vi.waitFor(() => expect(textOf(store().byId(id)!, -1)).not.toBe(''))
    store().stop(id)
    await stopping
    expect(store().byId(id)!.messages.at(-1)!.outcome).toBe('stopped')

    remote.spawnFor.mockImplementationOnce(() => { throw new Error('no connection') })
    await store().send(id, '/handoff')
    expect(store().byId(id)!.messages.at(-1)!.outcome).toBe('error')

    store()._appendUser(id, '/handoff', [])
    store()._pushAgentMessage(id)
    expect(store()._continueIn(id)).toBeNull()

    expect(Object.keys(store().threads)).toEqual([id])
    expect(store().continued).toEqual({})
  })

  it('moves messages written meanwhile to the new chat, with what they quote, and never into the handoff', async () => {
    const id = await talked()
    const quoted = store().byId(id)!.messages[0]!
    const running = store().send(id, '/handoff')
    await vi.waitFor(() => expect(store().byId(id)!.status).toBe('running'))
    // Asked to steer, twice over: the handoff still takes nothing.
    store().setFollowUp('steer')
    useThreads.setState({ replying: { [id]: quoted.id } })
    await store().send(id, 'Do this first')
    await store().sendNow(id, store().queue[id]![0]!.id)
    expect(store().queue[id]).toHaveLength(1)
    await running

    const next = made(id)
    await vi.waitFor(() => expect(store().byId(next.id)!.messages).toHaveLength(3))
    await vi.waitFor(() => expect(store().byId(next.id)!.messages.at(-1)!.outcome).toBe('done'))
    expect(store().queue).toEqual({})
    const moved = '[Quoted user message for context only]\n> Fix the greeting\n\n[User reply]\nDo this first'
    const asked = store().byId(next.id)!.messages[1]!
    expect(asked).toMatchObject({ role: 'user', parts: [{ type: 'text', text: moved }] })
    expect(asked.replyTo).toBeUndefined()
    expect(sent).toHaveLength(2)
    expect(sent[1]).toBe(`${next.history}\n\n${moved}`)
    expect(textOf(store().byId(id)!, -2)).toBe('/handoff')
  })

  it('forgets where a chat went when asked, and with either chat deleted', async () => {
    const id = await talked()
    await store().send(id, '/handoff')
    const next = made(id)
    store().clearContinued(id)
    expect(store().continued).toEqual({})
    useThreads.setState({ continued: { [id]: next.id, other: 'x' } })
    store().remove(next.id)
    expect(store().continued).toEqual({ other: 'x' })
    useThreads.setState({ continued: { [id]: 'x' } })
    store().remove(id)
    expect(store().continued).toEqual({})
  })

  it('leaves team, sub-agent and provider chats alone', async () => {
    for (const raw of [oldChat({ agent: 'kimi' }), oldChat({ team: { run: 'r', persona: 'a' } }), oldChat({ parentId: 'p' })]) {
      useThreads.setState({ threads: { [raw.id]: raw } })
      await store().send(raw.id, '/handoff')
      expect(store().threads).toEqual({ [raw.id]: raw })
    }
  })
})

describe('/ask', () => {
  const chat = (over: Partial<Thread> = {}) => {
    const t = store().create({ projectPath: PROJECT, agent: 'claude', model: 'opus', mode: 'plan', branch: 'fix/greeting' })
    store().edit(t.id, (d) => { Object.assign(d, { title: 'Fix the greeting' }, over) })
    return t.id
  }
  const calledBy = (id: string) => Object.values(store().threads).find(t => t.callOf === id)!
  const answer = (id: string) => store().byId(id)!.messages.at(-1)!

  beforeEach(async () => {
    const { simulatedSpawn } = await import('@/agents/simulated')
    remote.spawnFor.mockImplementation((agent, path) => simulatedSpawn(agent, path, { pace: 1 }))
    await store().load(memoryChatFiles())
    useThreads.setState({ followUp: 'queue', replying: {}, viewing: null })
  })
  afterEach(() => { remote.spawnFor.mockImplementation(() => { throw new Error('no spawning here') }) })

  it('leaves the row the desktop leaves: it opens the called chat, the reply is under it', async () => {
    const id = chat()
    const asking = store().send(id, '/ask claude:sonnet is the cache the reason?')
    await vi.waitFor(() => expect(answer(id).parts[0]).toMatchObject({ type: 'tool', tool: 'other', label: 'Asked', target: 'Claude Code · Sonnet', status: 'running', childId: calledBy(id).id }))
    expect(store().byId(id)!.status).toBe('running')
    await asking

    const [row, reply] = answer(id).parts
    expect(row).toMatchObject({ status: 'ok' })
    expect(row).not.toHaveProperty('summary')
    expect(reply).toMatchObject({ type: 'text' })
    expect(answer(id).outcome).toBe('done')
    expect(store().byId(id)).toMatchObject({ status: 'working' })
    expect(store().byId(id)!.carry).toContain('In this chat I asked Claude Code · Sonnet:\nis the cache the reason?\nIt replied:')
    expect(calledBy(id)).toMatchObject({ agent: 'claude', model: 'sonnet', mode: 'plan', branch: 'fix/greeting' })
  })

  it('asks with the model and effort chosen for that agent, once the environment has said that it has them', async () => {
    usePrefs.setState({ chatDefaults: { codex: { model: 'gpt-reserve', effort: 'medium' } } })
    const id = chat({ projectPath: 'env://h1/ask/home/agent/shop' })
    await store().send(id, '/ask codex why?')
    expect(calledBy(id)).toMatchObject({ agent: 'codex', model: 'gpt-reserve', effort: 'medium' })
    expect(answer(id).parts[0]).toMatchObject({ label: 'Asked', target: 'Codex · GPT-Reserve', status: 'ok' })
  })

  it('asks nobody when stopped while the models are read', async () => {
    usePrefs.setState({ chatDefaults: { codex: { model: 'gpt-reserve' } } })
    const id = chat({ projectPath: 'env://h1/ask-stop/home/agent/shop' })
    const asking = store().send(id, '/ask codex why?')
    expect(store().byId(id)!.status).toBe('queued')
    store().stop(id)
    await asking
    expect(calledBy(id)).toBeUndefined()
    expect(store().byId(id)!.status).toBe('working')
  })

  it('says so when the call is stopped, to the agent too', async () => {
    const id = chat()
    const asking = store().send(id, '/ask claude why?')
    await vi.waitFor(() => expect(calledBy(id)?.status).toBe('running'))
    store().stop(id)
    await asking
    expect(answer(id).parts).toMatchObject([{ type: 'tool', status: 'error', summary: 'stopped' }, { type: 'notice', level: 'info', text: 'Stopped.' }])
    expect(answer(id).outcome).toBe('stopped')
    expect(store().byId(id)!.status).toBe('working')
    expect(store().byId(id)!.carry).toContain('The call was stopped before it replied.')
  })

  it('says why when the call fails', async () => {
    remote.spawnFor.mockImplementation(() => async () => { throw new Error('No such program') })
    const id = chat()
    await store().send(id, '/ask claude why?')
    expect(answer(id).parts[0]).toMatchObject({ type: 'tool', status: 'error', summary: 'failed' })
    expect(answer(id).parts[1]).toMatchObject({ type: 'notice', level: 'error' })
    expect(store().byId(id)!.status).toBe('error')
    expect(store().byId(id)!.carry).toContain('The call failed: ')
  })

  it('says at once what is wrong with a call, as news and not as a failure', async () => {
    const wrong: Array<[string, string, Partial<Thread>?]> = [
      ['/ask', 'Say whom to ask, then the question, for example /ask codex is this migration safe? You can ask: claude, codex, opencode.'],
      ['/ask claude', 'Write the question after the agent: /ask claude, then the question.'],
      ['/ask gemini why?', 'No agent you can ask goes by “gemini”. You can ask: claude, codex, opencode.'],
      ['/ask c why?', '“c” could be claude, codex: type more of the name.'],
      ['/ask claude:--help why?', 'Claude Code has no model “--help”. Its models: '],
      ['/ask claude why?', 'A chat started by a call cannot call another agent itself.', { callOf: 'other' }],
    ]
    for (const [text, says, over] of wrong) {
      const id = chat(over)
      const seen: string[] = []
      const stop = useThreads.subscribe(st => { seen.push(st.threads[id]!.status) })
      await store().send(id, text)
      stop()
      expect(answer(id).parts).toMatchObject([{ type: 'notice', level: 'info' }])
      expect((answer(id).parts[0] as { text: string }).text.startsWith(says)).toBe(true)
      expect(new Set(seen)).toEqual(new Set(['working']))
      expect(calledBy(id)).toBeUndefined()
    }
  })

  it('names a new chat after the question, and not after a call that went nowhere', async () => {
    const fresh = () => store().create({ projectPath: PROJECT, agent: 'claude', mode: 'plan', fresh: true }).id
    const id = fresh()
    await store().send(id, '/ask claude is the cache the reason?')
    expect(store().byId(id)!.title).toBe('is the cache the reason?')
    const wrong = fresh()
    await store().send(wrong, '/ask claude')
    expect(store().byId(wrong)!.title).toBe('New chat')
  })

  it('gives an /ask with a file to the chat\'s own agent, as the desktop does', async () => {
    const id = chat()
    await store().send(id, '/ask claude why?', [{ id: 'a1', name: 'log.txt', path: '/tmp/log.txt', size: 3 } as never])
    expect(calledBy(id)).toBeUndefined()
    expect(answer(id).parts.some(p => p.type === 'text')).toBe(true)
  })
})
