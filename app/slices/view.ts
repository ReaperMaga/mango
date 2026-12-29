/**
 * What a run shows, as plain data: the rows, what needs the person, the numbers and the next step. Codes, never sentences
 * (`words.ts` says them), and never a change of the record. The desktop's page and the phone draw the same.
 */

import type { AgentId, Attachment } from '../types/chat.ts'
import type { AsideReason, Check, CommandRun, Finding, Hold, Note, Now, RestReason, RunAction, Slice, SliceEvent, SliceRun, SliceSettings } from '../types/slices.ts'
import { canLook, looksDue } from './apply.ts'
import { LAST, PLAN, reviewChat, type Look } from './contract.ts'
import { broughtBy, planReason, projectCommands } from './next.ts'
import { dependents, hasLanded, inWork, isSettled, openFindings, passed, waitsFor } from './record.ts'

/** How ripe something is: the marks of `RipenessDot`. */
export type Dot = 'idle' | 'running' | 'waiting' | 'done' | 'error'

/* ---------- where the run is ---------- */

/** What the page is about. The run's status (paused, waiting) is said beside it and never changes it. */
export type Stage = 'setup' | 'planning' | 'plan' | 'build' | 'done'

export function stageOf(run: SliceRun): Stage {
  if (run.status === 'draft') return 'setup'
  if (run.status === 'done') return 'done'
  if (!run.plan) return 'planning'
  return run.plan.approvedAt ? 'build' : 'plan'
}

/** The planner is changing a plan that stands, or is about to: it is shown quieter until the new one is there. */
export const isReworking = (run: SliceRun): boolean =>
  run.status === 'running' && !!run.plan && (run.now?.doing === 'plan' || (run.plan.approvedAt === undefined && planReason(run) !== null))

export interface Facts { landed: number; slices: number; proven: number; checks: number; ms: number }

/** The numbers under the title. What was left out counts nowhere. */
export function factsOf(run: SliceRun, now: number): Facts {
  const slices = run.slices.filter(s => s.state !== 'dropped')
  const checks = run.checks.filter(c => c.state !== 'left-out')
  return {
    landed: slices.filter(hasLanded).length, slices: slices.length,
    proven: checks.filter(c => c.state === 'passed').length, checks: checks.length,
    ms: run.activeMs + (run.status === 'running' && run.runningSince ? Math.max(0, now - run.runningSince) : 0),
  }
}

/* ---------- a slice's row ---------- */

export type Doing =
  | { code: 'asks' | 'aside' | 'open' | 'setup' | 'build' | 'fixChecks' | 'join' | 'words' | 'check' | 'review' | 'merge' | 'land' | 'undo' | 'turn' | 'full' | 'paused' | 'next' | 'nothing' | 'dropped' }
  /** It waits for the person, and why. */
  | { code: 'stuck'; reason: AsideReason }
  /** Commands and landings go one at a time: another slice has the place now. */
  | { code: 'behind'; title: string }
  | { code: 'fixFindings'; n: number }
  | { code: 'command'; command: string }
  | { code: 'held'; agent: AgentId; reason: Hold['reason'] }
  | { code: 'after'; titles: string[] }
  | { code: 'landed'; at: number; files: number; accepted: boolean }
  | { code: 'undone'; at: number }

export interface SliceRow {
  id: string
  title: string
  group: 'needs' | 'work' | 'next' | 'landed' | 'left'
  dot: Dot
  does: Doing
  /** Since when it does that. */
  since?: number
}

function building(s: Slice): Doing {
  switch (s.why) {
    case 'checks': return { code: 'fixChecks' }
    case 'findings': return { code: 'fixFindings', n: Math.max(1, openFindings(s, 'serious').length) }
    case 'conflict': return { code: 'join' }
    case 'words': return { code: 'words' }
    default: return { code: 'build' }
  }
}

/** The agent this slice waits for, when that one cannot work now. */
function heldBy(run: SliceRun, s: Slice): Hold | undefined {
  const agent = s.state === 'reviewing' ? run.settings.reviewer.agent : s.state === 'building' ? run.settings.builder.agent : null
  return agent ? run.holds.find(h => h.agent === agent) : undefined
}

/** What a slice that could go on is waiting for. */
function turnOf(run: SliceRun, s: Slice): Doing {
  const others = run.slices.filter(x => x.id !== s.id && x.now)
  const doing = (...what: Now['doing'][]) => others.filter(x => what.includes(x.now!.doing))
  if (s.state === 'checking' || s.state === 'merging') {
    const first = doing('command', 'merge', 'land', 'undo')[0]
    return first ? { code: 'behind', title: first.title } : { code: 'turn' }
  }
  return { code: doing('build', 'review').length >= run.settings.atOnce ? 'full' : 'turn' }
}

function doingOf(run: SliceRun, s: Slice): Doing {
  // An earlier run wants nothing any more.
  if (s.state === 'aside') return s.aside && !run.archived ? { code: 'stuck', reason: s.aside.reason } : { code: 'aside' }
  if (s.state === 'dropped') return s.landed?.undone ? { code: 'undone', at: s.landed.undone.at } : { code: 'dropped' }
  if (s.undo && !s.undo.problem) return { code: 'undo' }
  if (s.state === 'merged') return s.landed ? { code: 'landed', at: s.landed.at, files: s.landed.files, accepted: !!s.accepted } : { code: 'nothing' }
  if (run.status === 'paused' && inWork(s)) return { code: 'paused' }
  if (s.now && run.status === 'running') {
    switch (s.now.doing) {
      case 'open': case 'setup': case 'review': case 'merge': case 'land': return { code: s.now.doing }
      case 'command': return s.now.detail ? { code: 'command', command: s.now.detail } : { code: 'check' }
      case 'build': return building(s)
    }
  }
  if (s.state === 'waiting') {
    const others = waitsFor(run, s)
    return others.length ? { code: 'after', titles: others.map(o => o.title) } : { code: 'next' }
  }
  const held = heldBy(run, s)
  if (held) return { code: 'held', agent: held.agent, reason: held.reason }
  // Until the person has done something, nothing goes on by itself.
  return run.status === 'waiting' ? { code: 'paused' } : turnOf(run, s)
}

export function rowOf(run: SliceRun, s: Slice, asking: readonly string[] = []): SliceRow {
  const asks = inWork(s) && (asking.includes(s.id) || asking.includes(reviewChat(s.id)))
  const group = (s.state === 'aside' && !run.archived) || asks ? 'needs' : inWork(s) || (s.state === 'waiting' && s.now) ? 'work' : s.state === 'waiting' ? 'next' : s.state === 'merged' ? 'landed' : 'left'
  // What a run at rest was doing is no news: only a running one is at it.
  const busy = !!s.now && run.status === 'running'
  return {
    id: s.id, title: s.title, group,
    dot: group === 'needs' ? 'waiting' : group === 'landed' ? 'done' : group === 'work' && busy ? 'running' : 'idle',
    does: asks ? { code: 'asks' } : doingOf(run, s),
    ...(s.now && busy && !asks && s.state !== 'aside' ? { since: s.now.at } : {}),
  }
}

/** The slices in the plan's order, whatever they are at: a row stays where it was read last. What needs the person stands above them anyway. */
export const rowsOf = (run: SliceRun, asking: readonly string[] = []): SliceRow[] => run.slices.map(s => rowOf(run, s, asking))

/* ---------- what must be true ---------- */

export type Proof =
  | { code: 'passed'; command: string; at: number; second: boolean }
  | { code: 'looked'; at?: number }
  | { code: 'accepted' | 'left' | 'look' | 'open' }
  /** `at`: on the copy of a slice that is stuck, not on what landed. */
  | { code: 'failed'; command: string; at?: number }
  | { code: 'wrong'; said: string }

export interface CheckRow { id: string; text: string; dot: Dot; proof: Proof; /** The slice to show for it. */ slice?: string }

/** The run of its command that says how it is: one of the command it has now. */
const ranOf = (c: Check): CommandRun | undefined => (c.command !== null && c.run?.command === c.command ? c.run : undefined)

/** `due`: only somebody who looks can settle it now. */
function proofOf(c: Check, due: boolean): Proof {
  const ran = ranOf(c)
  switch (c.state) {
    // Proven by a command only when that command passed: anything else was the person's word.
    case 'passed': return ran && passed(ran) ? { code: 'passed', command: ran.command, at: ran.at, second: !!ran.second } : { code: 'looked', at: c.at }
    case 'failed': return ran && !passed(ran) && !c.said ? { code: 'failed', command: ran.command } : { code: 'wrong', said: c.said ?? '' }
    case 'accepted': return { code: 'accepted' }
    case 'left-out': return { code: 'left' }
    // After a command that proved nothing its builder is asked for a better one.
    default: return { code: (c.command || c.hollow) && !due ? 'open' : 'look' }
  }
}

/** Its command failed on a slice nobody works on until the person says something: that is where it stands. */
export function failingOn(run: SliceRun, c: Check): { slice: string; ran: CommandRun } | null {
  if (c.state !== 'open' || !c.command) return null
  for (const s of run.slices) {
    if (s.state !== 'aside' || s.aside?.reason !== 'checks' || !s.checks.includes(c.id)) continue
    const ran = s.runs.findLast(r => r.command === c.command)
    if (ran && !passed(ran)) return { slice: s.id, ran }
  }
  return null
}

export function checkRows(run: SliceRun): CheckRow[] {
  const order = run.checks.filter(c => c.state !== 'left-out').concat(run.checks.filter(c => c.state === 'left-out'))
  const due = looksDue(run)
  return order.map((c) => {
    const failing = failingOn(run, c)
    return {
      id: c.id, text: c.text, proof: failing ? { code: 'failed', command: failing.ran.command, at: failing.ran.at } : proofOf(c, due.includes(c)),
      // One the person let through is as empty as one nobody proved yet: yellow is only for what needs them.
      dot: c.state === 'passed' ? 'done' : c.state === 'failed' || failing ? 'error' : 'idle',
      slice: failing?.slice ?? run.slices.findLast(s => s.checks.includes(c.id))?.id,
    }
  })
}

/* ---------- the plan ---------- */

/** What the trial of a command found, before anything was built. */
export type Trouble = 'proves-nothing' | 'not-true' | 'not-counted' | 'no-start' | 'too-long' | 'setup'

const cut = (r: CommandRun): Trouble | null => (r.stopped === 'start' ? 'no-start' : r.stopped === 'time' ? 'too-long' : null)

export function checkTrouble(c: Check): Trouble | null {
  if (!c.command || !c.run || c.run.command !== c.command) return null
  return cut(c.run) ?? (c.already ? (c.run.code === 0 ? null : 'not-true') : c.run.code === 0 ? 'proves-nothing' : null)
}

export function projectTroubles(run: SliceRun): { command: string; trouble: Trouble }[] {
  const setup = run.setup && run.setupRun?.command === run.setup && run.setupRun.code !== 0 ? [{ command: run.setup, trouble: 'setup' as const }] : []
  return [...setup, ...run.project.filter(p => p.state === 'broken' || (p.run && p.run.command === p.command && p.run.code !== 0))
    .map(p => ({ command: p.command, trouble: (p.run && cut(p.run)) ?? 'not-counted' as const }))]
}

/** Answers that are not what the plan stands on: the planner has to change it. `picked` is what the person clicked. */
export const changedAnswers = (run: SliceRun, picked: Readonly<Record<string, string>>): boolean =>
  !!run.plan?.questions.some(q => (picked[q.id] ?? q.answer ?? q.assumed) !== q.assumed)

/** Slices that may come before this one: all that do not need it themselves. */
export function mayFollow(run: SliceRun, id: string): Slice[] {
  const needing = new Set(dependents(run, id).map(s => s.id))
  return run.slices.filter(s => s.id !== id && !needing.has(s.id) && s.state !== 'dropped')
}

/** An id for something the person adds: free in the run, and in the form ids have. */
export function newId(run: SliceRun, kind: 'check' | 'slice'): string {
  const used = new Set([...run.checks, ...run.slices].map(x => x.id))
  for (let n = 1; ; n++) if (!used.has(`${kind}-${n}`)) return `${kind}-${n}`
}

/* ---------- what needs the person ---------- */

export type To = { slice: string } | { wrong: string }

/** What a button does. `act` changes the run; the others are the page's to do. */
export type Do =
  | { do: 'act'; action: RunAction; ask?: Ask }
  /** The box below writes to this slice, or says what is wrong with this check. */
  | { do: 'write'; to: To }
  | { do: 'chat'; who: string }
  | { do: 'resume' | 'changes' }
  | { do: 'signin'; agent: AgentId }

/** What is said before something that is not taken back easily, in one sentence. */
export type Ask =
  /** `titles`: what is wrong with it, in the words of the plan or of its reviewer. */
  | { code: 'accept'; slice: string; reason: 'checks' | 'findings'; titles: string[] }
  | { code: 'drop'; slice: string; others: string[] }
  | { code: 'undo'; slice: string; branch: string }
  | { code: 'force'; slice: string }

export type ButtonLabel = 'again' | 'tryNow' | 'resume' | 'accept' | 'right' | 'wrong' | 'fix' | 'leave' | 'answer' | 'write' | 'goOn' | 'chat' | 'changes' | 'signIn' | 'useIt' | 'keepOld' | 'nothing' | 'keep' | 'force' | 'drop' | 'undo'
export interface Button { label: ButtonLabel; does: Do }

export type Happened =
  | { code: 'asks'; who: 'planner' | 'builder' | 'reviewer' | 'last' }
  | { code: 'failed' | 'folder'; detail?: string }
  | { code: 'signin'; agent: AgentId }
  | { code: 'hold'; agent: AgentId; reason: 'limit' | 'network'; until: number | null }
  /** It has landed on `branch`. `lookAgain`: the person said no before, and nobody works on it. */
  | { code: 'look' | 'lookAgain'; branch: string }
  | { code: 'lookFailed' | 'lookUntried'; command: string }
  | { code: 'command'; check?: string; command: string; more: number }
  /** `titles`: what its reviewer still sees, for `findings`. */
  | { code: 'aside'; reason: Exclude<AsideReason, 'command'>; n: number; detail?: string; files: string[]; command?: string; titles?: string[] }
  | { code: 'undo'; reason: NonNullable<NonNullable<Slice['undo']>['problem']>['reason']; files: string[]; detail?: string }

export interface Need {
  key: string
  /** The slice's title, or the check's sentence. Missing: `what` says it alone. */
  title?: string
  slice?: string
  what: Happened
  /** One or two ways out, the best first. */
  buttons: Button[]
  /** Other ways, in a menu. */
  more: Button[]
  pictures: Attachment[]
  /** Nothing the person has to do: it goes on by itself. */
  quiet?: true
}

const act = (label: ButtonLabel, action: RunAction, ask?: Ask): Button => ({ label, does: { do: 'act', action, ...(ask ? { ask } : {}) } })

/** Leaving a slice out takes along what needs it, by name. */
export function dropButton(run: SliceRun, s: Slice): Button {
  const others = dependents(run, s.id)
  return act('drop', { kind: 'drop', slices: [s.id, ...others.map(o => o.id)] }, { code: 'drop', slice: s.title, others: others.map(o => o.title) })
}

/** What can be done with a slice from its row, beside looking at it. */
export function sliceButtons(run: SliceRun, s: Slice): Button[] {
  const chat: Button[] = run.chats[s.id] ? [{ label: 'chat', does: { do: 'chat', who: s.id } }] : []
  // An earlier run is only looked at.
  if (s.state === 'dropped' || run.archived) return chat
  if (hasLanded(s)) {
    return s.landed && !s.undo ? [...chat, act('undo', { kind: 'undo', slice: s.id }, { code: 'undo', slice: s.title, branch: run.target?.branch ?? '' })] : chat
  }
  return isSettled(s) ? chat : [{ label: 'write', does: { do: 'write', to: { slice: s.id } } }, ...chat, dropButton(run, s)]
}

function asideNeed(run: SliceRun, s: Slice, aside: NonNullable<Slice['aside']>): Need {
  const again = act('again', { kind: 'again', slice: s.id })
  const write: Button = { label: 'write', does: { do: 'write', to: { slice: s.id } } }
  const chat: Button[] = run.chats[s.id] ? [{ label: 'chat', does: { do: 'chat', who: s.id } }] : []
  const serious = openFindings(s, 'serious').map(f => f.title)
  const need = (buttons: Button[], what?: Happened): Need => ({
    key: s.id, slice: s.id, title: s.title, buttons, pictures: [],
    what: what ?? {
      code: 'aside', reason: aside.reason as Exclude<AsideReason, 'command'>, n: aside.reason === 'checks' ? s.tries.checks : serious.length, detail: aside.detail, files: aside.files ?? [],
      command: s.runs.findLast(r => r.code !== 0)?.command, ...(aside.reason === 'findings' ? { titles: serious } : {}),
    },
    more: [write, ...chat, dropButton(run, s)].filter(b => !buttons.some(x => x.label === b.label)),
  })
  // What must be true and is not, in the plan's words. The project's own commands only have a name.
  const failing = () => [
    ...run.checks.filter(c => failingOn(run, c)?.slice === s.id).map(c => c.text),
    ...s.runs.filter(r => !passed(r) && projectCommands(run).includes(r.command)).map(r => r.command),
  ]
  const accept = (reason: 'checks' | 'findings') => act('accept', { kind: 'accept', slice: s.id }, { code: 'accept', slice: s.title, reason, titles: reason === 'checks' ? failing() : serious })
  switch (aside.reason) {
    case 'checks': case 'findings': return need([again, accept(aside.reason)])
    case 'question': return need([{ label: 'answer', does: { do: 'write', to: { slice: s.id } } }])
    case 'yours': return need([{ label: 'changes', does: { do: 'changes' } }, again])
    case 'empty': return need([act('nothing', { kind: 'accept', slice: s.id }), again])
    case 'stopped': return need([act('goOn', { kind: 'again', slice: s.id }), write])
    case 'agent': return need([again, ...chat])
    case 'command': {
      const p = s.proposals?.[0]
      return p
        ? need([act('useIt', { kind: 'command', slice: s.id, ok: true }), act('keepOld', { kind: 'command', slice: s.id, ok: false })],
            { code: 'command', command: p.command, check: run.checks.find(c => c.id === p.check)?.text, more: s.proposals!.length - 1 })
        : need([again], { code: 'aside', reason: 'agent', n: 0, detail: aside.detail, files: [] })
    }
    default: return need([again, write])
  }
}

function undoNeed(run: SliceRun, s: Slice): Need[] {
  const p = s.undo?.problem
  if (!p) return []
  const keep = act('keep', { kind: 'keep', slice: s.id })
  const first = p.reason === 'checks'
    ? act('force', { kind: 'undo', slice: s.id, force: true }, { code: 'force', slice: s.title })
    : p.reason === 'yours' ? { label: 'changes' as const, does: { do: 'changes' as const } } : act('again', { kind: 'undo', slice: s.id })
  const more = p.reason === 'yours' ? [act('again', { kind: 'undo', slice: s.id })] : []
  return [{ key: `${s.id} undo`, slice: s.id, title: s.title, what: { code: 'undo', reason: p.reason, files: p.files ?? [], detail: p.detail }, buttons: [keep, first], more, pictures: [] }]
}

const lookWrong = (c: Check): Button => ({ label: 'wrong', does: { do: 'write', to: { wrong: c.id } } })

/** What the person can say about a check now, the best first: that it is right, or that it is not, which has it built again. */
export function lookButtons(run: SliceRun, c: Check): Button[] {
  if (run.archived || !canLook(run, c)) return []
  if (looksDue(run).includes(c)) {
    return proofOf(c, true).code === 'failed'
      ? [act('fix', { kind: 'look', check: c.id, ok: false }), act('leave', { kind: 'look', check: c.id, ok: true })]
      : [act('right', { kind: 'look', check: c.id, ok: true }), lookWrong(c)]
  }
  // Who has said yes, or has seen a command pass, may still find something.
  return c.state === 'passed' || c.state === 'accepted' ? [lookWrong(c)] : []
}

function lookWhat(run: SliceRun, c: Check): Happened {
  const proof = proofOf(c, true)
  const branch = run.target?.branch ?? ''
  if (proof.code === 'failed') return { code: 'lookFailed', command: proof.command }
  if (proof.code === 'wrong') return { code: 'lookAgain', branch }
  return c.command ? { code: 'lookUntried', command: c.command } : { code: 'look', branch }
}

/** What only the person can settle, all of it at once: while the run goes on there may be more soon. */
function looks(run: SliceRun): Need[] {
  if (run.status !== 'waiting') return []
  return looksDue(run).map((c): Need => {
    const by = run.slices.filter(s => s.state !== 'dropped' && s.checks.includes(c.id))
    const buttons = lookButtons(run, c)
    return {
      key: `look ${c.id}`, title: c.text, what: lookWhat(run, c), slice: by.at(-1)?.id, buttons, more: buttons.some(b => b.label === 'wrong') ? [] : [lookWrong(c)],
      pictures: by.flatMap(s => s.pictures).slice(-6),
    }
  })
}

function askNeed(run: SliceRun, who: string): Need {
  const slice = run.slices.find(s => s.id === who || reviewChat(s.id) === who)
  return {
    key: `asks ${who}`, title: slice?.title, slice: slice?.id, pictures: [], more: [], buttons: [{ label: 'chat', does: { do: 'chat', who } }],
    what: { code: 'asks', who: who === PLAN ? 'planner' : who === LAST ? 'last' : slice && slice.id !== who ? 'reviewer' : 'builder' },
  }
}

/**
 * Everything that needs the person, the most urgent first, each once and with its way out. `asking`: the chats (keys of
 * `run.chats`) whose agent waits for an approval or an answer.
 */
export function needsOf(run: SliceRun, asking: readonly string[] = []): Need[] {
  if (run.status === 'draft' || run.archived) return []
  const rest = run.status === 'waiting' ? run.rest : undefined
  const stuck: Need[] = rest?.reason === 'failed' || rest?.reason === 'folder'
    ? [{ key: rest.reason, what: { code: rest.reason, detail: rest.detail }, pictures: [],
        buttons: [{ label: 'again', does: { do: 'resume' } }], more: rest.reason === 'failed' && run.chats[PLAN] ? [{ label: 'chat', does: { do: 'chat', who: PLAN } }] : [] }]
    : []
  const signedOut = new Set(run.holds.filter(h => h.reason === 'signin').map(h => h.agent))
  if (rest?.reason === 'signin' && rest.agent) signedOut.add(rest.agent)
  const signins = [...signedOut].map((agent): Need => ({
    key: `signin ${agent}`, what: { code: 'signin', agent }, pictures: [], more: [],
    buttons: [{ label: 'signIn', does: { do: 'signin', agent } }, act('tryNow', { kind: 'now' })],
  }))
  const holds = run.holds.filter(h => h.reason !== 'signin').map((h): Need => ({
    key: `hold ${h.agent}`, what: { code: 'hold', agent: h.agent, reason: h.reason as 'limit' | 'network', until: h.until }, pictures: [], more: [], quiet: true,
    buttons: run.status === 'done' ? [] : [act('tryNow', { kind: 'now' })],
  }))
  return [
    ...asking.map(who => askNeed(run, who)), ...stuck, ...signins,
    ...run.slices.flatMap(s => (s.state === 'aside' && s.aside ? [asideNeed(run, s, s.aside)] : [])),
    ...run.slices.flatMap(s => undoNeed(run, s)),
    ...looks(run), ...holds,
  ]
}

/* ---------- the box at the bottom ---------- */

export type Headline =
  | { code: 'starting' | 'pausing' | 'stopping' | 'planning' | 'changing' | 'ready' | 'answered' | 'working' | 'last' | 'needs' | 'held' | 'done' | 'doneOpen' }
  | { code: 'trying'; command?: string }
  | { code: 'paused'; by: Extract<RestReason, 'person' | 'stopped' | 'closed' | 'gone'> }

/** Where the run is, in a word or two. `picked` as for `nextStep`. */
export function headlineOf(run: SliceRun, needs: readonly Need[], busy?: string, picked: Readonly<Record<string, string>> = {}): { dot: Dot; says: Headline } {
  const says = (dot: Dot, headline: Headline) => ({ dot, says: headline })
  if (busy === 'starting' || busy === 'pausing' || busy === 'stopping') return says('running', { code: busy })
  // A check mark stands for what is proven, so not beside "not all of it".
  if (run.status === 'done') return run.checks.some(c => c.state !== 'passed' && c.state !== 'left-out') ? says('idle', { code: 'doneOpen' }) : says('done', { code: 'done' })
  if (run.status === 'paused') {
    const by = run.rest?.reason
    return says('idle', { code: 'paused', by: by === 'stopped' || by === 'closed' || by === 'gone' ? by : 'person' })
  }
  const stage = stageOf(run)
  // Its button does something else now: that is said where the button is.
  if (nextStep(run, needs, picked) === 'answers') return says('waiting', { code: 'answered' })
  if (run.status === 'waiting') {
    if (stage === 'plan' && !needs.length) return says('waiting', { code: 'ready' })
    return needs.length && needs.every(n => n.quiet) ? says('idle', { code: 'held' }) : says('waiting', { code: 'needs' })
  }
  // Every agent it could go on with has to wait, and nothing else is going on.
  if (needs.length && needs.every(n => n.quiet) && !run.now && !run.slices.some(s => s.now)) return says('idle', { code: 'held' })
  if (stage === 'planning') return says('running', { code: 'planning' })
  if (isReworking(run)) return says('running', { code: 'changing' })
  if (stage === 'plan') return says('running', { code: 'trying', command: run.now?.doing === 'command' ? run.now.detail : undefined })
  return says('running', { code: run.now?.doing === 'last' ? 'last' : 'working' })
}

/** A run in one short line, where there is no room for its page: a sidebar row, a tab, a card in a chat, the phone's home. */
export interface Line {
  dot: Dot
  /** `wait`: it wants something from the person. `run`: it is at work. */
  tone?: 'wait' | 'run'
  says:
    | { code: 'draft' | 'starting' | 'planning' | 'changing' | 'trying' | 'ready' | 'answered' | 'last' | 'pausing' | 'stopping' | 'paused' | 'stopped' }
    /** How many things need the person; 0 when it only says that something does. */
    | { code: 'needs'; n: number }
    | { code: 'working'; landed: number; slices: number }
    | { code: 'held'; agent?: AgentId }
    | { code: 'done' | 'doneOpen'; at: number }
}

/** `asking` and `busy` as for `needsOf` and `headlineOf`: made from them, so that it never says something else than the page. */
export function lineOf(run: SliceRun, asking: readonly string[] = [], busy?: string): Line {
  const needs = needsOf(run, asking)
  const { dot, says } = headlineOf(run, needs, busy)
  const n = needs.filter(x => !x.quiet).length
  if (says.code === 'starting' || says.code === 'pausing' || says.code === 'stopping') return { dot, tone: 'run', says: { code: says.code } }
  if (run.status === 'draft') return { dot: 'idle', says: { code: 'draft' } }
  // Put away before it was done: how far it came, and nothing that wants something.
  if (run.archived && run.status !== 'done') {
    const { landed, slices } = factsOf(run, run.updatedAt)
    return { dot: 'idle', says: slices ? { code: 'working', landed, slices } : { code: 'paused' } }
  }
  if (says.code === 'paused') return { dot, says: { code: says.by === 'stopped' ? 'stopped' : 'paused' } }
  if (n || says.code === 'needs') return { dot: 'waiting', tone: 'wait', says: { code: 'needs', n } }
  switch (says.code) {
    case 'ready': return { dot, tone: 'wait', says: { code: 'ready' } }
    case 'held': return { dot, says: { code: 'held', agent: run.holds[0]?.agent } }
    case 'done': case 'doneOpen': return { dot, says: { code: says.code, at: run.endedAt ?? run.updatedAt } }
    case 'working': {
      const { landed, slices } = factsOf(run, run.updatedAt)
      return { dot, tone: 'run', says: { code: 'working', landed, slices } }
    }
    default: return { dot, tone: 'run', says: { code: says.code } }
  }
}

/** The one filled button of the page. `need`: the first way out of what needs the person. */
export type NextStep = 'answers' | 'approve' | 'resume' | 'pull' | 'new' | 'need' | null

export function nextStep(run: SliceRun, needs: readonly Need[], picked: Readonly<Record<string, string>> = {}): NextStep {
  if (run.archived) return run.settings.newBranch && run.slices.some(hasLanded) ? 'pull' : null
  if (run.status === 'done') return needs.length ? 'need' : run.settings.newBranch && run.slices.some(hasLanded) ? 'pull' : 'new'
  if (run.status === 'paused') return 'resume'
  if (needs.some(n => !n.quiet)) return 'need'
  if (stageOf(run) !== 'plan' || isReworking(run)) return null
  return changedAnswers(run, picked) ? 'answers' : 'approve'
}

/** How long what was said stays above the box once it was answered or handed over. */
const TALK_MS = 10 * 60_000

/** The person's last words and the planner's answer to them, until they are old news. */
export function talkOf(run: SliceRun, now: number): { said: Note; answer?: Note } | null {
  const said = run.notes.findLast(n => n.by === 'person')
  if (!said) return null
  const answer = said.slice ? undefined : run.notes.find(n => n.by === 'planner' && n.at >= said.at)
  // About a plan that was agreed to since.
  if (answer && answer.at <= (run.plan?.approvedAt ?? 0)) return null
  const fresh = !said.taken || now - Math.max(said.taken, answer?.at ?? 0) < TALK_MS || (!said.slice && !answer && run.status === 'running' && run.now?.doing === 'plan')
  return fresh ? { said, answer } : null
}

/** Slices words can be for: all that something may still happen to. */
export const writable = (run: SliceRun): Slice[] => run.slices.filter(s => !isSettled(s))

/* ---------- the rest ---------- */

export interface EventRow { at: number; event: SliceEvent; title?: string }
/** What happened, newest first. */
export const eventRows = (run: SliceRun): EventRow[] =>
  run.events.map(event => ({ at: event.at, event, title: run.slices.find(s => s.id === event.slice)?.title })).reverse()

/** Where the work is: the branch, how many commits of the run are on it, and the newest. Null: nothing has landed. */
export function landedOn(run: SliceRun): { branch: string; commits: number; newest: string } | null {
  const all = run.slices.flatMap(s => (s.landed ? [s.landed, ...(s.landed.undone ? [s.landed.undone] : [])] : [])).sort((a, b) => a.at - b.at)
  return run.target && all.length ? { branch: run.target.branch, commits: all.length, newest: all.at(-1)!.commit } : null
}

/**
 * What is said of the result as a whole: by the last look at it, while nothing landed or was taken out since, or by the
 * builder of the only slice. Otherwise nothing: the slices stand there already.
 */
export function wholeOf(run: SliceRun): string {
  const { said = '', at = 0 } = run.last ?? {}
  if (said && !run.slices.some(s => (s.landed?.undone?.at ?? s.landed?.at ?? 0) > at)) return said
  return broughtBy(run).length === 1 ? run.summary ?? '' : ''
}

/** What stands in the way of a start, with one way out each. `detached`: a new branch solves it. */
export type SetupProblem = 'error' | 'git' | 'no-git' | 'empty' | 'busy' | 'detached'

export function setupProblem(look: (Look & { error?: string }) | undefined, settings: Pick<SliceSettings, 'newBranch'>): SetupProblem | null {
  if (!look) return null
  if (look.error) return 'error'
  return look.problem ?? (look.branch || settings.newBranch ? null : 'detached')
}

/** Words that say nothing in a branch's name. */
const SMALL = /^(a|an|and|for|in|it|of|on|or|so|that|the|to|with|der|die|das|den|ein|eine|einen|mit|und)$/
/** A branch name for the run, from its goal: `feat/let-customers-pay`. */
export function branchFrom(goal: string): string {
  const words = (goal.normalize('NFKD').toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(w => !SMALL.test(w))
  let name = ''
  for (const w of words.slice(0, 5)) if (name.length + w.length < 40) name += (name ? '-' : '') + w
  return `feat/${name || 'new-goal'}`
}

/** What Git takes as a branch's name, without asking it. */
export const validBranch = (name: string): boolean =>
  name.length > 0 && name.length <= 100 && /^[^\s~^:?*[\\\x00-\x1f\x7f]+$/.test(name) && !/^[-/.]|\/$|\.$|\.\.|\/\/|\/\.|@\{|\.lock(\/|$)/.test(name) && name !== '@' && name !== 'HEAD'
