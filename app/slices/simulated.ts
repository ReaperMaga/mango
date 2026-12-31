/**
 * Simulated agents and a simulated disk, for the browser preview (`pnpm dev`) and the engine's tests. Nothing real runs.
 *
 * - The agents answer in text with the blocks the prompts ask for, so what reads real replies reads theirs too.
 * - The disk keeps commits by content, a set of files for each copy, and merges them file by file. So a target that moves, a
 *   conflict and a landing that is repeated behave as with Git.
 * - A command passes or fails for what stands in the files it runs on. What a builder writes says what is right and wrong with
 *   it, a line each: `makes <check>`, `broken <check>`, `fails <command>`, `wrong <what a reviewer finds>`.
 * - Every start of a copy, a turn or a command takes simulated time. With `pace: 0` nobody waits for it: a clock of its own
 *   jumps to whatever comes next, so things that go on side by side still end in a likely order.
 */

import type { Attachment } from '../types/chat.ts'
import type { Change, CommandProposal, CommandRun, FileChange, Folder, PlanQuestion, Slice, SliceRun } from '../types/slices.ts'
import {
  LAST, LIMITS, PLAN, reviewChat,
  type DiskOps, type Driver, type Gathered, type Landed, type Look, type OpName, type TurnJob, type TurnOutcome,
} from './contract.ts'
import { hasLanded, isBuilt, openFindings, sliceOf, waitingWords } from './record.ts'
import type { LastReply, PlannedCheck, PlannedSlice } from './replies.ts'

/** What a builder gets wrong in a turn, or does beside building. */
export type Flaw =
  /** One of its checks fails. */
  | 'checks'
  /** A command of the project's own fails. */
  | 'project'
  /** The reviewer finds something serious. */
  | 'review'
  /** It changes a file that others change too. */
  | 'shared'
  /** It asks the person something. */
  | 'question'
  /** It wants to prove a check with another command. */
  | 'command'
  /** It finishes without changing anything. */
  | 'empty'

/** A call of the driver, as `before`, `after` and `calls` see it. */
export interface SimulatedCall { what: OpName | 'turn' | 'steer' | 'picture' | 'checkpoint'; place?: string; detail?: string }

/** The plan the simulated planner makes, as its block says it. */
export interface SimulatedPlan {
  title: string
  said: string
  setup: string | null
  project: string[]
  checks: PlannedCheck[]
  slices: PlannedSlice[]
  questions: PlanQuestion[]
}

/** A job for a chat that shows simulated agents: what the agent says at the end, and how long its turn takes. */
export interface SimulatedJob extends TurnJob { reply: string; ms: number }

export interface Simulation {
  /** How fast it goes: 1 is the pace of the preview, 0 does not wait at all. */
  pace?: number
  /** The same numbers give the same run. */
  seed?: number
  save?(): void
  checkpoint?(): Promise<void>
  /**
   * The chats, when somebody shows them: the driver writes what the agents say there. `turn` gets a `SimulatedJob` and
   * resolves when it has shown its `reply`.
   */
  chat?: Pick<Driver, 'turn' | 'steer'>
  now?(): number

  /** The disk of an earlier driver of this run. Without it one is made that fits the record. */
  disk?: SimulatedDisk
  /** What a run that has not begun finds checked out. */
  branch?: string
  /** The plan, instead of one made from the goal. */
  plan?: SimulatedPlan
  /** The project's review rules, as they are when they are asked for. */
  rules?(): string
  /** What the look at the whole result says, by round. */
  last?(round: number): LastReply | undefined
  /** What goes wrong in a builder's turn, instead of what the preview shows. `turn` is its builder's `tries.turns`. */
  flaws?(slice: Slice, turn: number): Flaw[]
  /** How a turn ends, instead of as it would. `n` counts the turns of that chat from 1. */
  turn?(job: TurnJob, n: number): Partial<TurnOutcome> | null | undefined
  /** How a command ends, instead of by what stands in the files. */
  command?(command: string, files: Files): Partial<CommandRun> | null | undefined
  steer?(who: string, text: string): boolean
  /** Before a call does anything and after it has: one that rejects is the call's error, one that never resolves a crash. */
  before?(call: SimulatedCall): void | Promise<void>
  after?(call: SimulatedCall): void | Promise<void>
  /** Every call is added here. */
  calls?: SimulatedCall[]
}

/* ---------- the disk ---------- */

export type Files = Record<string, string>
interface Commit { files: Files; tree: string; parents: string[]; message: string }
interface Copy {
  folder: Folder
  files: Files
  head: string
  /** A merge with that commit goes on, with conflicts in the files. */
  merging?: { tip: string }
  /** What came in from the target since the copy was made ready. */
  brought: Set<string>
}

const START: Files = {
  'package.json': '{ "name": "sample", "scripts": { "dev": "vite", "test": "vitest", "typecheck": "tsc --noEmit" } }',
  'src/main.ts': 'start()',
  'src/app.ts': 'parts:',
}
const MARK = '<<<<<<<'

/** Forty hexadecimal digits from a text: the same text gives the same. */
function hashOf(text: string): string {
  let out = ''
  for (let part = 0; part < 5; part++) {
    let h = 0x811c9dc5 ^ (part * 0x9e3779b1)
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
    out += ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, '0')
  }
  return out
}

const treeOf = (files: Files): string => hashOf(JSON.stringify(Object.entries(files).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))
const pathsOf = (...all: Files[]): string[] => [...new Set(all.flatMap(f => Object.keys(f)))].sort()
const changed = (a: Files, b: Files): string[] => pathsOf(a, b).filter(p => a[p] !== b[p])
const lines = (text: string | undefined): string[] => text ? text.split('\n') : []

/** A project with its commits, its branches and the copies of a run. Everything it does happens at once. */
export class SimulatedDisk {
  commits = new Map<string, Commit>()
  branches = new Map<string, string>()
  copies = new Map<string, Copy>()
  current = 'main'
  /** Files of the person's in the project folder that are not committed. */
  yours: Files = {}
  private run: string

  /** The same content, on its own from here on: what a crash leaves behind. */
  copyOf(): SimulatedDisk {
    const next = new SimulatedDisk(this.run)
    next.commits = new Map(this.commits)
    next.branches = new Map(this.branches)
    next.copies = new Map([...this.copies].map(([place, c]) => [place, { ...c, files: { ...c.files }, brought: new Set(c.brought) }]))
    next.current = this.current
    next.yours = { ...this.yours }
    return next
  }

  constructor(run: string, files: Files = START) {
    this.run = run
    this.branches.set('main', this.commit(files, [], 'chore: start'))
  }

  commit(files: Files, parents: string[], message: string, id?: string): string {
    const tree = treeOf(files)
    const commit = id ?? hashOf(`${tree} ${parents.join(' ')} ${message}`)
    this.commits.set(commit, { files: { ...files }, tree, parents, message })
    return commit
  }

  tip(branch: string): string {
    const tip = this.branches.get(branch)
    if (!tip) throw new Error(`There is no branch ${branch}.`)
    return tip
  }

  filesAt(commit: string): Files { return { ...this.at(commit).files } }

  /** Somebody else commits to a branch. */
  push(branch: string, files: Files, message = 'chore: something else'): string {
    const tip = this.tip(branch)
    const commit = this.commit({ ...this.filesAt(tip), ...files }, [tip], message)
    this.branches.set(branch, commit)
    return commit
  }

  contains(branch: string, commit: string): boolean { return this.before(this.tip(branch)).has(commit) }

  /** A commit and everything it stands on. */
  private before(commit: string): Set<string> {
    const seen = new Set([commit])
    for (const at of seen) for (const parent of this.commits.get(at)?.parents ?? []) seen.add(parent)
    return seen
  }

  /** The newest commit of the target that a copy holds. */
  private baseOf(copy: Copy, tip: string): string {
    const held = this.before(copy.head)
    let at = tip
    while (!held.has(at) && this.commits.get(at)?.parents[0]) at = this.commits.get(at)!.parents[0]!
    return at
  }

  look(): Look { return { branch: this.current, commit: this.tip(this.current), dirty: Object.keys(this.yours).length } }

  begin(branch: string | null): { branch: string; start: string } {
    if (branch && branch !== this.current) {
      if (!this.branches.has(branch)) this.branches.set(branch, this.tip(this.current))
      this.current = branch
    }
    return { branch: this.current, start: this.tip(this.current) }
  }

  open(place: string, branch: string): Folder {
    const there = this.copies.get(place)
    if (there) return { ...there.folder }
    const from = this.tip(branch)
    const folder = { path: `/tmp/mango-slices/${this.run}/${place}`, branch: `mango/${this.run}/${place}`, from }
    this.copies.set(place, { folder, files: this.filesAt(from), head: from, brought: new Set() })
    return { ...folder }
  }

  copy(place: string): Copy {
    const copy = this.copies.get(place)
    if (!copy) throw new Error('This copy of the project is gone.')
    return copy
  }

  gather(place: string, branch: string, message: string): Gathered {
    const copy = this.copy(place)
    if (copy.merging) {
      const files = changed(copy.files, {}).filter(p => copy.files[p]!.includes(MARK))
      if (files.length) return { how: 'conflict', files }
      copy.head = this.commit(copy.files, [copy.head, copy.merging.tip], `Merge ${branch}`)
      delete copy.merging
    } else if (treeOf(copy.files) !== this.at(copy.head).tree) {
      copy.head = this.commit(copy.files, [copy.head], message)
    }
    const tip = this.tip(branch)
    const base = this.baseOf(copy, tip)
    if (tip !== base) {
      const before = copy.files
      const { files, conflicts } = merge(this.filesAt(base), before, this.filesAt(tip))
      copy.files = files
      for (const path of changed(before, files)) copy.brought.add(path)
      if (conflicts.length) {
        copy.merging = { tip }
        return { how: 'conflict', files: conflicts }
      }
      copy.head = this.commit(files, [copy.head, tip], `Merge ${branch}`)
    }
    return this.against(copy, tip, [...copy.brought])
  }

  revert(place: string, branch: string, commit: string): Gathered {
    const copy = this.copy(place)
    const tip = this.tip(branch)
    const taken = this.at(commit)
    const { files, conflicts } = merge(taken.files, this.filesAt(tip), this.filesAt(taken.parents[0] ?? tip))
    Object.assign(copy, { head: tip, files: this.filesAt(tip), merging: undefined })
    if (conflicts.length) return { how: 'conflict', files: conflicts }
    if (changed(files, copy.files).length) copy.head = this.commit(files, [tip], 'Revert')
    copy.files = files
    return this.against(copy, tip, [])
  }

  restore(place: string, commit: string): void {
    const copy = this.copy(place)
    copy.files = this.filesAt(commit)
    copy.head = commit
    delete copy.merging
  }

  seal(place: string, branch: string, message: string): { commit: string; onto: string } | null {
    const copy = this.copy(place)
    const onto = this.tip(branch)
    if (this.baseOf(copy, onto) !== onto) return null
    return { commit: this.commit(this.filesAt(copy.head), [onto], message), onto }
  }

  land(branch: string, commit: string, onto: string): Landed {
    if (this.contains(branch, commit)) return { how: 'landed' }
    if (this.tip(branch) !== onto) return { how: 'moved' }
    const next = this.at(commit).files
    const files = branch === this.current ? changed(this.filesAt(onto), next).filter(p => p in this.yours) : []
    if (files.length) return { how: 'yours', files }
    this.branches.set(branch, commit)
    return { how: 'landed' }
  }

  close(place: string): void { this.copies.delete(place) }

  tidy(keep: string[]): { closed: string[] } {
    const closed = [...this.copies.keys()].filter(p => !keep.includes(p))
    for (const p of closed) this.copies.delete(p)
    return { closed }
  }

  private at(commit: string): Commit {
    const found = this.commits.get(commit)
    if (!found) throw new Error(`There is no commit ${commit.slice(0, 8)}.`)
    return found
  }

  private against(copy: Copy, tip: string, brought: string[]): Gathered {
    const before = this.filesAt(tip)
    const { tree } = this.at(copy.head)
    const files = changed(before, copy.files).map((path): FileChange => {
      const [old, now] = [lines(before[path]), lines(copy.files[path])]
      return {
        path, added: now.filter(l => !old.includes(l)).length, removed: old.filter(l => !now.includes(l)).length,
        kind: before[path] === undefined ? 'added' : copy.files[path] === undefined ? 'deleted' : 'changed',
      }
    })
    if (!files.length) return { how: 'empty', commit: copy.head, tree, brought }
    const change: Change = { commit: copy.head, tree, onto: tip, shown: this.commit(copy.files, [tip], 'The whole change'), files }
    return { how: 'change', change, brought }
  }
}

/** File by file: one that both sides changed in different ways is a conflict. */
function merge(base: Files, ours: Files, theirs: Files): { files: Files; conflicts: string[] } {
  const files: Files = {}
  const conflicts: string[] = []
  for (const path of pathsOf(base, ours, theirs)) {
    const [b, o, t] = [base[path], ours[path], theirs[path]]
    if (o !== t && b !== o && b !== t) {
      conflicts.push(path)
      files[path] = `${MARK} ours\n${o ?? ''}\n=======\n${t ?? ''}\n>>>>>>> theirs`
      continue
    }
    const content = o === b ? t : o
    if (content !== undefined) files[path] = content
  }
  return { files, conflicts }
}

/** The disk as the record says it is, for a preview that was opened again: what landed is there, and the copies are. */
function diskOf(run: SliceRun, branch?: string): SimulatedDisk {
  const disk = new SimulatedDisk(run.id)
  const { target } = run
  if (!target) {
    if (branch) disk.begin(branch)
    return disk
  }
  const first = disk.filesAt(disk.tip('main'))
  disk.branches.set('main', disk.commit(first, [], 'chore: start', target.start))
  disk.begin(target.branch)
  for (const s of run.slices.filter(x => hasLanded(x) && x.landed)) {
    const tip = disk.tip(target.branch)
    disk.branches.set(target.branch, disk.commit({ ...disk.filesAt(tip), ...workOf(run, s, []) }, [tip], s.message ?? s.title, s.landed!.commit))
  }
  for (const [place, folder] of Object.entries(run.folders)) {
    disk.open(place, target.branch)
    const copy = disk.copy(place)
    const s = sliceOf(run, place)
    copy.folder = { ...folder }
    if (!s?.change) continue
    copy.files = { ...copy.files, ...workOf(run, s, []) }
    copy.head = disk.commit(copy.files, [copy.head], s.title, s.change.commit)
  }
  return disk
}

/* ---------- what builders write, and what commands make of it ---------- */

const source = (slice: string) => `src/${slice}.ts`
const testOf = (command: string | null) => command?.match(/[\w./-]+\.(?:test|spec)\.\w+/)?.[0]

function workOf(run: SliceRun, s: Slice, flaws: Flaw[]): Files {
  const checks = run.checks.filter(c => s.checks.includes(c.id))
  const files: Files = {}
  for (const c of checks) {
    const path = testOf(c.command)
    if (path) files[path] = `proves ${c.text}`
  }
  const text = [`// ${s.title}`, ...checks.map((c, i) => `${flaws.includes('checks') && i === 0 ? 'broken' : 'makes'} ${c.id}`)]
  if (flaws.includes('project') && run.project.length) text.push(`fails ${run.project.at(-1)!.command}`)
  if (flaws.includes('review')) text.push(`wrong ${s.title}`)
  files[source(s.id)] = text.join('\n')
  return files
}

/** How a command ends on these files: 0, or why not. */
export function commandOn(run: SliceRun, files: Files, command: string): { code: number; output: string } {
  const all = Object.entries(files).filter(([p]) => p.startsWith('src/')).flatMap(([, text]) => lines(text))
  if (command === run.setup) return { code: 0, output: 'Lockfile is up to date, resolution step is skipped\nAlready up to date\nDone in 0.9s' }
  if (all.includes(`fails ${command}`)) return { code: 1, output: projectFails(files, command) }
  for (const c of run.checks) {
    if (c.command !== command || c.already) continue
    const file = testOf(command) ?? 'tests/all.test.ts'
    if (all.includes(`broken ${c.id}`)) return { code: 1, output: testFails(file, c.text) }
    if (!all.includes(`makes ${c.id}`)) return { code: 1, output: ` RUN  v4.0.14\n\nNo test files found, exiting with code 1\n\nfilter: ${file}` }
  }
  return { code: 0, output: / test\b/.test(command) ? ' Test Files  6 passed (6)\n      Tests  41 passed (41)\n   Duration  1.94s' : `${command}: no problems found` }
}

const testFails = (file: string, text: string) => [
  ' RUN  v4.0.14', '', ` ❯ ${file} (3 tests | 1 failed) 48ms`, '   ✓ starts with nothing 4ms', `   × ${text} 21ms`, '     → expected 2 to be 1 // Object.is equality', '   ✓ keeps what was there 6ms', '',
  ` FAIL  ${file} > ${text}`, 'AssertionError: expected 2 to be 1 // Object.is equality', '', '- Expected', '+ Received', '', '- 1', '+ 2', '',
  ` ❯ ${file}:31:24`, '     29|   await act()', '     30|   await act()', '     31|   expect(entries()).toBe(1)', '       |                        ^', '',
  ' Test Files  1 failed (1)', '      Tests  1 failed | 2 passed (3)', '   Duration  412ms',
].join('\n')

function projectFails(files: Files, command: string): string {
  const path = Object.keys(files).find(p => lines(files[p]).includes(`fails ${command}`)) ?? 'src/main.ts'
  return `${path}(14,9): error TS2322: Type 'string | undefined' is not assignable to type 'string'.\n  Type 'undefined' is not assignable to type 'string'.\n\nFound 1 error in ${path}:14`
}

/* ---------- what the agents say ---------- */

const SIMULATED = 'This is a simulated agent of Mango’s preview: nothing real ran.'
const say = (words: string, tag: string, value: unknown) => `${SIMULATED} ${words}\n\n\`\`\`${tag}\n${JSON.stringify(value, null, 2)}\n\`\`\``

const SMALL = new Set(('a an the and or but with without for from into onto of to in on at by as is are be was that this these those it its their them they our we you your i my me '
  + 'let lets make makes build add create write please can could should would want wants need needs able so when where who which all every each some any new also more than then there have has do does get').split(' '))

/** What the goal is about, in at most two of its own words. */
function subjectOf(goal: string): string {
  const first = goal.split(/[.!?\n]/)[0] ?? ''
  const words = (first.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).filter(w => !SMALL.has(w.toLowerCase()))
  return words.slice(-2).join(' ').toLowerCase().slice(0, 40) || 'first version'
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** A plan of five slices about the goal: two can start at once, and one thing only the person can judge. */
function planFor(run: SliceRun, random: () => number): SimulatedPlan {
  const it = subjectOf(run.goal)
  const test = (id: string) => `pnpm test tests/${id}.test.ts`
  return {
    title: capital(it),
    said: `In this simulated plan the ${it} is kept first, and the rest is built on it.`,
    setup: 'pnpm install',
    project: ['pnpm typecheck', 'pnpm test'],
    checks: [
      { id: 'still-builds', text: 'The project still builds', command: 'pnpm build', already: true },
      { id: 'is-kept', text: `The ${it} is still there after a restart`, command: test('is-kept') },
      { id: 'whole-way', text: `The ${it} works from start to end`, command: test('whole-way') },
      { id: 'only-once', text: 'Doing it twice by mistake counts once', command: test('only-once') },
      { id: 'says-why', text: 'Wrong input is refused, and it says why', command: test('says-why') },
      { id: 'reads-well', text: `The ${it} is easy to read in a small window`, command: null },
      { id: 'comes-back', text: 'A lost connection loses nothing', command: test('comes-back') },
    ],
    slices: [
      { id: 'store', title: `Store the ${it}`, brings: 'Nothing is lost when you close it.', brief: `Add what is needed to keep the ${it}, with a test that reads it back.`, checks: ['is-kept'], after: [] },
      { id: 'main-way', title: `Use the ${it}`, brings: `You can use the ${it} from start to end.`, brief: `Build the main way through the ${it}, from start to end. A second click must not do it twice.`, checks: ['whole-way', 'only-once'], after: ['store'] },
      { id: 'input', title: 'Check what is entered', brings: 'You see at once what is wrong and why.', brief: 'Refuse wrong input before anything is saved, and say what is wrong next to the field.', checks: ['says-why'], after: ['store'] },
      { id: 'overview', title: `Show the ${it}`, brings: 'You see everything on one page.', brief: `One page that shows the ${it}, also in a small window and when there is nothing yet.`, checks: ['reads-well'], after: [] },
      { id: 'offline', title: 'Go on after a lost connection', brings: 'A bad connection costs you nothing.', brief: 'Keep what was not sent and send it once the connection is back.', checks: ['comes-back'], after: ['main-way'] },
    ],
    questions: random() < 0.5 ? [{ id: 'where', text: `Where should the ${it} be reached from?`, options: ['The start page', 'The settings'], assumed: 'The start page' }] : [],
  }
}

/** The plan there is, as a block says it. */
function planOf(run: SliceRun): SimulatedPlan {
  return {
    title: run.title, said: run.plan?.said ?? '', setup: run.setup, project: run.project.map(p => p.command), questions: [],
    checks: run.checks.map(({ id, text, command, already }) => ({ id, text, command, ...(already ? { already } : {}) })),
    slices: run.slices.map(({ id, title, brings, brief, checks, after }) => ({ id, title, ...(brings ? { brings } : {}), brief, checks, after })),
  }
}

/** A check in the words of a block: one without a command says that somebody has to look. */
const planned = (c: PlannedCheck) => c.command ? c : { id: c.id, text: c.text, look: true }

/** A slice for what the person said, when it asks for something. */
function askedFor(run: SliceRun): { checks: PlannedCheck[]; slices: PlannedSlice[] } {
  const words = waitingWords(run).map(n => n.text.trim()).filter(t => t && !t.endsWith('?')).join(' ')
  if (!words || run.slices.length >= LIMITS.slices || run.checks.length >= LIMITS.checks) return { checks: [], slices: [] }
  let n = 1
  while (run.slices.some(s => s.id === `asked-${n}`) || run.checks.some(c => c.id === `asked-${n}`)) n++
  const id = `asked-${n}`
  const title = capital(words.replace(/\s+/g, ' ').slice(0, 60).trim())
  return {
    checks: [{ id, text: `Done as you asked: ${title}`, command: `pnpm test tests/${id}.test.ts` }],
    slices: [{ id, title, brings: 'You get what you asked for.', brief: `The person asked for this: ${words.slice(0, 2000)}`, checks: [id], after: [] }],
  }
}

/** What the preview shows: the second slice fails its tests once, the third has a serious finding, now and then one asks. */
function previewFlaws(run: SliceRun, seed: number): NonNullable<Simulation['flaws']> {
  return s => {
    const at = run.slices.findIndex(x => x.id === s.id)
    if (s.did !== undefined || s.from) return []
    if (at === 1) return ['checks']
    if (at === 2) return ['review']
    return at === 4 && seed % 3 === 0 ? ['question'] : []
  }
}

/** The page a builder took a picture of. */
const SHOT = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#8a8a8a"/>'
  + '<rect x="20" y="20" width="120" height="14" rx="3" fill="#e6e6e6"/><rect x="20" y="52" width="280" height="34" rx="4" fill="#b4b4b4"/><rect x="20" y="96" width="280" height="34" rx="4" fill="#b4b4b4"/>'
  + '<rect x="20" y="140" width="280" height="34" rx="4" fill="#b4b4b4"/></svg>')

/* ---------- time ---------- */

/** Numbers from 0 to 1, the same for the same seed. */
function numbers(seed: number): () => number {
  let a = (seed * 0x9e3779b1) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Clock { now(): number; sleep(ms: number, signal?: AbortSignal): Promise<void> }

/** Sleeps for real. An ended signal ends the sleep. */
const realClock = (now: () => number): Clock => ({
  now,
  sleep: (ms, signal) => new Promise(resolve => {
    if (signal?.aborted) return resolve()
    const end = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', end)
      resolve()
    }
    const timer = setTimeout(end, Math.min(ms, 2 ** 31 - 1))
    signal?.addEventListener('abort', end)
  }),
})

/** Once nothing else is left to do, the time jumps to when the next sleeper wakes. */
function jumpingClock(start: () => number): Clock {
  let ahead = 0
  let asked = false
  let sleepers: { at: number; wake(): void }[] = []
  const now = () => start() + ahead
  // `setImmediate` only exists in Node, where the tests need it to be quick.
  const later = (globalThis as { setImmediate?: (f: () => void) => unknown }).setImmediate ?? ((f: () => void) => setTimeout(f, 0))
  const jump = () => {
    asked = false
    const next = sleepers.reduce<typeof sleepers[number] | null>((a, b) => !a || b.at < a.at ? b : a, null)
    if (!next) return
    ahead += Math.max(0, next.at - now())
    next.wake()
    ask()
  }
  const ask = () => {
    if (asked || !sleepers.length) return
    asked = true
    later(jump)
  }
  return {
    now,
    sleep: (ms, signal) => new Promise(resolve => {
      if (signal?.aborted) return resolve()
      const sleeper = {
        at: now() + ms,
        wake() {
          sleepers = sleepers.filter(s => s !== sleeper)
          signal?.removeEventListener('abort', sleeper.wake)
          resolve()
        },
      }
      sleepers.push(sleeper)
      signal?.addEventListener('abort', sleeper.wake)
      ask()
    }),
  }
}

/* ---------- the driver ---------- */

export function simulatedDriver(run: SliceRun, options: Simulation = {}): Driver {
  const pace = options.pace ?? 1
  const seed = options.seed ?? Number.parseInt(hashOf(run.id).slice(0, 6), 16)
  const random = numbers(seed)
  const start = options.now ?? Date.now
  const clock = pace > 0 ? realClock(start) : jumpingClock(start)
  const disk = options.disk ?? diskOf(run, options.branch)
  const flaws = options.flaws ?? previewFlaws(run, seed)
  const turns = new Map<string, number>()
  const going = new Set<string>()

  const between = (from: number, to: number) => Math.round(from + random() * (to - from))
  const pass = (ms: number, signal?: AbortSignal) => clock.sleep(pace > 0 ? ms * pace : ms, signal)

  async function call<T>(what: SimulatedCall, work: () => T | Promise<T>): Promise<T> {
    options.calls?.push(what)
    await options.before?.(what)
    const result = await work()
    await options.after?.(what)
    return result
  }

  /* ---------- turns ---------- */

  function build(s: Slice, copy: Copy, wrong: Flaw[]): string {
    if (copy.merging) {
      // It keeps the lines of both sides.
      for (const [path, text] of Object.entries(copy.files)) {
        if (text.includes(MARK)) copy.files[path] = [...new Set(lines(text).filter(l => l && !/^(<{7}|={7}|>{7})/.test(l)))].join('\n')
      }
    }
    if (!wrong.includes('empty')) Object.assign(copy.files, workOf(run, s, wrong))
    if (wrong.includes('shared') && !copy.files['src/app.ts']?.includes(`part ${s.id}`)) copy.files['src/app.ts'] = `${copy.files['src/app.ts'] ?? 'parts:'}\npart ${s.id}`
    const first = run.checks.find(c => s.checks.includes(c.id) && c.command)
    const commands: CommandProposal[] = wrong.includes('command') && first ? [{ check: first.id, command: `${first.command} --run` }] : []
    const looks = run.checks.some(c => s.checks.includes(c.id) && !c.command)
    return say(`I worked on “${s.title}”.`, 'mango-slice', {
      did: `${s.title}: the code and the tests for it are in place.`,
      commit: `feat: ${s.title.charAt(0).toLowerCase()}${s.title.slice(1)}`,
      ...(commands.length ? { commands } : {}),
      ...(looks ? { pictures: ['shots/page.png'] } : {}),
      ...(wrong.includes('question') ? { ask: 'Should what was not sent yet also be kept when the app is closed?' } : {}),
      findings: openFindings(s).map(f => ({ id: f.id, test: `tests/${s.id}-again.test.ts` })),
    })
  }

  function review(s: Slice, copy: Copy): string {
    const wrong = lines(copy.files[source(s.id)]).filter(l => l.startsWith('wrong '))
    const known = openFindings(s)
    const findings = wrong.length && !known.some(f => f.severity === 'serious') ? [{
      title: 'Two at the same time are both let through',
      detail: 'The check and the write are two steps. Whoever comes in between is not seen, so the same thing is saved twice.',
      severity: 'serious', file: source(s.id), line: 14,
      proof: 'Send the same request twice at once. Expected: one entry. What happens: two entries.',
    }] : []
    return say(wrong.length ? 'One thing has to be fixed.' : 'The change does what it should.', 'mango-review', {
      summary: wrong.length ? 'It works for one person at a time, but not for two.' : 'It does what the plan asks for, and the tests would notice if it broke.',
      findings, earlier: known.map(f => ({ id: f.id, state: wrong.length && f.severity === 'serious' ? 'open' : 'fixed' })),
    })
  }

  function plan(): string {
    const asked = askedFor(run)
    if (isBuilt(run)) {
      return say('I took your words into the plan.', 'mango-change', {
        say: asked.slices.length ? 'I added a slice for that.' : 'The plan already covers that.',
        checks: { add: asked.checks.map(planned), change: [], drop: [] }, slices: { add: asked.slices, change: [], drop: [] }, tell: [],
      })
    }
    const made = run.plan ? planOf(run) : options.plan ?? planFor(run, random)
    const { said, checks, slices, ...of } = made
    return say('I read the project and made a plan.', 'mango-plan', { ...of, summary: said, checks: [...checks, ...asked.checks].map(planned), slices: [...slices, ...asked.slices] })
  }

  function last(): string {
    const { said, checks, slices, rules = [] } = options.last?.((run.last?.rounds ?? 0) + 1) ?? {
      said: `The ${subjectOf(run.goal)} works from start to end, and the parts fit together.`, checks: [], slices: [],
      // Only what a review has found is worth a rule.
      ...(run.slices.some(s => s.reviews.some(r => r.findings.length)) ? { rules: [{ text: 'Doing the same thing twice at once counts once', why: 'A review found this, and it was fixed late.' }] } : {}),
    }
    return say('I looked at the whole result.', 'mango-last', { summary: said, checks: checks.map(planned), slices, rules })
  }

  function reply(job: TurnJob, wrong: Flaw[]): string {
    if (job.who === PLAN) return plan()
    if (job.who === LAST) return last()
    const s = run.slices.find(x => x.id === job.who || reviewChat(x.id) === job.who)
    if (!s) return `${SIMULATED} There is nothing to do.`
    const copy = disk.copy(s.id)
    return job.who === s.id ? build(s, copy, wrong) : review(s, copy)
  }

  /** An agent leaves something half done in its copy, whatever comes of the turn. */
  function begun(job: TurnJob): void {
    const place = job.who.split(':')[0]!
    const copy = disk.copies.get(place)
    if (!copy) return
    if (job.who === place && sliceOf(run, place)) copy.files[source(place)] ??= '// begun'
    else copy.files['notes-of-the-agent.txt'] = job.who
  }

  async function turn(job: TurnJob, signal: AbortSignal): Promise<TurnOutcome> {
    const n = (turns.get(job.who) ?? 0) + 1
    turns.set(job.who, n)
    const ms = between(6000, 25_000)
    const given = options.turn?.(job, n)
    if (given?.notStarted) return { status: 'error', text: '', ...given }
    going.add(job.who)
    try {
      await pass(ms / 3, signal)
      if (signal.aborted) return { status: 'stopped', text: '' }
      begun(job)
      const s = sliceOf(run, job.who)
      const wrong = s ? flaws(s, s.tries.turns) : []
      let shown: Promise<TurnOutcome | void>
      let text: string | undefined
      if (options.chat) {
        // The words are made before they are shown, and so is what they are about.
        text = given?.text ?? (given?.status && given.status !== 'done' ? '' : reply(job, wrong))
        const shownJob: SimulatedJob = { ...job, reply: text, ms: (ms * 2 / 3) * pace }
        shown = options.chat.turn(shownJob, signal)
      } else shown = pass(ms * 2 / 3, signal)
      const outcome = await shown
      if (signal.aborted) return { status: 'stopped', text: '' }
      if (outcome && outcome.status !== 'done') return outcome
      if (given?.status && given.status !== 'done') return { status: given.status, text: '', ...given }
      return { status: 'done', text: text ?? given?.text ?? reply(job, wrong) }
    } finally {
      going.delete(job.who)
    }
  }

  /* ---------- the disk ---------- */

  async function runCommand(args: DiskOps['run']['args'], signal?: AbortSignal): Promise<CommandRun> {
    const copy = disk.copy(args.place)
    if (args.commit) disk.restore(args.place, args.commit)
    const files = { ...copy.files }
    const ms = between(2000, 6000)
    const from = clock.now()
    await pass(ms, signal)
    if (signal?.aborted) throw new Error('The command was stopped.')
    if (args.setup) copy.brought.clear()
    const { code, output } = commandOn(run, files, args.command)
    const result: CommandRun = { command: args.command, code, ms: Math.round(clock.now() - from), at: clock.now(), tree: treeOf(files), output, ...options.command?.(args.command, files) }
    return result
  }

  /** The disk's own calls: short, and done at one moment. */
  const calls: { [K in Exclude<OpName, 'run'>]: (args: DiskOps[K]['args']) => DiskOps[K]['result'] } = {
    look: () => disk.look(),
    rules: () => ({ text: options.rules?.() ?? '' }),
    begin: a => disk.begin(a.branch),
    open: a => disk.open(a.place, a.branch),
    gather: a => disk.gather(a.place, a.branch, a.message),
    revert: a => disk.revert(a.place, a.branch, a.commit),
    restore: a => { disk.restore(a.place, a.commit); return {} },
    seal: a => disk.seal(a.place, a.branch, a.message),
    land: a => disk.land(a.branch, a.commit, a.onto),
    picture: () => { throw new Error('There is no picture in the simulation.') },
    close: a => { disk.close(a.place); return {} },
    tidy: a => disk.tidy(a.keep),
  }

  return {
    turn: (job, signal) => call({ what: 'turn', place: job.who, detail: job.prompt }, () => turn(job, signal)),
    steer: (who, text) => call({ what: 'steer', place: who, detail: text }, () => {
      if (!going.has(who)) return false
      return options.steer?.(who, text) ?? options.chat?.steer(who, text) ?? true
    }),
    op(name, args, signal) {
      const place = 'place' in args ? args.place : undefined
      const detail = name === 'run' ? (args as DiskOps['run']['args']).command : name === 'land' ? (args as DiskOps['land']['args']).commit : undefined
      return call({ what: name, place, detail }, async () => {
        if (name === 'run') return await runCommand(args as DiskOps['run']['args'], signal) as never
        // Reading a file takes no time worth showing.
        if (name !== 'rules') await pass(name === 'open' ? between(400, 1200) : between(50, 250))
        return (calls[name as Exclude<OpName, 'run'>] as (a: unknown) => never)(args)
      })
    },
    picture: (place, path) => call({ what: 'picture', place, detail: path }, async (): Promise<Attachment | null> => {
      const name = path.split('/').pop() || 'page.png'
      return { id: `shot-${place}`, name, path: `/tmp/mango-slices/${run.id}/${place}/${name}`, mime: 'image/png', size: 24_000, kind: 'image', thumb: SHOT }
    }),
    save: () => options.save?.(),
    checkpoint: () => call({ what: 'checkpoint' }, async () => { await options.checkpoint?.() }),
    now: clock.now,
    sleep: (ms, signal) => clock.sleep(ms, signal),
  }
}

/** What the preview's project folders are like. */
export function simulatedLook(projectPath: string): Look {
  const name = projectPath.split(/[\\/]/).findLast(Boolean) ?? ''
  // `notes` and `fruit-stand` are no Git repositories in the preview (`composables/useBackend.ts`).
  if (['notes', 'fruit-stand'].includes(name)) return { problem: 'no-git', branch: null, commit: null, dirty: 0 }
  return { branch: 'main', commit: hashOf(projectPath), dirty: hashOf(name).charCodeAt(0) % 3 }
}
