/**
 * What stands behind a slice, a check and the run itself, as plain data for the details beside the page and on the phone.
 * Like `view.ts`: codes and values, never sentences, and never a change of the record. Titles, outputs, findings and file
 * names in it are untrusted text.
 *
 *   sliceDetail(run, id)   one slice
 *   checkDetail(run, id)   one thing that must be true
 *   runDetail(run)         the run: who works on it, its commands, what was said, found and proven
 */

import type { Attachment } from '../types/chat.ts'
import type { Check, Choice, CommandRun, FileChange, Finding, Note, Slice, SliceRun } from '../types/slices.ts'
import { reviewChat } from './contract.ts'
import { checksDue, provenBy } from './next.ts'
import { checkOf, checksOf, findingsLeft, hasLanded, inWork, isSettled, passed, plannerOf, sliceOf } from './record.ts'
import { checkRows, checkTrouble, eventRows, factsOf, findingNow, lookButtons, rowOf, sliceButtons, type Button, type CheckRow, type Dot, type EventRow, type SliceRow, type Trouble } from './view.ts'

/* ---------- commands ---------- */

/** How a run of a command ended. `time`: over its limit. `start`: it could not be started. */
export type Ended = 'passed' | 'failed' | 'time' | 'start'
export const endedOf = (r: CommandRun): Ended => (passed(r) ? 'passed' : r.stopped ?? 'failed')

// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g
/** A file name as text: signs nobody sees, which could make it read as another one, become a mark. */
export const shownPath = (path: string): string => path.replace(/[\t\n]/g, '\ufffd').replace(HIDDEN, '\ufffd')

/** What a command printed, as plain lines. `end`: its last lines, when that is not all of it. */
export function outputOf(r: CommandRun, lines: number): { all: string; end: string | null } {
  // eslint-disable-next-line no-control-regex
  const all = r.output.replace(/\u001b(\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(\u0007|\u001b\\)?)/g, '').replace(/\r\n?/g, '\n').replace(HIDDEN, '').replace(/^\n+|\s+$/g, '')
  const rows = all.split('\n')
  return { all, end: rows.length > lines ? rows.slice(-lines).join('\n') : null }
}

export interface CommandRow {
  command: string
  /**
   * `setup`: it gets a copy ready. `project`: the project's own, every slice passes it. `kept`: it proves something that was
   * true before this slice and has to stay so (`text`).
   */
  kind: 'setup' | 'project' | 'kept'
  text?: string
  /** Missing: it has not run yet. */
  run?: CommandRun
  /** `run` was on an earlier version of the change than the one there is now. */
  old?: true
  /** The slice whose content `run` was on. */
  on?: { id: string; title: string }
  /** It fails without the run's doing, so it blocks nothing. */
  broken?: true
}

/* ---------- a slice ---------- */

/**
 * How a check stands for one slice: `passed` and `failed` by its command, `looked` and `wrong` by the person, `look`: somebody
 * has to look, `later`: it is due with another slice (`with`), `open`: its command has not run on this slice yet,
 * `accepted`: not proven, on the person's word, `left`: left out.
 */
export type CheckState = 'passed' | 'failed' | 'looked' | 'wrong' | 'look' | 'later' | 'open' | 'accepted' | 'left'

export interface SliceCheck {
  id: string
  text: string
  state: CheckState
  dot: Dot
  command: string | null
  /** The command the person agreed to, when another one took its place. */
  planned?: string
  /** The run that proves it, or fails it. */
  run?: CommandRun
  old?: true
  /** For `later`: the titles of the slices it is still waiting for. */
  with: string[]
  /** For `wrong`: what the person said. */
  said?: string
}

export interface FindingRow {
  finding: Finding
  /** Nobody has settled it: `open`, or `disputed` by its builder. */
  open: boolean
  /** The review that found it, from 1. */
  round: number
  /** Who said that it is no problem after all. Missing for `dismissed`: a run of an older build, which did not write it down. */
  noneBy?: 'person' | 'reviewer'
  /** The person can say that it is no problem. */
  canDismiss: boolean
}

export interface ChangeDetail {
  files: FileChange[]
  added: number
  removed: number
  /** The commit that holds the whole change, to show a file's diff from. */
  commit: string
  /** It is on the target (or was, before it was taken out again). */
  landed: boolean
  /** Files that were left out of it. */
  left: string[]
}

export interface SliceChat { who: string; role: 'builder' | 'reviewer'; id: string }

export interface SliceDetail {
  id: string
  title: string
  /** What it is doing, as in the list. */
  row: SliceRow
  buttons: Button[]
  /** Something about it needs the person: the page says what. */
  needs: boolean
  /** What its builder says it did. */
  did: string
  pictures: Attachment[]
  checks: SliceCheck[]
  /** The other commands that ran on it, failed ones first. */
  commands: CommandRow[]
  /** What its reviewers found: what is open first, the serious before the minor. */
  findings: FindingRow[]
  /** Those of them that are still there, also with the person's yes, and those that are over: fixed, or no problem after all. */
  problems: FindingRow[]
  over: FindingRow[]
  /** How much there is behind each of its small rows. `fixed` and `none` are `over`. */
  counts: { fixed: number; none: number; files: number; chats: number }
  /** What the last review said, when there was one. */
  reviewed?: { at: number; said: string; rounds: number }
  change: ChangeDetail | null
  /** What the person and the planner said to its builder, newest first. */
  words: Note[]
  /** What its builder was told to build. */
  brief: string
  chats: SliceChat[]
}

const stale = (s: Slice, r: CommandRun | undefined): boolean => !!r && !!s.change && r.tree !== s.change.tree

/** A dot for a result: an older one says nothing about what is there now. */
const DOTS: Record<CheckState, Dot> = { passed: 'done', looked: 'done', failed: 'error', wrong: 'error', accepted: 'idle', look: 'idle', later: 'idle', open: 'idle', left: 'idle' }

function checkState(run: SliceRun, s: Slice, c: Check, ran: CommandRun | undefined): CheckState {
  if (c.state === 'left-out') return 'left'
  if (c.state === 'accepted') return 'accepted'
  // After a command that proved nothing its builder is asked for a better one.
  if (!c.command) return c.state === 'passed' ? 'looked' : c.state === 'failed' ? 'wrong' : c.hollow && !hasLanded(s) ? 'open' : 'look'
  if (ran) return passed(ran) ? 'passed' : 'failed'
  if (c.state === 'passed') return 'looked'
  // The person can say no to something a command proved: only what is built for it changes that.
  if (c.state === 'failed') return c.said ? 'wrong' : 'failed'
  return othersFor(run, s, c).length && !checksDue(run, s).includes(c) ? 'later' : 'open'
}

const othersFor = (run: SliceRun, s: Slice, c: Check): Slice[] => run.slices.filter(x => x.id !== s.id && x.checks.includes(c.id) && !isSettled(x))

function sliceCheck(run: SliceRun, s: Slice, c: Check): SliceCheck {
  const own = c.command ? s.runs.findLast(r => r.command === c.command) : undefined
  // Once it has landed, what counts is the newest proof on the branch; before, what ran on this slice.
  const settled = c.state !== 'open' && c.run?.command === c.command ? c.run : undefined
  const ran = hasLanded(s) ? settled ?? own : own ?? settled
  const state = checkState(run, s, c, ran)
  const old = ran === own && !hasLanded(s) && stale(s, own)
  return {
    id: c.id, text: c.text, state, dot: old ? 'idle' : DOTS[state], command: c.command, with: state === 'later' ? othersFor(run, s, c).map(x => x.title) : [],
    ...(c.planned ? { planned: c.planned } : {}), ...(ran ? { run: ran } : {}), ...(old ? { old: true as const } : {}), ...(state === 'wrong' && c.said ? { said: c.said } : {}),
  }
}

/** Everything that ran on the slice, or has to before it lands, but its own checks. */
function sliceCommands(run: SliceRun, s: Slice): CommandRow[] {
  const own = new Set(checksOf(run, s).map(c => c.command))
  const names = new Set([...s.runs.map(r => r.command), ...(inWork(s) || s.state === 'aside' ? provenBy(run, s) : [])])
  const rows = [...names].filter(command => !own.has(command)).map((command): CommandRow => {
    const project = run.project.find(p => p.command === command)
    const kept = project ? undefined : run.checks.find(c => c.command === command)
    const ran = s.runs.findLast(r => r.command === command)
    return {
      command, kind: project ? 'project' : 'kept', ...(kept ? { text: kept.text } : {}), ...(ran ? { run: ran } : {}),
      ...(!isSettled(s) && stale(s, ran) ? { old: true as const } : {}), ...(project?.state === 'broken' ? { broken: true as const } : {}),
    }
  })
  if (s.setup) rows.unshift({ command: s.setup.command, kind: 'setup', run: s.setup })
  const rank = (r: CommandRow) => (r.run && !passed(r.run) ? 0 : 1)
  return rows.sort((a, b) => rank(a) - rank(b))
}

function findingRows(run: SliceRun, s: Slice): FindingRow[] {
  const clean = new Map<string, boolean>()
  const rows = s.reviews.flatMap((r, i) => r.findings.map((found): FindingRow => {
    const finding = findingNow(run, s.id, found, clean)
    const open = finding.state === 'open' || finding.state === 'disputed'
    // What a slice was there to put right and nobody changed, the person found fine.
    const by = finding.state !== 'dismissed' ? undefined : found.state === 'dismissed' ? found.by : 'person' as const
    return { finding, open, round: i + 1, ...(by ? { noneBy: by } : {}), canDismiss: !run.archived && open && finding.severity === 'serious' && !isSettled(s) }
  }))
  const rank = (r: FindingRow) => (r.open ? 0 : r.finding.state === 'accepted' ? 2 : 4) + (r.finding.severity === 'serious' ? 0 : 1)
  return rows.sort((a, b) => rank(a) - rank(b) || b.round - a.round)
}

const isOver = ({ finding: f }: FindingRow): boolean => f.state === 'fixed' || f.state === 'dismissed'

function changeDetail(s: Slice): ChangeDetail | null {
  const { change, landed } = s
  const files = change?.files ?? []
  const left = change?.left ?? []
  const commit = landed?.commit ?? change?.shown
  if (!commit || (!files.length && !left.length)) return null
  return { files, left, commit, landed: !!landed, added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0) }
}

/** Null: the run has no such slice (any more). `asking` as for `rowOf`. */
export function sliceDetail(run: SliceRun, id: string | undefined, asking: readonly string[] = []): SliceDetail | null {
  const s = sliceOf(run, id)
  if (!s) return null
  const row = rowOf(run, s, asking)
  const last = s.reviews.at(-1)
  const findings = findingRows(run, s)
  const over = findings.filter(isOver)
  const change = changeDetail(s)
  const chats = ([[s.id, 'builder'], [reviewChat(s.id), 'reviewer']] as const).flatMap(([who, role]) => (run.chats[who] ? [{ who, role, id: run.chats[who] }] : []))
  return {
    id: s.id, title: s.title, row, buttons: sliceButtons(run, s), needs: !run.archived && (row.group === 'needs' || !!s.undo?.problem),
    did: s.did ?? '', pictures: s.pictures, checks: checksOf(run, s).map(c => sliceCheck(run, s, c)), commands: sliceCommands(run, s),
    findings, problems: findings.filter(f => !isOver(f)), over,
    counts: { fixed: over.filter(f => f.finding.state === 'fixed').length, none: over.filter(f => f.finding.state === 'dismissed').length, files: change?.files.length ?? 0, chats: chats.length },
    ...(last ? { reviewed: { at: last.at, said: last.said, rounds: s.reviews.length } } : {}),
    change, words: run.notes.filter(n => n.slice === s.id).reverse(), brief: s.brief, chats,
  }
}

/** The commands that say something: what never ran is only a promise, and a copy that got ready is no news. */
export const ranOn = (d: Pick<SliceDetail, 'commands'>): CommandRow[] => d.commands.filter(c => c.run && (c.kind !== 'setup' || !passed(c.run)))
/** Those that failed, and not through what was there before. */
export const brokenOn = (d: Pick<SliceDetail, 'commands'>): CommandRow[] => ranOn(d).filter(c => !passed(c.run) && !c.broken && !c.old)

/** What else there is about a slice, a row for each: `fixed` are the problems that are over, `said` the person's words, `told` its brief. */
export type SlicePart = 'commands' | 'fixed' | 'files' | 'pictures' | 'chats' | 'did' | 'told' | 'said'
/** `rest` stands behind one row more: few people look for it. What failed is never in there. `chats`: how many can be opened. */
export function partsOf(d: SliceDetail, chats = d.chats.length): { front: SlicePart[]; rest: SlicePart[] } {
  const failed = brokenOn(d).length > 0
  const those = (parts: Partial<Record<SlicePart, unknown>>) => (Object.keys(parts) as SlicePart[]).filter(p => parts[p])
  const front = those({ commands: failed, fixed: d.over.length, files: d.change, pictures: d.pictures.length, chats })
  const rest = those({ did: d.did, commands: !failed && ranOn(d).length, told: d.brief, said: d.words.length })
  return rest.length > 1 ? { front, rest } : { front: [...front, ...rest], rest: [] }
}

/* ---------- a check ---------- */

export interface CheckDetail {
  id: string
  text: string
  /** Whether it is true and how that is known, as in the list. */
  row: CheckRow
  command: string | null
  planned?: string
  /** A command that passed before anything was built for it, so it proves nothing: there is no better one yet. */
  hollow?: string
  /** It was true before the run, and has to stay so. */
  already: boolean
  /** The newest run of its command that says something, and what it ran on: the project before anything was built, one slice's
   * copy (`slice`), or what landed. */
  run?: CommandRun
  on?: 'before' | 'slice' | 'landed'
  slice?: { id: string; title: string }
  /** What its run before anything was built says about the command itself. */
  trouble: Trouble | null
  /** The slices that make it true. */
  slices: SliceRow[]
  pictures: Attachment[]
  /** What the person can say about it now: that it is right, or what is wrong. Empty: nothing yet. */
  buttons: Button[]
}

/** Null: the run has no such check (any more). */
export function checkDetail(run: SliceRun, id: string | undefined, asking: readonly string[] = []): CheckDetail | null {
  const c = id === undefined ? undefined : checkOf(run, id)
  if (!c) return null
  const by = run.slices.filter(s => s.checks.includes(c.id))
  const trial = c.run?.command === c.command ? c.run : undefined
  // While it is not settled, what ran on a slice's copy since says more than the trial before anything was built.
  const tried = c.state !== 'open' || !c.command ? undefined
    : by.flatMap(s => (s.state === 'dropped' ? [] : s.runs.filter(r => r.command === c.command).map(r => ({ r, s })))).sort((a, b) => b.r.at - a.r.at)[0]
  const ran = tried?.r ?? trial
  return {
    id: c.id, text: c.text, row: checkRows(run).find(r => r.id === c.id)!, command: c.command, already: !!c.already,
    ...(c.planned ? { planned: c.planned } : {}), ...(!c.command && c.hollow && c.state === 'open' ? { hollow: c.hollow } : {}),
    ...(ran ? { run: ran, on: tried ? 'slice' as const : c.state === 'open' ? 'before' as const : 'landed' as const } : {}),
    ...(tried ? { slice: { id: tried.s.id, title: tried.s.title } } : {}),
    trouble: c.state === 'open' && !tried ? checkTrouble(c) : null,
    slices: by.map(s => rowOf(run, s, asking)), pictures: c.command ? [] : by.flatMap(s => s.pictures).slice(-6), buttons: lookButtons(run, c),
  }
}

/* ---------- the run ---------- */

/** Words that belong together: what the person said, and the planner's answer to it. */
export interface Talk {
  at: number
  said: Note[]
  answer?: Note
  /** The slice they were for, by title; missing: the whole run. */
  slice?: { id: string; title: string }
}

export interface RunDetail {
  goal: string
  attachments: Attachment[]
  builder: Choice
  reviewer: Choice
  planner: Choice
  /** Nobody was chosen for planning: whoever builds plans too. */
  plannerIsBuilder: boolean
  atOnce: number
  /** Who works and how many at once can still be changed, from the next turn on. */
  canSet: boolean
  /** The branch slices land on. `own`: it was made for the run. Null: nothing has been started yet. */
  target: { branch: string; own: boolean } | null
  /** The command that gets a copy ready, then those every slice has to pass, with their last result. */
  commands: CommandRow[]
  talks: Talk[]
  /** What the reviews found in all: how many were put right, how many were none, and what is left in what landed. */
  found: { fixed: number; none: number; left: LeftRow[] }
  /** Everything that must be true, with its proof. */
  checks: CheckRow[]
  /** What happened, newest first. */
  events: EventRow[]
}

/** A problem that is left, and the slice it was found in. */
export interface LeftRow { slice: { id: string; title: string }; row: FindingRow }

/** The newest run of a command, on whatever slice's content. */
function lastRun(run: SliceRun, command: string, first: CommandRun | undefined): Pick<CommandRow, 'run' | 'on'> {
  let found: Pick<CommandRow, 'run' | 'on'> = first?.command === command ? { run: first } : {}
  for (const s of run.slices) {
    for (const r of [...s.runs, ...(s.setup ? [s.setup] : [])]) {
      // On a tie the slice is named: the project's own result is a copy of one of these.
      if (r.command === command && r.at >= (found.run?.at ?? 0)) found = { run: r, on: { id: s.id, title: s.title } }
    }
  }
  return found
}

function talksOf(run: SliceRun): Talk[] {
  const talks: Talk[] = []
  let open: Talk[] = []
  for (const n of run.notes) {
    if (n.slice !== undefined || n.by === 'person') {
      const s = sliceOf(run, n.slice)
      const talk: Talk = { at: n.at, said: [n], ...(s ? { slice: { id: s.id, title: s.title } } : {}) }
      talks.push(talk)
      if (n.slice === undefined) open.push(talk)
      continue
    }
    // It answers all that it had read by then.
    const read = open.filter(t => t.said[0]!.taken !== undefined && t.said[0]!.taken <= n.at)
    const first = read[0]
    if (!first) talks.push({ at: n.at, said: [], answer: n })
    else {
      Object.assign(first, { at: n.at, answer: n, said: read.flatMap(t => t.said) })
      for (const t of read.slice(1)) talks.splice(talks.indexOf(t), 1)
    }
    open = open.filter(t => !read.includes(t))
  }
  return talks.sort((a, b) => b.at - a.at)
}

/** What is there to stay: as many as the page asks about. What a builder is still at stands with its slice. */
function leftRows(run: SliceRun): LeftRow[] {
  const left = new Set(findingsLeft(run).map(l => `${l.slice} ${l.finding.id}`))
  return run.slices.flatMap(s => findingRows(run, s)
    .filter(row => left.has(`${s.id} ${row.finding.id}`)).map(row => ({ slice: { id: s.id, title: s.title }, row })))
}

export function runDetail(run: SliceRun): RunDetail {
  const { settings } = run
  const { fixed, unreal } = factsOf(run, run.updatedAt)
  return {
    goal: run.goal, attachments: run.attachments ?? [],
    builder: settings.builder, reviewer: settings.reviewer, planner: plannerOf(run), plannerIsBuilder: !settings.planner, atOnce: settings.atOnce,
    canSet: run.status !== 'done' && !run.archived,
    target: run.target ? { branch: run.target.branch, own: !!settings.newBranch } : settings.newBranch ? { branch: settings.newBranch, own: true } : null,
    commands: [
      ...(run.setup ? [{ command: run.setup, kind: 'setup' as const, ...lastRun(run, run.setup, run.setupRun) }] : []),
      ...run.project.map((p): CommandRow => ({ command: p.command, kind: 'project', ...lastRun(run, p.command, p.run), ...(p.state === 'broken' ? { broken: true as const } : {}) })),
    ],
    talks: talksOf(run), found: { fixed, none: unreal, left: leftRows(run) }, checks: checkRows(run), events: eventRows(run),
  }
}
