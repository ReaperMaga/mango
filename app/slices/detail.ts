/**
 * What stands behind a slice, a check and the run itself, as plain data for the details beside the page and on the phone.
 * Like `view.ts`: codes and values, never sentences, and never a change of the record. Titles, outputs, findings and file
 * names in it are untrusted text.
 *
 *   sliceDetail(run, id)   one slice
 *   checkDetail(run, id)   one thing that must be true
 *   runDetail(run)         the run: who works on it, its commands, what was said
 */

import type { Attachment } from '../types/chat.ts'
import type { Check, Choice, CommandRun, FileChange, Finding, Note, Slice, SliceRun } from '../types/slices.ts'
import { reviewChat } from './contract.ts'
import { checksDue, provenBy } from './next.ts'
import { checkOf, checksOf, hasLanded, inWork, isSettled, menderOf, passed, plannerOf, sliceOf } from './record.ts'
import { checkRows, checkTrouble, lookButtons, rowOf, sliceButtons, type Button, type CheckRow, type Dot, type SliceRow, type Trouble } from './view.ts'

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

/** A finding as it is now: another slice may have put it right since. `clean`: what is known already of such slices. */
function sinceThen(run: SliceRun, s: Slice, found: Finding, clean: Map<string, boolean>): Finding {
  const mender = menderOf(run, s.id, found.id)
  if (!mender || !hasLanded(mender)) return found
  // Nothing was changed for it, and the person said that it is fine so.
  if (!mender.landed) return { ...found, state: 'dismissed' }
  if (!clean.has(mender.id)) {
    // Until it is known: in a circle nothing is put right.
    clean.set(mender.id, false)
    clean.set(mender.id, mender.reviews.every(r => r.findings.every(f => ['fixed', 'dismissed'].includes(sinceThen(run, mender, f, clean).state))))
  }
  // Its own reviewer wrote down what is still there, but not which of these that is.
  return clean.get(mender.id) ? { ...found, state: 'fixed' } : found
}

function findingRows(run: SliceRun, s: Slice): FindingRow[] {
  const clean = new Map<string, boolean>()
  const rows = s.reviews.flatMap((r, i) => r.findings.map((found): FindingRow => {
    const finding = sinceThen(run, s, found, clean)
    const open = finding.state === 'open' || finding.state === 'disputed'
    return { finding, open, round: i + 1, canDismiss: !run.archived && open && finding.severity === 'serious' && !isSettled(s) }
  }))
  const rank = (r: FindingRow) => (r.open ? 0 : r.finding.state === 'accepted' ? 2 : 4) + (r.finding.severity === 'serious' ? 0 : 1)
  return rows.sort((a, b) => rank(a) - rank(b) || b.round - a.round)
}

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
  const chats = ([[s.id, 'builder'], [reviewChat(s.id), 'reviewer']] as const).flatMap(([who, role]) => (run.chats[who] ? [{ who, role, id: run.chats[who] }] : []))
  return {
    id: s.id, title: s.title, row, buttons: sliceButtons(run, s), needs: !run.archived && (row.group === 'needs' || !!s.undo?.problem),
    did: s.did ?? '', pictures: s.pictures, checks: checksOf(run, s).map(c => sliceCheck(run, s, c)), commands: sliceCommands(run, s), findings: findingRows(run, s),
    ...(last ? { reviewed: { at: last.at, said: last.said, rounds: s.reviews.length } } : {}),
    change: changeDetail(s), words: run.notes.filter(n => n.slice === s.id).reverse(), brief: s.brief, chats,
  }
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
}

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

export function runDetail(run: SliceRun): RunDetail {
  const { settings } = run
  return {
    goal: run.goal, attachments: run.attachments ?? [],
    builder: settings.builder, reviewer: settings.reviewer, planner: plannerOf(run), plannerIsBuilder: !settings.planner, atOnce: settings.atOnce,
    canSet: run.status !== 'done' && !run.archived,
    target: run.target ? { branch: run.target.branch, own: !!settings.newBranch } : settings.newBranch ? { branch: settings.newBranch, own: true } : null,
    commands: [
      ...(run.setup ? [{ command: run.setup, kind: 'setup' as const, ...lastRun(run, run.setup, run.setupRun) }] : []),
      ...run.project.map((p): CommandRow => ({ command: p.command, kind: 'project', ...lastRun(run, p.command, p.run), ...(p.state === 'broken' ? { broken: true as const } : {}) })),
    ],
    talks: talksOf(run),
  }
}
