/**
 * The record of a run (`types/slices.ts`): a new one, reading a saved one, and small questions about it that every part
 * asks. No decisions about what happens next (`next.ts`) and no results (`apply.ts`).
 */

import { PROVIDER_IDS } from '../types/chat.ts'
import type { AgentId, Attachment, PermissionMode } from '../types/chat.ts'
import type { RunSource } from '../types/orchestrationSource.ts'
import type {
  Aside, AsideReason, BuildReason, Change, Check, Choice, CommandProposal, CommandRun, FileChange, Finding, Folder, Hold, Note, Now, Plan, PlanQuestion,
  ProjectCheck, Rest, RestReason, Review, RuleHint, Slice, SliceEvent, SliceEventKind, SliceRun, SliceRunStatus, SliceSettings, SliceState, Swap,
} from '../types/slices.ts'
import { freeId, LIMITS } from './contract.ts'

/* ---------- text and values nobody checked yet ---------- */

/** What a sentence of an agent, Git or a command may take in the record. */
export const DETAIL = 4000
/** Checks in a run with everything added on the way. */
export const CHECKS_EVER = LIMITS.slicesEver
/** Files with one note, or with the goal. */
export const ATTACHMENTS = 40
/** What the person took out of the plan by hand. */
export const REMOVED = 40
/** Answers of the person the plan stands on. */
export const SETTLED = 20
/** Rules that all looks at the whole of a run may suggest. */
export const HINTS = LIMITS.hints * LIMITS.lasts
/** Rules the person did not want that a run knows of. */
const REFUSED = 20
/** What a slice may land with on the person's word. */
const ACCEPTED = 200
const PATH = 4096
const FILES = 2000
const RUNS = 60

/** Control characters, except tab and line break. */
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
/** Characters that make a command look like another one. */
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/

export const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
export const listOf = (v: unknown): unknown[] => Array.isArray(v) ? v : []
export const str = (v: unknown): string => typeof v === 'string' ? v : ''

/** Text of several lines, cut to `max`. Cleaning it again changes nothing. */
export function clean(v: unknown, max: number): string {
  const s = str(v).replace(/\r\n?/g, '\n').replace(CONTROL, '').replace(/\n{3,}/g, '\n\n').trim()
  // Never half of a character at the cut.
  return s.length > max ? `${s.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '').trimEnd()}…` : s
}
/** Text of one line, cut to `max`. */
export const line = (v: unknown, max: number): string => clean(str(v).replace(/\s+/g, ' '), max)

/**
 * One line that says to an agent what it says to the person: without the characters nobody sees. Those that join letters and
 * emoji stay.
 */
export const visible = (v: unknown, max: number): string => line(str(v).replace(/(?![\u200c\u200d\ufe0f])[\p{Cf}\p{Cc}\p{Co}\p{VS}]/gu, ' '), max)

/** What is wrong with a command an agent or the person wrote, for a sentence that starts with its name. Null: nothing. */
export function commandProblem(command: string): string | null {
  if (!command.trim()) return 'is empty'
  if (/[\r\n]/.test(command.trim())) return 'has more than one line'
  if (command.trim().length > LIMITS.command) return `has more than ${LIMITS.command} characters`
  return HIDDEN.test(command) ? 'has invisible characters' : null
}
/** A command as it is kept. Null: it cannot be one. */
export const commandOf = (v: unknown): string | null => typeof v === 'string' && !commandProblem(v) ? v.trim() : null

const num = (v: unknown, fallback = 0): number => typeof v === 'number' && Number.isFinite(v) ? v : fallback
export const whole = (v: unknown, min: number, max: number, fallback: number): number => Math.min(max, Math.max(min, Math.round(num(v, fallback))))
const count = (v: unknown) => whole(v, 0, 1e9, 0)
const oneOf = <T extends string>(v: unknown, all: readonly T[]): T | undefined => all.find(x => x === v)
const some = <T>(v: unknown, max: number, read: (x: unknown) => T | null | undefined): T[] => {
  const out: T[] = []
  for (const x of listOf(v)) {
    if (out.length >= max) break
    const y = read(x)
    if (y !== null && y !== undefined) out.push(y)
  }
  return out
}
const strings = (v: unknown, max: number, length: number) => some(v, max, x => typeof x === 'string' && x && x.length <= length ? x : null)
/** Leaves out what is undefined, so that a record is the same after it was saved. */
function put<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]
  return o
}
const time = (v: unknown): number | undefined => typeof v === 'number' && Number.isFinite(v) ? v : undefined
/** A Git commit or tree: never something a command could take for an option. */
const hash = (v: unknown): string | null => typeof v === 'string' && /^\w[\w.-]{0,79}$/.test(v) ? v : null
const path = (v: unknown): string | null => typeof v === 'string' && v && v.length <= PATH && !v.includes('\0') ? v : null
const branch = (v: unknown): string | null => typeof v === 'string' && /^[^\s\u0000-\u001f\u007f-][^\s\u0000-\u001f\u007f]{0,249}$/.test(v) ? v : null

export interface NewRun {
  id: string
  projectPath: string
  settings: SliceSettings
  title?: string
  goal?: string
  attachments?: Attachment[]
  source?: RunSource
  chatContext?: string
  /** What the project's last run used: offered to the planner, who may change it. */
  setup?: string | null
  project?: string[]
  /** `refusedIn` the project's last run. */
  refused?: string[]
}

/** Rules the person said no to, in this run and before it. */
export const refusedIn = (run: SliceRun | undefined): string[] =>
  [...new Set([...(run?.refused ?? []), ...(run?.hints ?? []).filter(h => h.answer === 'no').map(h => h.text)])].slice(-REFUSED)

/** A draft. Settings are put into their bounds. */
export function newRun(input: NewRun, now: number): SliceRun {
  const setup = commandOf(input.setup)
  return put<SliceRun>({
    format: 3, id: input.id, projectPath: input.projectPath, title: line(input.title, LIMITS.title), goal: input.goal ?? '',
    attachments: input.attachments?.length ? input.attachments.map(a => ({ ...a })) : undefined,
    source: input.source && { ...input.source },
    chatContext: input.chatContext || undefined,
    settings: settingsOf(input.settings),
    status: 'draft', holds: [], seq: 0, createdAt: now, updatedAt: now, activeMs: 0,
    planner: { turn: 0, tries: 0 },
    setup, project: projectOf(input.project ?? []),
    checks: [], slices: [], notes: [], folders: {}, chats: {}, events: [],
    refused: input.refused?.length ? [...input.refused] : undefined,
  })
}

/** Commands of the project's own, each once. */
export function projectOf(commands: string[]): ProjectCheck[] {
  const all = new Set(commands.map(commandOf).filter(c => c !== null))
  return [...all].slice(0, LIMITS.project).map(command => ({ command, state: 'untried' }))
}

export const newTries = (): Slice['tries'] => ({ checks: 0, reviews: 0, conflicts: 0, agent: 0, moved: 0, turns: 0 })

export function newSlice(s: Pick<Slice, 'id' | 'title' | 'brings' | 'brief' | 'checks' | 'after' | 'from' | 'mends'>): Slice {
  return put<Slice>({
    id: s.id, title: s.title, brings: s.brings || undefined, brief: s.brief, checks: [...s.checks], after: [...s.after], from: s.from, mends: s.mends,
    state: 'waiting', turn: 0, tries: newTries(), runs: [], reviews: [], pictures: [],
  })
}

/** Takes out what closes a circle in `after`. The first ones in the list keep theirs. */
export function breakCircles(slices: Pick<Slice, 'id' | 'after'>[]): void {
  const byId = new Map(slices.map(s => [s.id, s]))
  const state = new Map<string, 'open' | 'done'>()
  const visit = (s: Pick<Slice, 'id' | 'after'>) => {
    state.set(s.id, 'open')
    const keep = s.after.filter(id => {
      const other = byId.get(id)
      if (!other) return true
      if (state.get(id) === 'open') return false
      if (!state.has(id)) visit(other)
      return true
    })
    if (keep.length !== s.after.length) s.after = keep
    state.set(s.id, 'done')
  }
  for (const s of slices) if (!state.has(s.id)) visit(s)
}

/** An id made from what an agent called it, or from its title, that nothing has yet. */
export function makeId(from: string, taken: Iterable<string>, prefix: string): string {
  const used = new Set(taken)
  const plain = from.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '')
  const base = (/^[a-z]/.test(plain) ? plain : plain ? `${prefix}-${plain}` : prefix).slice(0, 24).replace(/-+$/, '')
  if (freeId(base) && !used.has(base)) return base
  const stem = base.replace(/-undo$/, '')
  for (let n = 2; ; n++) {
    const id = `${stem}-${n}`
    if (!used.has(id)) return id
  }
}

/**
 * A run as it was saved, mirrored or handed over: every field checked and put into its bounds, what cannot be read left out,
 * references to slices and checks that are not there dropped, circles in `after` broken. Null when it is no run of
 * format 3. Never throws, and never changes a status: whoever loads it knows whether somebody drives it.
 */
export function restoreRun(value: unknown): SliceRun | null {
  try { return readRun(value) } catch { return null }
}

const AGENTS: readonly AgentId[] = ['claude', 'codex', 'opencode', ...PROVIDER_IDS]
const MODES: readonly PermissionMode[] = ['plan', 'ask', 'edits', 'auto']
const STATUSES: readonly SliceRunStatus[] = ['draft', 'running', 'waiting', 'paused', 'done']
const STATES: readonly SliceState[] = ['waiting', 'building', 'checking', 'reviewing', 'merging', 'merged', 'aside', 'dropped']
const BACKS: readonly Aside['back'][] = ['waiting', 'building', 'checking', 'reviewing', 'merging']
const WHYS: readonly BuildReason[] = ['build', 'checks', 'findings', 'conflict', 'words']
const ASIDES: readonly AsideReason[] = ['checks', 'findings', 'conflict', 'question', 'yours', 'command', 'empty', 'agent', 'stopped', 'folder']
const DOINGS: readonly Now['doing'][] = ['open', 'setup', 'build', 'command', 'review', 'merge', 'land', 'undo', 'close', 'plan', 'last']
const RESTS: readonly RestReason[] = ['plan', 'aside', 'look', 'signin', 'failed', 'folder', 'person', 'stopped', 'closed', 'gone']
const EVENTS: readonly SliceEventKind[] = [
  'started', 'planned', 'tried', 'corrected', 'approved', 'changed', 'opened', 'built', 'passed', 'failed', 'reviewed', 'conflict', 'landed', 'aside', 'again',
  'accepted', 'dropped', 'undone', 'command', 'held', 'looked', 'said', 'last', 'paused', 'stopped', 'resumed', 'done',
]
const SOURCES: readonly RunSource['kind'][] = ['chat', 'issue', 'planner', 'ci', 'plugin']

export const choiceOf = (v: unknown): Choice | null => {
  const agent = isObject(v) && oneOf(v.agent, AGENTS)
  return agent && isObject(v) ? { agent, model: line(v.model, 200) || 'default', effort: line(v.effort, 40) || null } : null
}

/** Settings in their bounds. */
export function settingsOf(v: unknown): SliceSettings {
  const s = isObject(v) ? v : {}
  const builder = choiceOf(s.builder) ?? { agent: 'claude', model: 'default', effort: null }
  const mode = oneOf(s.mode, MODES) ?? 'ask'
  return {
    builder, reviewer: choiceOf(s.reviewer) ?? { ...builder }, planner: choiceOf(s.planner),
    atOnce: whole(s.atOnce, 1, LIMITS.atOnce, 1),
    askFirst: mode !== 'auto' || s.askFirst !== false,
    newBranch: branch(s.newBranch), mode,
  }
}

/** How a command went, as the record keeps it. Null: it says nothing. */
export function commandRunOf(v: unknown): CommandRun | null {
  const command = isObject(v) ? commandOf(v.command) : null
  if (!isObject(v) || !command) return null
  const code = typeof v.code === 'number' && Number.isInteger(v.code) ? v.code : null
  const output = str(v.output).replace(CONTROL, '')
  const max = code === 0 ? LIMITS.outputPassed : LIMITS.output
  return put<CommandRun>({
    command, code, stopped: code === null ? oneOf(v.stopped, ['time', 'start'] as const) : undefined, second: v.second === true ? true : undefined,
    ms: Math.max(0, num(v.ms)), at: num(v.at), tree: hash(v.tree) ?? '',
    output: output.length > max ? output.slice(-max).replace(/^[\udc00-\udfff]/, '') : output,
  })
}

export function attachmentOf(v: unknown): Attachment | null {
  if (!isObject(v)) return null
  const at = path(v.path)
  const id = line(v.id, 200)
  if (!at || !id) return null
  const thumb = str(v.thumb)
  return put<Attachment>({
    id, name: line(v.name, 300) || 'file', path: at, mime: line(v.mime, 120), size: Math.max(0, num(v.size)), kind: v.kind === 'image' ? 'image' : 'file',
    thumb: thumb.startsWith('data:image/') && thumb.length <= 400_000 ? thumb : undefined,
  })
}
const attachmentsOf = (v: unknown) => { const all = some(v, ATTACHMENTS, attachmentOf); return all.length ? all : undefined }

const nowOf = (v: unknown): Now | undefined => {
  const doing = isObject(v) && oneOf(v.doing, DOINGS)
  return doing && isObject(v) ? put<Now>({ doing, at: num(v.at), detail: clean(v.detail, DETAIL) || undefined }) : undefined
}

export function folderOf(v: unknown): Folder | null {
  if (!isObject(v)) return null
  const at = path(v.path)
  const on = branch(v.branch)
  const from = hash(v.from)
  return at && on && from ? { path: at, branch: on, from } : null
}

const fileOf = (v: unknown): FileChange | null => {
  const at = isObject(v) && path(v.path)
  return at && isObject(v)
    ? { path: at, added: count(v.added), removed: count(v.removed), kind: oneOf(v.kind, ['added', 'changed', 'deleted'] as const) ?? 'changed' } : null
}
export const filesOf = (v: unknown) => strings(v, FILES, PATH)

export function changeOf(v: unknown): Change | undefined {
  if (!isObject(v)) return undefined
  const commit = hash(v.commit)
  const tree = hash(v.tree)
  if (!commit || !tree) return undefined
  const left = filesOf(v.left)
  return put<Change>({ commit, tree, onto: hash(v.onto) ?? '', shown: hash(v.shown) ?? commit, files: some(v.files, FILES, fileOf), left: left.length ? left : undefined })
}

function findingOf(v: unknown): Finding | null {
  if (!isObject(v)) return null
  const title = line(v.title, LIMITS.checkText)
  const id = str(v.id)
  if (!title || !freeId(id)) return null
  const state = oneOf(v.state, ['open', 'fixed', 'disputed', 'dismissed', 'accepted'] as const) ?? 'open'
  return put<Finding>({
    id, title, detail: clean(v.detail, LIMITS.finding), severity: v.severity === 'serious' ? 'serious' : 'minor',
    file: line(v.file, PATH) || undefined, line: typeof v.line === 'number' && v.line >= 1 ? whole(v.line, 1, 1e9, 1) : undefined,
    proof: clean(v.proof, LIMITS.finding) || undefined, state, by: state === 'dismissed' ? oneOf(v.by, ['person', 'reviewer'] as const) : undefined,
    test: line(v.test, LIMITS.command) || undefined, answer: clean(v.answer, LIMITS.said) || undefined,
  })
}
const reviewOf = (v: unknown): Review | null => isObject(v) && str(v.id)
  ? { id: line(v.id, 40), at: num(v.at), tree: hash(v.tree) ?? '', onto: hash(v.onto) ?? '', said: clean(v.said, LIMITS.said), findings: some(v.findings, LIMITS.findings, findingOf) } : null

function checkFrom(v: unknown): Check | null {
  if (!isObject(v)) return null
  const id = str(v.id)
  const text = line(v.text, LIMITS.checkText)
  if (!freeId(id) || !text) return null
  return put<Check>({
    id, text, command: commandOf(v.command), planned: commandOf(v.planned) ?? undefined, hollow: commandOf(v.hollow) ?? undefined, already: v.already === true ? true : undefined,
    state: oneOf(v.state, ['open', 'passed', 'failed', 'accepted', 'left-out'] as const) ?? 'open', at: time(v.at),
    run: commandRunOf(v.run) ?? undefined, said: clean(v.said, LIMITS.words) || undefined,
  })
}

const projectFrom = (v: unknown): ProjectCheck | null => {
  const command = isObject(v) && commandOf(v.command)
  return command && isObject(v)
    ? put<ProjectCheck>({ command, state: oneOf(v.state, ['untried', 'works', 'broken'] as const) ?? 'untried', run: commandRunOf(v.run) ?? undefined }) : null
}

function noteOf(v: unknown): Note | null {
  const text = isObject(v) ? clean(v.text, LIMITS.words) : ''
  if (!isObject(v) || !str(v.id)) return null
  const attachments = attachmentsOf(v.attachments)
  if (!text && !attachments) return null
  const by = v.by === 'planner' ? 'planner' : 'person'
  return put<Note>({
    id: line(v.id, 100), at: num(v.at), by, text, attachments, slice: str(v.slice) || undefined, back: by === 'planner' && !str(v.slice) && v.back === true ? true : undefined,
    given: v.given === true && time(v.taken) === undefined ? true : undefined, taken: time(v.taken),
  })
}

const questionOf = (v: unknown): PlanQuestion | null => {
  const text = isObject(v) ? line(v.text, LIMITS.said) : ''
  if (!isObject(v) || !text || !freeId(str(v.id))) return null
  return put<PlanQuestion>({
    id: str(v.id), text, options: some(v.options, LIMITS.options, o => line(o, LIMITS.checkText) || null), assumed: line(v.assumed, LIMITS.said),
    answer: clean(v.answer, LIMITS.words) || undefined, given: clean(v.given, LIMITS.words) || undefined,
  })
}
const removedOf = (v: unknown) => { const all = some(listOf(v).slice(-REMOVED), REMOVED, x => line(x, LIMITS.checkText) || null); return all.length ? all : undefined }
const settledOf = (v: unknown): Plan['settled'] => {
  const all = some(listOf(v).slice(-SETTLED), SETTLED, (x) => {
    const text = isObject(x) ? line(x.text, LIMITS.said) : ''
    const answer = isObject(x) ? clean(x.answer, LIMITS.words) : ''
    return text && answer ? { text, answer } : null
  })
  return all.length ? all : undefined
}
const changedOf = (v: unknown): Plan['changed'] => {
  if (!isObject(v)) return undefined
  const ids = (list: unknown) => some(list, CHECKS_EVER, id => freeId(str(id)) ? str(id) : null)
  const all = { checks: ids(v.checks), slices: ids(v.slices) }
  return all.checks.length || all.slices.length ? all : undefined
}
const planOf = (v: unknown): Plan | undefined => isObject(v) ? put<Plan>({
  at: num(v.at), said: clean(v.said, LIMITS.said), questions: unique(some(v.questions, LIMITS.questions, questionOf), q => q.id), approvedAt: time(v.approvedAt), corrections: count(v.corrections),
  removed: removedOf(v.removed), settled: settledOf(v.settled), changed: changedOf(v.changed),
}) : undefined

const hintOf = (v: unknown): RuleHint | null => {
  const text = isObject(v) ? visible(v.text, LIMITS.rule) : ''
  if (!isObject(v) || !text || !freeId(str(v.id))) return null
  return put<RuleHint>({ id: str(v.id), text, why: visible(v.why, LIMITS.checkText) || undefined, answer: oneOf(v.answer, ['yes', 'no'] as const) })
}

const holdOf = (v: unknown): Hold | null => {
  const agent = isObject(v) && oneOf(v.agent, AGENTS)
  const reason = isObject(v) && oneOf(v.reason, ['limit', 'network', 'signin'] as const)
  if (!isObject(v) || !agent || !reason) return null
  // Only a sign-in may last until somebody does something.
  return { agent, reason, since: num(v.since), until: reason === 'signin' ? null : num(v.until), tries: count(v.tries), detail: clean(v.detail, DETAIL) }
}
const restOf = (v: unknown): Rest | undefined => {
  const reason = isObject(v) && oneOf(v.reason, RESTS)
  return reason && isObject(v) ? put<Rest>({ reason, at: num(v.at), detail: clean(v.detail, DETAIL) || undefined, agent: oneOf(v.agent, AGENTS) }) : undefined
}
const eventOf = (v: unknown): SliceEvent | null => {
  const kind = isObject(v) && oneOf(v.kind, EVENTS)
  return kind && isObject(v) ? put<SliceEvent>({ at: num(v.at), kind, slice: line(v.slice, 40) || undefined, n: time(v.n), detail: clean(v.detail, DETAIL) || undefined }) : null
}
const sourceOf = (v: unknown): RunSource | undefined => {
  const kind = isObject(v) && oneOf(v.kind, SOURCES)
  if (!kind || !isObject(v) || !str(v.id)) return undefined
  const more = (x: unknown) => line(x, 2000) || undefined
  return put<RunSource>({
    kind, id: line(v.id, 400), title: line(v.title, 400), url: more(v.url), pluginId: more(v.pluginId), repo: more(v.repo), branch: more(v.branch), revision: more(v.revision),
  })
}

const proposalOf = (v: unknown): CommandProposal | null => {
  const command = isObject(v) && commandOf(v.command)
  return command && isObject(v) ? { check: str(v.check) || null, command } : null
}

const mendOf = (v: unknown): NonNullable<Slice['mends']>[number] | null =>
  isObject(v) && freeId(str(v.slice)) && freeId(str(v.finding)) ? { slice: str(v.slice), finding: str(v.finding) } : null

const swapOf = (v: unknown): Swap | null => {
  const to = isObject(v) && commandOf(v.to)
  return to && isObject(v) && str(v.check) ? put<Swap>({ check: str(v.check), was: commandOf(v.was), to, judged: v.judged === true ? true : undefined }) : null
}

function unique<T>(all: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>()
  return all.filter(x => !seen.has(key(x)) && !!seen.add(key(x)))
}

function undoOf(v: unknown): Slice['undo'] {
  if (!isObject(v)) return undefined
  const reason = isObject(v.problem) && oneOf(v.problem.reason, ['conflict', 'checks', 'yours', 'folder'] as const)
  const files = isObject(v.problem) ? filesOf(v.problem.files) : []
  return put<NonNullable<Slice['undo']>>({
    at: num(v.at), force: v.force === true ? true : undefined,
    problem: reason && isObject(v.problem) ? put({ reason, files: files.length ? files : undefined, detail: clean(v.problem.detail, DETAIL) || undefined }) : undefined,
  })
}

function landedOf(v: unknown): Slice['landed'] {
  const commit = isObject(v) && hash(v.commit)
  if (!commit || !isObject(v)) return undefined
  const undone = isObject(v.undone) && hash(v.undone.commit)
  return put<NonNullable<Slice['landed']>>({
    commit, at: num(v.at), files: count(v.files), added: count(v.added), removed: count(v.removed),
    undone: undone && isObject(v.undone) ? { commit: undone, at: num(v.undone.at) } : undefined,
  })
}

function sliceFrom(v: unknown, checks: Set<string>): Slice | null {
  if (!isObject(v)) return null
  const id = str(v.id)
  const title = line(v.title, LIMITS.title)
  if (!freeId(id) || !title) return null
  const tries = isObject(v.tries) ? v.tries : {}
  const change = changeOf(v.change)
  let state = oneOf(v.state, STATES) ?? 'waiting'
  // A review needs something to read.
  if (state === 'reviewing' && !change) state = 'checking'
  const sealed = isObject(v.landing) ? { commit: hash(v.landing.commit), onto: hash(v.landing.onto) } : null
  const landing = sealed?.commit && sealed.onto && state !== 'waiting' && state !== 'merged' && state !== 'dropped' ? { commit: sealed.commit, onto: sealed.onto } : undefined
  // Whether it is on the branch comes before everything else.
  if (landing && state !== 'aside') state = 'merging'
  let aside: Aside | undefined
  if (state === 'aside') {
    const a = isObject(v.aside) ? v.aside : {}
    const files = filesOf(a.files)
    aside = put<Aside>({
      reason: oneOf(a.reason, ASIDES) ?? 'folder', at: num(a.at), detail: clean(a.detail, DETAIL) || undefined, files: files.length ? files : undefined,
      back: oneOf(a.back, BACKS) ?? 'waiting',
    })
    if (landing) aside.back = 'merging'
    if (aside.back === 'reviewing' && !change) aside.back = 'checking'
  }
  const accepted = isObject(v.accepted) && oneOf(v.accepted.reason, ['checks', 'findings', 'empty'] as const)
  const conflict = filesOf(v.conflict)
  const joined = filesOf(v.joined)
  const proposals = some(aside?.reason === 'command' ? v.proposals : [], LIMITS.checks, proposalOf).filter(p => p.check === null || checks.has(p.check))
  const swapped = state === 'merged' || state === 'dropped' ? [] : unique(some(v.swapped, LIMITS.checks, swapOf).filter(w => checks.has(w.check)), w => w.check)
  const mends = some(v.mends, LIMITS.findings, mendOf)
  const why = oneOf(v.why, WHYS)
  const builds = state === 'building' || aside?.back === 'building'
  return put<Slice>({
    id, title, brings: line(v.brings, LIMITS.brings) || undefined, brief: clean(v.brief, LIMITS.brief), checks: unique(strings(v.checks, CHECKS_EVER, 28).filter(c => checks.has(c)), c => c),
    after: unique(strings(v.after, LIMITS.slicesEver, 28).filter(a => a !== id), a => a),
    from: oneOf(v.from, ['last', 'person'] as const), mends: mends.length ? mends : undefined, state, why: builds ? why ?? 'build' : undefined, cut: v.cut === true ? true : undefined, aside,
    accepted: accepted && isObject(v.accepted) ? { at: num(v.accepted.at), reason: accepted, what: strings(v.accepted.what, ACCEPTED, LIMITS.command) } : undefined,
    now: nowOf(v.now), turn: count(v.turn),
    tries: {
      checks: count(tries.checks), reviews: count(tries.reviews), conflicts: count(tries.conflicts), agent: count(tries.agent), moved: count(tries.moved), turns: count(tries.turns),
    },
    setup: commandRunOf(v.setup) ?? undefined, change, runs: unique(some(v.runs, RUNS, commandRunOf), r => r.command),
    conflict: conflict.length ? conflict : undefined, joined: joined.length ? joined : undefined, reviews: some(v.reviews, 200, reviewOf), proposals: proposals.length ? proposals : undefined,
    swapped: swapped.length ? swapped : undefined,
    did: clean(v.did, LIMITS.said) || undefined, message: clean(v.message, LIMITS.message) || undefined, pictures: some(v.pictures, LIMITS.pictures, attachmentOf),
    restore: hash(v.restore) ?? undefined, landing, leave: landing && v.leave === true ? true : undefined, landed: landedOf(v.landed),
    undo: state === 'merged' ? undoOf(v.undo) : undefined, startedAt: time(v.startedAt), endedAt: time(v.endedAt),
  })
}

/** `plan`, `last`, a slice's id or `<slice>-undo`; for a chat also `<slice>:review`. */
const PLACE = /^[a-z][a-z0-9-]{0,34}$/
const CHAT = /^[a-z][a-z0-9-]{0,34}(:review)?$/

function readRun(v: unknown): SliceRun | null {
  if (!isObject(v) || v.format !== 3) return null
  const id = str(v.id)
  const projectPath = path(v.projectPath)
  if (!/^o-[A-Za-z0-9-]{1,46}$/.test(id) || !projectPath) return null
  const checks = unique(some(v.checks, CHECKS_EVER, checkFrom), c => c.id)
  const known = new Set(checks.map(c => c.id))
  const slices = unique(some(v.slices, LIMITS.slicesEver, s => sliceFrom(s, known)), s => s.id)
  const there = new Set(slices.map(s => s.id))
  for (const s of slices) s.after = s.after.filter(a => there.has(a))
  breakCircles(slices)
  const notes = unique(some(v.notes, LIMITS.notes * 2, noteOf), n => n.id)
  // Words for a slice that is not there are words for the whole run: they are never lost.
  for (const n of notes) {
    if (!n.slice || there.has(n.slice)) continue
    delete n.slice
    delete n.given
    if (n.by === 'planner' && n.taken === undefined) n.back = true
  }
  const planner = isObject(v.planner) ? v.planner : {}
  const at = isObject(v.target) ? { branch: branch(v.target.branch), start: hash(v.target.start) } : null
  const last = isObject(v.last) ? v.last : null
  const hints = unique(some(v.hints, HINTS, hintOf), h => h.id)
  const refused = some(v.refused, REFUSED, x => visible(x, LIMITS.rule) || null)
  const folders: SliceRun['folders'] = {}
  for (const [place, f] of Object.entries(isObject(v.folders) ? v.folders : {})) {
    const folder = PLACE.test(place) ? folderOf(f) : null
    if (folder) folders[place] = folder
  }
  const status = oneOf(v.status, STATUSES) ?? 'paused'
  const chats: SliceRun['chats'] = {}
  for (const [who, chat] of Object.entries(isObject(v.chats) ? v.chats : {})) if (CHAT.test(who) && line(chat, 200)) chats[who] = line(chat, 200)
  return put<SliceRun>({
    format: 3, id, projectPath, title: line(v.title, LIMITS.title), goal: str(v.goal), attachments: attachmentsOf(v.attachments), source: sourceOf(v.source),
    chatContext: str(v.chatContext) || undefined, settings: settingsOf(v.settings), status, rest: restOf(v.rest),
    resting: (status === 'running' && oneOf(v.resting, ['person', 'stopped'] as const)) || undefined,
    holds: unique(some(v.holds, AGENTS.length, holdOf), h => h.agent), seq: count(v.seq), createdAt: num(v.createdAt), updatedAt: num(v.updatedAt),
    startedAt: time(v.startedAt), endedAt: time(v.endedAt), runningSince: time(v.runningSince), activeMs: Math.max(0, num(v.activeMs)),
    target: at?.branch && at.start ? { branch: at.branch, start: at.start } : undefined, plan: planOf(v.plan),
    planner: put<SliceRun['planner']>({ turn: count(planner.turn), cut: planner.cut === true ? true : undefined, tries: count(planner.tries) }),
    setup: commandOf(v.setup), setupRun: commandRunOf(v.setupRun) ?? undefined,
    project: unique(some(v.project, LIMITS.project, projectFrom), p => p.command), checks, slices, notes,
    last: last ? { rounds: count(last.rounds), at: num(last.at), landed: count(last.landed), said: clean(last.said, LIMITS.said) } : undefined,
    hints: hints.length ? hints : undefined, refused: refused.length ? refused : undefined, leftAt: time(v.leftAt),
    summary: clean(v.summary, DETAIL) || undefined, now: nowOf(v.now), folders, chats, events: some(listOf(v.events).slice(-LIMITS.events), LIMITS.events, eventOf),
    archived: v.archived === true ? true : undefined,
  })
}

/** After every change of a record: `seq` rises, `updatedAt` is now. */
export function touch(run: SliceRun, now: number): void {
  run.seq++
  run.updatedAt = now
}

/** One line of what happened, the oldest dropped past `LIMITS.events`. */
export function log(run: SliceRun, kind: SliceEventKind, now: number, more: { slice?: string; n?: number; detail?: string } = {}): void {
  run.events.push(put<SliceEvent>({ at: now, kind, slice: more.slice, n: more.n, detail: clean(more.detail, DETAIL) || undefined }))
  if (run.events.length > LIMITS.events) run.events.splice(0, run.events.length - LIMITS.events)
}

export const sliceOf = (run: SliceRun, id: string | undefined): Slice | undefined => run.slices.find(s => s.id === id)
export const checkOf = (run: SliceRun, id: string): Check | undefined => run.checks.find(c => c.id === id)
export const plannerOf = (run: SliceRun): Choice => run.settings.planner ?? run.settings.builder

/** It has a copy and somebody at work on it, or is next in line there. */
export const inWork = (s: Slice): boolean => s.state === 'building' || s.state === 'checking' || s.state === 'reviewing' || s.state === 'merging'
/** It is on the target now. */
export const hasLanded = (s: Slice): boolean => s.state === 'merged' && !s.landed?.undone
/** Nothing will happen to it any more. */
export const isSettled = (s: Slice): boolean => s.state === 'merged' || s.state === 'dropped'

/** The slices this one still waits for: named in `after`, and neither landed nor dropped. */
export function waitsFor(run: SliceRun, s: Slice): Slice[] {
  return run.slices.filter(x => s.after.includes(x.id) && !isSettled(x))
}

/** Every slice that is not settled and needs this one, directly or through another. */
export function dependents(run: SliceRun, id: string): Slice[] {
  const found = new Set([id])
  for (let before = 0; before !== found.size;) {
    before = found.size
    for (const s of run.slices) if (!isSettled(s) && s.after.some(a => found.has(a))) found.add(s.id)
  }
  return run.slices.filter(s => s.id !== id && found.has(s.id))
}

/** Findings over all its reviews that are not settled (`open` or `disputed`), serious ones first. */
export function openFindings(s: Slice, severity?: Finding['severity']): Finding[] {
  const open = s.reviews.flatMap(r => r.findings).filter(f => (f.state === 'open' || f.state === 'disputed') && (!severity || f.severity === severity))
  return [...open.filter(f => f.severity === 'serious'), ...open.filter(f => f.severity === 'minor')]
}

/**
 * The slice that is there to put a finding right which was left in what has landed: it is at it, or done with it. Not one that
 * ended without a change, unless the person said that it is fine so.
 */
export const menderOf = (run: SliceRun, slice: string, finding: string): Slice | undefined =>
  run.slices.find(s => s.state !== 'dropped' && !(isSettled(s) && !s.landed && s.accepted?.reason !== 'empty') && !!s.mends?.some(m => m.slice === slice && m.finding === finding))

/** What it was there to put right is not in the project any more: the slices that brought it were taken out again. */
export const mendsNothing = (run: SliceRun, s: Slice): boolean =>
  !!s.mends?.length && !run.slices.some(x => hasLanded(x) && s.mends!.some(m => m.slice === x.id))

/** Findings that are still true of what landed and nobody is at: those the person let pass, then small ones nobody fixed. */
export function findingsLeft(run: SliceRun): { slice: string; finding: Finding }[] {
  // What is being taken out takes its findings along.
  const landed = run.slices.filter(s => hasLanded(s) && !(s.undo && !s.undo.problem))
  const of = (s: Slice, findings: Finding[]) => findings.map(finding => ({ slice: s.id, finding }))
  return [
    ...landed.flatMap(s => of(s, s.reviews.flatMap(r => r.findings).filter(f => f.state === 'accepted'))),
    ...landed.flatMap(s => of(s, openFindings(s, 'minor'))),
  ].filter(x => !menderOf(run, x.slice, x.finding.id))
}

/** Those one more slice can put right (`RunAction` `mend`): the first of them, and none when the run has no room for a slice. */
export const mendable = (run: SliceRun): ReturnType<typeof findingsLeft> =>
  run.plan?.approvedAt === undefined || run.slices.length >= LIMITS.slicesEver ? [] : findingsLeft(run).slice(0, LIMITS.findings)

/** Checks it is to make true. */
export const checksOf = (run: SliceRun, s: Slice): Check[] => run.checks.filter(c => s.checks.includes(c.id))

/** It ended by itself with exit code 0. */
export const passed = (r: CommandRun | undefined): boolean => r?.code === 0

/** Words nobody handed over yet: for a slice's builder, or for the planner, whose own words can come back to it (`Note.back`). */
export const waitingWords = (run: SliceRun, slice?: string): Note[] =>
  run.notes.filter(n => n.taken === undefined && n.slice === slice && (slice !== undefined || n.by === 'person' || !!n.back))

/** The plan needs the person's yes. */
export const asksFirst = (run: SliceRun): boolean => run.settings.askFirst || run.settings.mode !== 'auto'

/** Building has begun or may begin: the plan is only changed from now on, never replaced. */
export const isBuilt = (run: SliceRun): boolean => run.plan?.approvedAt !== undefined || run.slices.some(s => s.startedAt !== undefined)

/** No slice that has started builds on it, so the plan can still say something else about it. */
export const canChangeCheck = (run: SliceRun, c: Check): boolean =>
  !isBuilt(run) || (!c.already && run.slices.every(s => !s.checks.includes(c.id) || s.state === 'waiting' || s.state === 'dropped'))
