import { describe, expect, it } from 'vitest'
import type { Thread } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import type { SidebarFolds } from '~/utils/sidebar'
import { applyPlan, newOrchestration, startRun } from '~/utils/orchestration'
import type { Translate } from '@/i18n'
import { translate } from '@/i18n/translate'
import type { TeamRun } from '@/remote/teams'
import type { SliceRun } from '~/types/slices'
import { sliceRuns, type SliceRunName } from '../../../tests/fixtures/sliceRuns'
import { canPutAway, teamMark, PAST_CHATS, activityWord, askingRuns, comesBack, currentRun, envTrouble, familyRows, homeProjects, kidsOf, knownRuns, pastCounts, projectChats, projectRows, runText, whereOf, type ChatList, type ProjectRow } from './projectRows'

const en: Translate = (key, params, count) => translate('en', key, params, count)
const MANGO = 'env://h1/dev/home/agent/work/mango'
const SHOP = 'env://h1/dev/home/agent/work/shop'

let clock = 100
const chat = (id: string, over: Partial<Thread> = {}): Thread => ({
  id, projectPath: MANGO, title: id, agent: 'claude', model: '', mode: 'ask', status: 'working', messages: [], createdAt: clock--, updatedAt: 1, seen: true, ...over,
})
const chats = (n: number, over: Partial<Thread> = {}, name = 'c') => Array.from({ length: n }, (_, i) => chat(`${name}${i + 1}`, over))

function draft(path = MANGO, now = 1): Orchestration {
  const run = newOrchestration(path, { agent: 'codex', model: 'default' }, now)
  run.goal = 'Ship it'
  return run
}
function running(path = MANGO, now = 1): Orchestration {
  const run = draft(path, now)
  startRun(run)
  applyPlan(run, { phases: [{ title: 'One', goal: 'a', checks: ['a'] }, { title: 'Two', goal: 'b', checks: ['b'] }] })
  return run
}

function tree(threads: Thread[], { folds = {}, more = [], subs = {}, runs = [], elsewhere = {} }: {
  folds?: SidebarFolds; more?: ChatList[]; subs?: Record<string, boolean>; runs?: Orchestration[]; elsewhere?: Record<string, { status: 'running' | 'waiting'; at: number }>
} = {}) {
  const kids = kidsOf(threads)
  const [project] = homeProjects(threads, kids, runs, elsewhere)
  return projectRows(project!, kids, elsewhere, { folds, more: new Set(more), subs: new Map(Object.entries(subs)) })
}
const brief = (rows: ProjectRow[]) => rows.map((r) => {
  const what = r.kind === 'chat' || r.kind === 'sub' ? r.chat.id : r.kind === 'more' || r.kind === 'subs' || r.kind === 'fold' ? `${r.kind} ${r.count}` : r.kind
  return `${'  '.repeat(r.depth)}${what}`
})

describe('homeProjects', () => {
  const list = (threads: Thread[], runs: Orchestration[] = [], elsewhere = {}) => homeProjects(threads, kidsOf(threads), runs, elsewhere)

  it('puts the project with the newest chat first, whatever answered last', () => {
    const threads = [chat('old', { createdAt: 1, updatedAt: 99 }), chat('new', { projectPath: SHOP, createdAt: 2, updatedAt: 2 })]
    expect(list(threads).map(p => p.name)).toEqual(['shop', 'mango'])
  })

  it('tells two folders of the same name apart', () => {
    const other = 'env://h1/dev/home/agent/old/mango'
    expect(list([chat('a'), chat('b', { projectPath: other })]).map(p => p.name)).toEqual(['mango · work', 'mango · old'])
  })

  it('lists the projects found without chats last, folded, each once', () => {
    const NEW = 'env://h1/dev/home/agent/work/api'
    const threads = [chat('a'), chat('b', { projectPath: SHOP, archived: true, createdAt: 9999 })]
    const projects = homeProjects(threads, kidsOf(threads), [], {}, [MANGO, NEW])
    expect(projects.map(p => p.name)).toEqual(['mango', 'api', 'shop'])
    const rows = (p: (typeof projects)[number], folds: SidebarFolds) => brief(projectRows(p, new Map(), {}, { folds, more: new Set(), subs: new Map() }))
    expect(rows(projects[1]!, {})).toEqual(['project'])
    expect(rows(projects[1]!, { open: true })).toEqual(['project', '  empty'])
    expect(rows(projects[2]!, { open: true, archived: true })).toEqual(['project', '  empty', '  fold 1', '    b'])
  })

  it('keeps a project with only a run, and none for a draft or an archived run', () => {
    const run = running()
    expect(list([], [run]).map(p => p.run?.id)).toEqual([run.id])
    expect(list([], [draft(), { ...run, archived: true }])).toEqual([])
  })

  it('keeps a team\'s chats with their run, and shows them when the run is gone', () => {
    const run = running()
    const member = chat('lead', { team: { run: run.id, persona: 'p' } as Thread['team'] })
    expect(list([member, chat('a')], [run])[0]!.live.map(c => c.id)).toEqual(['a'])
    expect(list([member])[0]!.live.map(c => c.id)).toEqual(['lead'])
    // The run names it, though the chat itself does not say so.
    const named = { ...run, chats: { p: 'old' } } as Orchestration
    expect(list([chat('old'), chat('a')], [named])[0]!.live.map(c => c.id)).toEqual(['a'])
  })

  it('shows a project\'s newest run', () => {
    const [a, b] = [running(MANGO, 5), running(MANGO, 9)]
    expect(list([], [b, a])[0]!.run!.id).toBe(b.id)
  })

  it('counts what goes on, forks, the run and other computers\' runs included', () => {
    const threads = [
      chat('a', { status: 'waiting' }), chat('b', { status: 'error' }), chat('c'),
      chat('fork', { forkOf: 'c', status: 'waiting' }), chat('helper', { parentId: 'c', status: 'running' }),
    ]
    const [p] = list(threads, [running()], { c: { status: 'running', at: 1 } })
    expect(p!.activity).toEqual({ waiting: 2, failed: 1, running: 2 })
  })
})

describe('comesBack', () => {
  const back = (threads: Thread[], closedAt: number, runs: Orchestration[] = []) => comesBack(homeProjects(threads, kidsOf(threads), runs, {})[0]!, closedAt)

  it('leaves a project closed while its chats only go on', () => {
    expect(back([chat('a', { createdAt: 5, updatedAt: 99, status: 'running' }), chat('b', { createdAt: 4, status: 'error' })], 10)).toBe(false)
    expect(back([], 10, [running(MANGO, 5)])).toBe(false)
  })

  it('brings it back for a new chat, a new run or something that waits', () => {
    expect(back([chat('a', { createdAt: 11 })], 10)).toBe(true)
    expect(back([], 10, [running(MANGO, 11)])).toBe(true)
    expect(back([chat('a', { createdAt: 5, status: 'waiting' })], 10)).toBe(true)
    expect(back([chat('a', { createdAt: 5 }), chat('fork', { createdAt: 5, forkOf: 'a', status: 'waiting' })], 10)).toBe(true)
  })
})

describe('activityWord', () => {
  it('says the most urgent of it', () => {
    expect(activityWord({ waiting: 2, failed: 1, running: 1 }, en)).toEqual({ text: '2 need you', tone: 'waiting' })
    expect(activityWord({ waiting: 0, failed: 1, running: 1 }, en)?.text).toBe('1 failed')
    expect(activityWord({ waiting: 0, failed: 0, running: 3 }, en)?.text).toBe('3 running')
    expect(activityWord({ waiting: 0, failed: 0, running: 0 }, en)).toBeNull()
  })
})

describe('projectRows', () => {
  it('is only the folder while it is folded, and open until then', () => {
    expect(brief(tree([chat('a')], { folds: { open: false } }))).toEqual(['project'])
    expect(brief(tree([chat('a')]))).toEqual(['project', '  a'])
  })

  it('shows five chats, then how many more, and all of them on request', () => {
    const threads = chats(8)
    expect(brief(tree(threads))).toEqual(['project', '  c1', '  c2', '  c3', '  c4', '  c5', '  more 3'])
    expect(brief(tree(threads, { more: ['open'] })).slice(-2)).toEqual(['  c8', '  less'])
    expect(brief(tree(chats(6)))).toHaveLength(7)
  })

  it('never hides a chat that works, waits, has an unread result or works on another computer', () => {
    const threads = chats(12)
    Object.assign(threads[6]!, { status: 'running' })
    Object.assign(threads[7]!, { status: 'waiting' })
    Object.assign(threads[8]!, { seen: false })
    const rows = brief(tree(threads, { elsewhere: { c10: { status: 'running', at: 1 } } }))
    // What waits comes first and is one of the five.
    expect(rows).toEqual(['project', '  c8', '  c1', '  c2', '  c3', '  c4', '  c7', '  c9', '  c10', '  more 4'])
  })

  it('never hides a chat whose fork needs the person', () => {
    const threads = [...chats(8), chat('fork', { forkOf: 'c8', status: 'waiting' })]
    expect(brief(tree(threads)).slice(-3)).toEqual(['  c8', '    fork', '  more 2'])
  })

  it('offers a new chat where none is open', () => {
    expect(brief(tree([chat('a', { status: 'done' })]))).toEqual(['project', '  empty'])
  })

  it('brings settled and archived chats back on request, a long list in parts', () => {
    const threads = [chat('a'), ...chats(2, { status: 'done' }, 's'), chat('x', { archived: true })]
    expect(brief(tree(threads, { folds: { settled: true, archived: true } }))).toEqual(['project', '  a', '  fold 2', '    s1', '    s2', '  fold 1', '    x'])
    const [p] = homeProjects(threads, kidsOf(threads), [], {})
    expect(pastCounts(p!, kidsOf(threads), {})).toEqual({ settled: 2, archived: 1 })
    const many = brief(tree([chat('a'), ...chats(PAST_CHATS + 9, { status: 'done' }, 's')], { folds: { settled: true } }))
    expect(many.at(-1)).toBe('    more 9')
    expect(many).toHaveLength(3 + PAST_CHATS + 1)
  })

  it('hangs forks, called chats and sub-agents under their chat', () => {
    const threads = [chat('a'), chat('fork', { forkOf: 'a' }), chat('deep', { parentId: 'fork', status: 'running' }), chat('b')]
    expect(brief(tree(threads))).toEqual(['project', '  a', '    subs 2', '    fork', '      deep', '  b'])
  })

  it('folds several finished ones into a row, and the person\'s choice holds', () => {
    const threads = [chat('a'), chat('f1', { forkOf: 'a', createdAt: 1 }), chat('f2', { callOf: 'a', createdAt: 2 })]
    expect(brief(tree(threads))).toEqual(['project', '  a', '    subs 2'])
    expect(brief(tree(threads, { subs: { a: true } }))).toEqual(['project', '  a', '    subs 2', '    f1', '    f2'])
  })

  it('keeps a settled chat among the open ones while its fork needs the person', () => {
    const threads = [chat('a'), chat('done', { status: 'done' }), chat('fork', { forkOf: 'done', status: 'waiting' })]
    expect(brief(tree(threads))).toEqual(['project', '  a', '  done', '    fork'])
    const [p] = homeProjects(threads, kidsOf(threads), [], {})
    expect(pastCounts(p!, kidsOf(threads), {}).settled).toBe(0)
  })

  it('has each chat once', () => {
    const threads = [chat('a', { status: 'waiting' }), chat('b', { status: 'waiting' }), chat('fork', { forkOf: 'a' }), chat('c')]
    const ids = tree(threads).flatMap(r => (r.kind === 'chat' || r.kind === 'sub' ? [r.chat.id] : []))
    expect(ids.sort()).toEqual(['a', 'b', 'c', 'fork'])
  })

  it('gives an archived fork its own row, not one under its open chat', () => {
    const threads = [chat('a'), chat('fork', { forkOf: 'a', archived: true })]
    expect(brief(tree(threads, { folds: { archived: true } }))).toEqual(['project', '  a', '  fold 1', '    fork'])
  })

  it('stays finite with chats that name each other', () => {
    expect(() => tree([chat('a', { forkOf: 'b' }), chat('b', { forkOf: 'a' }), chat('c')])).not.toThrow()
  })

  it('shows the run first, and among the settled ones once its whole team is settled', () => {
    const run = running()
    expect(brief(tree([chat('a')], { runs: [run] }))).toEqual(['project', '  run', '  a'])
    run.status = 'paused'
    const member = chat('lead', { status: 'done', team: { run: run.id, persona: 'p' } as Thread['team'] })
    expect(brief(tree([chat('a'), member], { runs: [run] }))).toEqual(['project', '  a'])
    expect(brief(tree([chat('a'), member], { runs: [run], folds: { settled: true } }))).toEqual(['project', '  a', '  fold 1', '    run'])
  })

  it('has a key of its own for every row, and lines that end at the last one', () => {
    const rows = tree([...chats(9), chat('f', { forkOf: 'c1' }), ...chats(3, { status: 'done' }, 's')], { folds: { settled: true } })
    expect(new Set(rows.map(r => r.key)).size).toBe(rows.length)
    expect(rows[0]).toMatchObject({ opens: true, lines: [] })
    expect(rows.at(-1)!.lines.every(l => !l.goes)).toBe(true)
    expect(rows.find(r => r.key === 'c1')!.opens).toBe(true)
    expect(rows.find(r => r.key === 'c2')!.opens).toBe(false)
  })
})

describe('runText', () => {
  it('says which phase a run is in, and what it waits for', () => {
    const run = running()
    expect(runText(run, [], {}, en)).toEqual({ text: 'Phase 1 of 2', tone: 'running', needsYou: false })
    run.decisions = [{ id: 'd', status: 'pending', kind: 'plan' } as never]
    expect(runText(run, [], {}, en)).toEqual({ text: 'Awaiting approval', tone: 'waiting', needsYou: true })
  })

  it('reads a failed run as failed', () => {
    expect(runText({ ...running(), status: 'failed' }, [], {}, en)).toMatchObject({ text: 'Failed', tone: 'error' })
  })
})

describe('askingRuns', () => {
  it('has every run that waits for the person, the newest first', () => {
    const asks = (now: number, path?: string) => ({ ...running(path, now), decisions: [{ id: 'd', status: 'pending', kind: 'plan' } as never] })
    const [older, newer, calm] = [asks(1), asks(2, SHOP), running(MANGO, 3)]
    expect(askingRuns([older, calm, newer, { ...asks(4), archived: true }, draft()], [], {}, en).map(r => r.id)).toEqual([newer.id, older.id])
  })
})

describe('projectChats', () => {
  const member = (id: string, run: Orchestration, over: Partial<Thread> = {}) => chat(id, { team: { run: run.id, persona: 'p' } as Thread['team'], ...over })

  it('leaves out the team of every run, of earlier ones and among the archived chats too', () => {
    const [first, second] = [running(MANGO, 1), running(MANGO, 2)]
    const threads = [chat('a'), member('t1', first), member('t2', second), member('t3', first, { archived: true }), chat('x', { archived: true })]
    const { live, archived } = projectChats(threads, [first, second])
    expect(live.map(c => c.id)).toEqual(['a'])
    expect(archived.map(c => c.id)).toEqual(['x'])
    expect(currentRun([first, second], MANGO)!.id).toBe(second.id)
  })

  it('shows the run at work before a newer one that rests, and never a draft', () => {
    const [working, rests] = [running(MANGO, 1), { ...running(MANGO, 2), status: 'done' as const }]
    expect(currentRun([rests, working, draft(MANGO, 3)], MANGO)!.id).toBe(working.id)
    expect(currentRun([{ ...working, archived: true }, rests], MANGO)!.id).toBe(rests.id)
    expect(currentRun([draft(MANGO, 3)], MANGO)).toBeNull()
  })

  it('hangs forks and called chats under their original', () => {
    const threads = [chat('a'), chat('fork', { forkOf: 'a' }), chat('asked', { callOf: 'a', status: 'running' }), chat('b'), chat('helper', { parentId: 'b' })]
    const { live } = projectChats(threads, [])
    expect(live.map(c => c.id)).toEqual(['a', 'b'])
    const under = familyRows(live[0]!, 0, kidsOf(threads), {}, new Map())
    expect(under.map(r => `${r.depth} ${r.key}`)).toEqual(['0 a', '1 a:subs', '1 asked', '1 fork'])
  })

  it('finds the chats of a worktree opened as a project', () => {
    const tree = 'env://h1/dev/home/agent/work/mango.worktrees/fix'
    expect(projectChats([chat('a', { worktree: tree })], []).live.map(c => c.id)).toEqual(['a'])
  })
})

describe('knownRuns', () => {
  const at = (run: Orchestration, rev: number): TeamRun => ({ run, rev, driver: null })

  it('takes an environment at its word, and the saved copies of the others', () => {
    const [here, gone, far] = [draft(), draft(), draft('env://h2/dev/home/agent/x')]
    const saved = Object.fromEntries([here, gone, far].map(r => [r.id, at(r, 1)]))
    expect(knownRuns({ 'h1/dev': [at(here, 1)] }, saved).map(r => r.id)).toEqual([here.id, far.id])
    expect(knownRuns({}, saved)).toHaveLength(3)
  })

  it('shows the newer copy of a run', () => {
    const run = draft()
    expect(knownRuns({ 'h1/dev': [at(run, 1)] }, { [run.id]: at({ ...run, title: 'Newer' }, 2) })[0]!.title).toBe('Newer')
  })
})

describe('envTrouble', () => {
  const inst = (state: string) => ({ h1: [{ name: 'dev', state, kind: null }] }) as never

  it('is silent while the environment runs, or nobody has looked', () => {
    expect(envTrouble(MANGO, {}, {}, en)).toBeNull()
    expect(envTrouble(MANGO, { h1: { state: 'ok', message: null } }, inst('running'), en)).toBeNull()
  })

  it('says why it cannot be used', () => {
    expect(envTrouble(MANGO, { h1: { state: 'error', message: 'x' } }, {}, en)).toEqual({ text: 'Can\'t reach it', tone: 'error' })
    expect(envTrouble(MANGO, {}, inst('stopped'), en)?.text).toBe('Stopped')
    expect(envTrouble(MANGO, {}, { h1: [] }, en)?.text).toBe('Not on its server any more')
  })
})

describe('whereOf', () => {
  it('is the instance, or a shared environment\'s own name', () => {
    expect(whereOf(MANGO, null)).toBe('dev')
    expect(whereOf(MANGO, { name: 'review', joined: {} } as never)).toBe('review')
  })
})

describe('runs of slices', () => {
  const NOW = 1_800_000_000_000
  const sliced = (name: SliceRunName, over: Partial<SliceRun> = {}): SliceRun => ({ ...sliceRuns(NOW)[name], id: `s-${name}`, projectPath: MANGO, ...over })
  const text = (run: SliceRun, busy?: string) => runText(run, [], {}, en, NOW, busy)

  it('says each in one line', () => {
    expect(text(sliced('building'))).toEqual({ text: '1 of 5 landed', tone: 'running', needsYou: false })
    expect(text(sliced('plan'))).toMatchObject({ tone: 'waiting', needsYou: true })
    expect(text(sliced('aside'))).toEqual({ text: 'Needs you · 2', tone: 'waiting', needsYou: true })
    expect(text(sliced('paused'))).toMatchObject({ tone: 'subtle', needsYou: false })
    expect(text(sliced('done'))).toMatchObject({ tone: 'subtle', needsYou: false })
    expect(text(sliced('building'), 'pausing')).toMatchObject({ tone: 'running', needsYou: false })
  })

  it('shows one run for a project: the newer one, unless the earlier kind is at work', () => {
    const team = running(MANGO, NOW + 1)
    const run = sliced('building', { createdAt: NOW })
    expect(currentRun([run, team], MANGO)).toBe(team)
    expect(currentRun([run, { ...team, status: 'done', createdAt: 1 }], MANGO)).toBe(run)
    expect(currentRun([run, sliced('done', { createdAt: 1 })], MANGO)).toBe(run)
    expect(currentRun([{ ...run, archived: true }], MANGO)).toBeNull()
  })

  it('counts everything in it that needs the person', () => {
    const activity = (run: SliceRun) => homeProjects([], new Map(), [run], {})[0]!.activity
    expect(activity(sliced('aside')).waiting).toBe(2)
    expect(activity(sliced('plan')).waiting).toBe(1)
    expect(activity(sliced('building'))).toEqual({ waiting: 0, failed: 0, running: 1 })
    expect(activity(sliced('done'))).toEqual({ waiting: 0, failed: 0, running: 0 })
    expect(askingRuns([sliced('aside'), sliced('building'), sliced('plan', { archived: true })], [], {}, en).map(r => r.id)).toEqual(['s-aside'])
  })

  it('keeps its chats to itself, also once it is put away', () => {
    const run = sliced('building')
    const member = chat('b', { team: { run: run.id, persona: 'charge' } as Thread['team'] })
    expect(projectChats([member, chat('a')], [run]).live.map(c => c.id)).toEqual(['a'])
    expect(projectChats([member, chat('a')], [{ ...run, archived: true }]).live.map(c => c.id)).toEqual(['a'])
    expect(brief(projectRows(homeProjects([member], new Map(), [run], {})[0]!, new Map(), {}, { folds: {}, more: new Set(), subs: new Map() }))).toEqual(['project', '  run', '  empty'])
  })
})

it('settles only an idle team in its own project and can bring it back', () => {
  const run = running()
  run.settings.where = 'environment'
  const team = { run, driver: null, rev: 1 }
  const member = chat('lead', { team: { run: run.id, persona: 'p' } as Thread['team'] })
  expect(teamMark(team, [member], {})).toBeNull()
  run.status = 'done'
  const all = [member, chat('other'), { ...member, id: 'old', archived: true }, { ...member, id: 'else', projectPath: SHOP }]
  expect(teamMark(team, all, {})).toEqual({ chats: [member], status: 'done' })
  expect(teamMark(team, [{ ...member, status: 'done' }], {})?.status).toBe('working')
  expect(teamMark(team, [{ ...member, status: 'waiting' }], {})).toBeNull()
  expect(teamMark(team, all, { lead: { status: 'running', at: 1 } })).toBeNull()
  expect(teamMark({ ...team, driver: 'computer' }, all, {})).toBeNull()
})

it('only puts finished slices away after the coordinator lets go', () => {
  const team = { run: sliceRuns(Date.now()).done, held: false, rev: 1 }
  expect(canPutAway(team)).toBe(true)
  expect(canPutAway(team, 'starting')).toBe(false)
  expect(canPutAway({ ...team, held: true })).toBe(false)
  expect(canPutAway({ ...team, run: { ...team.run, status: 'running' } })).toBe(false)
})
