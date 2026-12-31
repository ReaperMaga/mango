/**
 * What a result or the person changes in the record: the only place that moves a run or a slice on. Every function ends
 * with `touch`, and raises the `turn` of whatever it moved to another state. All take a record any earlier build wrote.
 */

import type { AgentId, Attachment } from '../types/chat.ts'
import type {
  Aside, AsideReason, BuildReason, Check, CommandProposal, CommandRun, Finding, Folder, Note, Now, Plan, PlanEdit, PlanQuestion, ProjectCheck, RestReason, RunAction, Slice, SliceRun, SliceState,
} from '../types/slices.ts'
import type { DriveEnd, Gathered, Landed, Step, TurnOutcome } from './contract.ts'
import { freeId, LIMITS, PLAN } from './contract.ts'
import { failureOf, limitEnds } from './failures.ts'
import {
  agentOf, broughtBy, buildersOf, checksDue, commandsDue, holdsWithout, isCurrent, landedSlices, needsSetup, nextSteps, nobodyBuilds, notBegunOn, planReason, provenBy, resultOf, setupFailed, signInsNeeded,
  triesFirst, tryDue, wakeAt,
} from './next.ts'
import {
  asksFirst, ATTACHMENTS, attachmentOf, breakCircles, canChangeCheck, changeOf, checkOf, CHECKS_EVER, choiceOf, clean, commandOf, commandRunOf, DETAIL, filesOf, findingsLeft, folderOf, hasLanded, HINTS, isBuilt,
  isObject, isSettled, line, listOf, log, makeId, mendable, mendsNothing, newSlice, newTries, openFindings, passed, projectOf, REMOVED, settingsOf, SETTLED, sliceOf, str, touch, waitingWords,
} from './record.ts'
import type { BuildReply, ChangeReply, LastReply, PlannedCheck, PlannedSlice, PlanReply, ReviewReply } from './replies.ts'
import { readBuild, readChange, readLast, readPlan, readReview, repairText } from './replies.ts'

/* ---------- moving things on ---------- */

const MINUTE = 60_000

/** A slice's way changes: whatever is going on for it is stale from here on. */
function move(s: Slice, state: SliceState): void {
  s.state = state
  s.turn++
  delete s.now
  delete s.aside
  delete s.proposals
  if (state !== 'building') delete s.why
}

/** The planner's way changes, and with it that of the trial and of the last look. */
function movePlanner(run: SliceRun): void {
  run.planner.turn++
  delete run.now
}

/** The planner's own turn is going on, or its copy is being made for one. */
const planning = (run: SliceRun): boolean => run.now?.doing === 'plan' || (run.now?.doing === 'open' && !!planReason(run))

/** `back` keeps `why` for the turn that comes when the person tries again. */
function setAside(run: SliceRun, s: Slice, aside: Omit<Aside, 'at'>, now: number, why?: BuildReason): void {
  move(s, 'aside')
  const files = filesOf(aside.files)
  const detail = clean(aside.detail, DETAIL)
  s.aside = { reason: aside.reason, at: now, back: aside.back, ...(detail ? { detail } : {}), ...(files.length ? { files } : {}) }
  if (aside.back === 'building') s.why = why ?? 'build'
  log(run, 'aside', now, { slice: s.id, detail })
}

/** Its builder's next turn, unless it has had them all. Words always get one: the person asked for it. */
function toBuild(run: SliceRun, s: Slice, why: BuildReason, now: number): void {
  if (why !== 'words' && s.tries.turns >= LIMITS.turns) {
    const reason: AsideReason = why === 'build' ? 'agent' : why
    return setAside(run, s, { reason, back: reason === 'checks' ? 'checking' : 'building', files: s.conflict }, now, why)
  }
  move(s, 'building')
  s.why = why
}

/** A slice that was set aside goes on where it was, with new tries. */
function goBack(s: Slice): void {
  const { back } = s.aside!
  const why = s.why ?? 'build'
  move(s, back)
  if (back === 'building') s.why = why
  s.tries = newTries()
}

/** Before anything else happens to a slice whose commit may be on the branch, that is found out: `land` is asked again. */
function settleLanding(s: Slice): void {
  if (s.state === 'aside') goBack(s)
}

/** What the reviewer still holds against it that would stop it. */
const serious = (s: Slice): Finding[] => openFindings(s, 'serious')
/** It rests on a command of its builder's own that nobody has looked at. */
const unjudged = (s: Slice): boolean => !!s.swapped?.some(w => !w.judged)
/** The last review read exactly this change with the commands that prove it, and nothing of it is left. */
const reviewed = (s: Slice): boolean => {
  const [read, change] = [s.reviews.at(-1), s.change]
  return !!read && !!change && read.tree === change.tree && read.onto === change.onto && !serious(s).length && !unjudged(s)
}

/** Checks nobody builds any more are left out, and those somebody builds again are open. */
function refreshChecks(run: SliceRun, now: number): void {
  for (const c of run.checks) {
    const built = c.already || run.slices.some(s => s.state !== 'dropped' && s.checks.includes(c.id))
    if (!built && c.state !== 'left-out') setCheck(c, 'left-out', now)
    if (!built || c.state !== 'left-out') continue
    // Much may have landed since its command ran.
    if (isBuilt(run)) reopen(c, now)
    else setCheck(c, 'open', now)
  }
}

function setCheck(c: Check, state: Check['state'], now: number): void {
  if (state !== 'failed') delete c.said
  if (c.state === state) return
  c.state = state
  c.at = now
}

/** Not proven on what is there now. */
function reopen(c: Check, now: number): void {
  delete c.run
  setCheck(c, 'open', now)
}

/** Its command passes without anybody's work on it, so it proves nothing: its builder is asked for a better one. */
function makeHollow(c: Check): void {
  if (!c.command) return
  c.hollow = c.command
  c.command = null
  delete c.run
  delete c.planned
}

/** Another command for a check. What the old one proved says nothing about it. */
function setCommand(c: Check, command: string | null, now: number): void {
  c.command = command
  delete c.run
  if (c.planned === command) delete c.planned
  if (c.state === 'passed') setCheck(c, 'open', now)
}

/** A builder's command for a check, or for getting a copy ready. What it replaced stays in sight. `judged`: the person agreed. */
function useCommand(run: SliceRun, s: Slice, p: CommandProposal, judged: boolean, now: number): void {
  if (p.check === null) {
    run.setup = p.command
    delete run.setupRun
    return
  }
  const c = checkOf(run, p.check)
  if (!c || c.command === p.command || c.hollow === p.command) return
  const was = s.swapped?.find(w => w.check === c.id)?.was ?? c.command
  const others = s.swapped?.filter(w => w.check !== c.id) ?? []
  s.swapped = was === p.command ? others : [...others, { check: c.id, was, to: p.command, ...(judged ? { judged: true } : {}) }]
  if (!s.swapped.length) delete s.swapped
  if (c.command) c.planned ??= c.command
  setCommand(c, p.command, now)
}

/** It never landed, and with it what its commands need: the checks have the ones back that it replaced. */
function takeBackCommands(run: SliceRun, s: Slice, now: number): void {
  for (const w of s.swapped ?? []) {
    const c = checkOf(run, w.check)
    if (c && c.command === w.to) setCommand(c, w.was, now)
  }
  delete s.swapped
}

/* ---------- words ---------- */

/** Keeps a note. Nobody has it yet, also when a turn is going on for its part. */
function addNote(run: SliceRun, note: Pick<Note, 'id' | 'by' | 'text' | 'slice' | 'attachments'>, now: number): void {
  run.notes.push({
    id: note.id, at: now, by: note.by, text: clean(note.text, LIMITS.words),
    ...(note.attachments?.length ? { attachments: note.attachments } : {}), ...(note.slice !== undefined ? { slice: note.slice } : {}),
  })
  const waits = (n: Note) => n.taken === undefined && (n.by === 'person' || n.slice !== undefined || !!n.back)
  while (run.notes.length > LIMITS.notes) {
    const old = run.notes.findIndex(n => !waits(n))
    if (old < 0) break
    run.notes.splice(old, 1)
  }
}

const freshNote = (run: SliceRun) => makeId('', run.notes.map(n => n.id), 'n')

/** The turn that begins has in its prompt what waits now. */
function giveWords(run: SliceRun, slice: string | undefined): void {
  for (const n of waitingWords(run, slice)) n.given = true
}

function giveAnswer(q: PlanQuestion): void {
  if (q.answer) q.given = q.answer
  else delete q.given
}

/**
 * What the planner had of the person's answers is what the plan stands on now, and stays decided. One that came during its
 * turn still waits.
 */
function takeAnswers(plan: Plan): void {
  const settled: NonNullable<Plan['settled']> = []
  plan.questions = plan.questions.flatMap(({ given, ...q }) => {
    if (given === undefined || given === q.assumed) return [q]
    if (q.answer !== given) return [{ ...q, assumed: given }]
    settled.push({ text: q.text, answer: given })
    return []
  })
  if (settled.length) plan.settled = [...(plan.settled ?? []).filter(x => !settled.some(s => s.text === x.text)), ...settled].slice(-SETTLED)
}

/** What a new plan asks, with the answers it could not know yet. They are handed over also when it does not ask that any more. */
function askedNow(asks: PlanQuestion[], before: PlanQuestion[]): PlanQuestion[] {
  const late = before.filter(q => q.answer && q.answer !== q.assumed)
  const again = asks.map((q) => {
    const answer = late.find(l => l.id === q.id)?.answer
    return answer ? { ...q, answer } : q
  })
  return [...late.filter(l => !asks.some(q => q.id === l.id)), ...again].slice(0, LIMITS.questions)
}

/** What the person said and answered is in the prompt of this turn. */
function giveAll(run: SliceRun, step: Step): void {
  giveWords(run, step.slice)
  if (step.kind === 'plan') run.plan?.questions.forEach(giveAnswer)
}

/** The prompt of a builder or the planner is being written: what came since `begin` is in it too. False: nothing came. */
export function applyGiven(run: SliceRun, step: Step, now: number): boolean {
  if ((step.kind !== 'build' && step.kind !== 'plan') || !isCurrent(run, step)) return false
  const answered = step.kind === 'plan' && !!run.plan?.questions.some(q => q.answer && q.answer !== q.given)
  if (!answered && waitingWords(run, step.slice).every(n => n.given)) return false
  giveAll(run, step)
  touch(run, now)
  return true
}

/** The turn came back: what it had in its prompt is in an agent's hands. What came since still waits. */
function takeWords(run: SliceRun, slice: string | undefined, now: number): void {
  for (const n of waitingWords(run, slice)) if (n.given) take(n, now)
}

function take(n: Note, now: number): void {
  n.taken = now
  delete n.given
}

/** Nobody builds this slice any more: words that still wait for its builder go to the planner, its own ones back to it. */
function wordsToRun(run: SliceRun, s: Slice): void {
  for (const n of waitingWords(run, s.id)) {
    delete n.slice
    delete n.given
    if (n.by === 'planner') n.back = true
    n.text = clean(`${s.title}: ${n.text}`, LIMITS.words)
  }
}

/** Words for the planner cut off a trial or a look at the whole, but not the planner's own turn: it gets them there, or next. */
function wakePlanner(run: SliceRun): void {
  if (run.now?.doing !== 'plan') movePlanner(run)
}

/** Words for a slice's builder come before anything else happens to it. */
function wakeBuilder(run: SliceRun, s: Slice, now: number): void {
  // It may be on the branch already. They wait until that is known, and are for the whole run when it is.
  if (s.landing) return settleLanding(s)
  if (s.state === 'aside') {
    if (s.aside!.back === 'waiting') return goBack(s)
    s.tries = newTries()
  } else if (s.state === 'waiting' || s.state === 'building') return
  // More was asked for than what the person accepted.
  delete s.accepted
  toBuild(run, s, 'words', now)
}

/* ---------- agents that cannot work ---------- */

function hold(run: SliceRun, step: Step, reason: 'limit' | 'network' | 'signin', detail: string, now: number): void {
  const agent = agentOf(run, step.kind)!
  const old = run.holds.find(h => h.agent === agent)
  // Another turn of it ran into the same thing.
  if (old && (old.until === null || old.until > now)) {
    if (reason !== 'signin') return
    old.reason = reason
    old.until = null
    return
  }
  const tries = (old?.tries ?? 0) + 1
  const minutes = LIMITS.holds[Math.min(tries, LIMITS.holds.length) - 1]!
  // A message that names a moment again and again is not believed for ever.
  const least = tries > 2 ? LIMITS.holds[Math.min(tries - 2, LIMITS.holds.length) - 1]! : 1
  const named = reason === 'limit' ? limitEnds(detail, now) : null
  const until = reason === 'signin' ? null : named === null ? now + minutes * MINUTE : Math.max(named, now + least * MINUTE)
  const next = { agent, reason, since: old?.since ?? now, until, tries, detail: clean(detail, DETAIL) }
  if (old) Object.assign(old, next)
  else run.holds.push(next)
  log(run, 'held', now, { slice: step.slice, detail })
}

/** It worked, so nothing holds it any more. */
function release(run: SliceRun, step: Step): void {
  const agent = agentOf(run, step.kind)
  if (run.holds.some(h => h.agent === agent)) run.holds = run.holds.filter(h => h.agent !== agent)
}

/** A turn that brought nothing: again, or somebody has to look. */
function failTurn(run: SliceRun, step: Step, outcome: TurnOutcome, detail: string, now: number): void {
  const s = sliceOf(run, step.slice)
  const begun = !outcome.notStarted
  if (outcome.status === 'stopped') {
    if (!s) {
      if (begun && step.kind === 'plan') run.planner.cut = true
      movePlanner(run)
      return rest(run, 'stopped', now)
    }
    if (begun && step.kind === 'build') s.cut = true
    return setAside(run, s, { reason: 'stopped', back: s.state as Aside['back'] }, now, s.why)
  }
  const why = outcome.status === 'error' ? failureOf(detail) : 'other'
  // A conversation that is full stays so: the next try is the one that begins a new one, which is the last.
  const failed = (tries: number) => why === 'full' ? Math.max(tries + 1, LIMITS.failures - 1) : tries + 1
  if (s) {
    if (begun && step.kind === 'build') s.cut = true
    s.turn++
    delete s.now
    if (why !== 'other' && why !== 'full') {
      // Waiting is no try.
      if (step.kind === 'build') s.tries.turns = Math.max(0, s.tries.turns - 1)
      return hold(run, step, why, detail, now)
    }
    s.tries.agent = failed(s.tries.agent)
    if (s.tries.agent >= LIMITS.failures || (step.kind === 'build' && s.tries.turns >= LIMITS.turns)) {
      setAside(run, s, { reason: 'agent', detail, back: s.state as Aside['back'] }, now, s.why)
    }
    return
  }
  if (begun && step.kind === 'plan') run.planner.cut = true
  movePlanner(run)
  if (why !== 'other' && why !== 'full') return hold(run, step, why, detail, now)
  run.planner.tries = failed(run.planner.tries)
  if (run.planner.tries >= LIMITS.failures) rest(run, 'failed', now, detail)
}

function rest(run: SliceRun, reason: RestReason, now: number, detail?: string): void {
  const text = clean(detail, DETAIL)
  run.rest = { reason, at: now, ...(text ? { detail: text } : {}) }
}

/* ---------- the run ---------- */

/** A draft with a goal starts. False: it is no draft, or has no goal. */
export function startRun(run: SliceRun, now: number): boolean {
  if (run.status !== 'draft' || !run.goal.trim()) return false
  run.startedAt = now
  toRunning(run, now)
  log(run, 'started', now)
  touch(run, now)
  return true
}

function toRunning(run: SliceRun, now: number): void {
  run.status = 'running'
  run.runningSince = now
  delete run.rest
  delete run.resting
  delete run.endedAt
}

/** The clock of the run stops. */
function toRest(run: SliceRun, status: 'waiting' | 'paused' | 'done', now: number): void {
  if (run.runningSince !== undefined) run.activeMs += Math.max(0, now - run.runningSince)
  delete run.runningSince
  delete run.resting
  run.status = status
}

/** Nothing is happening any more; what was cut off goes on from what is there. */
function cutOff(run: SliceRun): void {
  if (run.now) {
    if (run.now.doing === 'plan') run.planner.cut = true
    movePlanner(run)
  }
  for (const s of run.slices) {
    if (!s.now) continue
    if (s.now.doing === 'build') s.cut = true
    delete s.now
    s.turn++
  }
}

/**
 * `running` → `paused`. A part whose agent was at its turn (`now`) is marked `cut`, so that its next turn goes on from what
 * is there; every `now` is cleared. `person` and `stopped` are the person's; `closed` and `gone` the driver's, unless the
 * person had asked for it before (`resting`).
 */
export function pauseRun(run: SliceRun, how: 'person' | 'stopped' | 'closed' | 'gone', now: number): void {
  if (run.status !== 'running') return
  const why = how === 'closed' || how === 'gone' ? run.resting ?? how : how
  cutOff(run)
  toRest(run, 'paused', now)
  rest(run, why, now)
  log(run, why === 'stopped' ? 'stopped' : 'paused', now)
  touch(run, now)
}

/** The person wants it to rest once its agents have ended (`why`), or to go on after all (null). */
export function wishRest(run: SliceRun, why: 'person' | 'stopped' | null, now: number): void {
  if (run.status !== 'running' || (run.resting ?? null) === why) return
  if (why) run.resting = why
  else delete run.resting
  touch(run, now)
}

/**
 * `paused` or `waiting` → `running`: the rest goes, sign-in holds and the planner's failures are forgotten, what a crash
 * left (`now`) is marked `cut`. A slice set aside stays there. False: there is nothing to resume.
 */
export function resumeRun(run: SliceRun, now: number): boolean {
  if (run.status !== 'paused' && run.status !== 'waiting') return false
  // What failed may not be needed any more: then it settles for what it waits for now.
  const failed = run.rest?.reason === 'failed' || run.rest?.reason === 'folder'
  if (run.status === 'waiting' && !failed && !wouldGoOn(run, now)) return false
  cutOff(run)
  run.holds = run.holds.filter(h => h.reason !== 'signin')
  run.planner.tries = 0
  toRunning(run, now)
  // Its last turn was cut off: there is none left to go on with.
  for (const s of run.slices) if (s.state === 'building' && s.why !== 'words' && s.tries.turns >= LIMITS.turns) toBuild(run, s, s.why ?? 'build', now)
  log(run, 'resumed', now)
  touch(run, now)
  return true
}

/** Whether a run that waits has something to do once its rest and its sign-ins are out of the way. */
function wouldGoOn(run: SliceRun, now: number): boolean {
  const { rest: _, ...as } = run
  const asked: SliceRun = { ...as, status: 'running', holds: run.holds.filter(h => h.reason !== 'signin') }
  return !!nextSteps(asked, now).length || wakeAt(asked, now) !== null
}

/**
 * Nothing goes on and nothing waits for time: `done`, or `waiting` with why, the first of: what a step left in `rest`
 * (`failed`, `folder`), `signin`, `plan`, `aside`, `look` (`looksDue`). `done` only when every slice is settled and every
 * check is `passed`, `accepted` or `left-out`. Writes `summary` when there is none.
 */
export function settle(run: SliceRun, now: number): DriveEnd {
  if (run.status === 'done' || run.status === 'waiting' || run.status === 'paused') return run.status
  const left = run.rest
  // The person ended the planner's turn or the last look in its chat: that is a stop of the run.
  if (left?.reason === 'stopped') {
    cutOff(run)
    toRest(run, 'paused', now)
    log(run, 'stopped', now)
    touch(run, now)
    return 'paused'
  }
  if (left) return waitFor(run, left.reason, now, left.detail)
  const signin = signInsNeeded(run)[0]
  if (signin) return waitFor(run, 'signin', now, run.holds.find(h => h.agent === signin)?.detail, signin)
  if (run.plan?.approvedAt === undefined) return waitFor(run, 'plan', now)
  if (run.slices.some(s => !isSettled(s))) return waitFor(run, 'aside', now)
  // Nothing landed, so what was true before still is.
  if (!landedSlices(run).length) for (const c of run.checks) if (c.already && c.state === 'open' && c.command && passed(c.run)) setCheck(c, 'passed', now)
  // Never done with something unproven. Whatever a command can still tell has been tried by now, so the person can settle it.
  if (run.checks.some(c => c.state === 'open' || c.state === 'failed')) return waitFor(run, 'look', now)
  toRest(run, 'done', now)
  delete run.rest
  run.endedAt = now
  if (!run.summary) {
    const text = summaryOf(run)
    if (text) run.summary = text
  }
  log(run, 'done', now)
  touch(run, now)
  return 'done'
}

function waitFor(run: SliceRun, reason: RestReason, now: number, detail?: string, agent?: AgentId): 'waiting' {
  toRest(run, 'waiting', now)
  rest(run, reason, now, detail)
  if (agent) run.rest!.agent = agent
  touch(run, now)
  return 'waiting'
}

/** In the words of the builders, for a run that had no look at the whole. What is not proven stands with the checks. */
function summaryOf(run: SliceRun): string {
  const built = broughtBy(run)
  if (built.length === 1) return clean(built[0]!.did ?? built[0]!.title, DETAIL)
  return clean(built.map(s => `- ${s.title}`).join('\n'), DETAIL)
}

/**
 * What the person does (`RunAction`). False: it does not fit any more (the slice has landed meanwhile, say), and nothing
 * changed. A `waiting` or `done` run that has something to do again is `running` afterwards; a paused one stays paused.
 *
 * - `approve`: building starts; also while the commands are still being tried, which goes on. A command that passes already
 *   proves nothing and is not used (`Check.hollow`). Only the plan the person read (`plan`), when they say which.
 * - `answer`: kept with the questions; the planner gets them next. Before approval only.
 * - `say` with `slice`: a note. In work: its builder gets it before anything else happens to the slice (`why` `words`,
 *   except while its turn goes on: the engine tries to hand it over). Aside: it goes on with new tries. Waiting: it is in
 *   its first prompt. Landed or dropped: words for the whole run. Without `slice`: for the planner.
 * - `again`: goes on at `aside.back` with new tries; `checks`: they run again even on the same content.
 * - `accept`: only what the person sees now (`accepted.what`), and whatever else comes up blocks as before. `checks`: the
 *   commands that fail on it do not stop it; it goes on at `checking`, and is reviewed like any other. `findings`: the serious
 *   ones become `accepted`, and it goes on at `merging`. `empty`: `merged` without a commit. Others: false.
 * - `drop`: `dropped`, whatever it was doing. Checks no other slice builds are `left-out`, the others have the commands back
 *   that its builder replaced.
 * - `undo`: a landed slice is taken out again. `force`: without proof, which `try` brings afterwards. `keep`: not after all.
 * - `dismiss`: the finding blocks no more; a slice set aside only for findings goes on to `merging` when none is left.
 * - `command`: yes: the proposals replace the check's or the setup command (`planned` keeps the first one) and it is
 *   checked again. No: they go, and its builder is told to make the planned one pass.
 * - `look`: yes: `passed`, or `accepted` when its command failed. No: `failed` with `said`, and a new slice
 *   (`from: 'person'`) for that check is due. A command that says otherwise proves nothing (`Check.hollow`).
 * - `leave`: what reviewers still see may stay (`leftAt`). `hint`: the person's answer to a suggested rule. Nothing goes on
 *   because of either.
 * - `edit`: before approval anything, afterwards what has not started. References to what was removed go too.
 * - `settings`: for the next turns. `now`: every hold is over, and what failed (`folder`, `failed`) is tried again.
 */
export function act(run: SliceRun, action: RunAction, now: number): boolean {
  const read = readAction(action)
  return !!read && takeAction(run, read, now)
}

/**
 * An action as somebody sent it, which may be any JSON value: only its known fields, each of its type. Null: it is none.
 * Whether it fits the run, and how long its texts may be, is looked at where it is used.
 */
function readAction(value: unknown): RunAction | null {
  if (!isObject(value)) return null
  const text = (v: unknown) => typeof v === 'string' ? v : null
  const flag = (v: unknown) => typeof v === 'boolean' ? v : null
  const files = () => listOf(value.attachments).map(attachmentOf).filter(a => a !== null).slice(0, ATTACHMENTS)
  const slice = text(value.slice)
  switch (value.kind) {
    case 'approve': return value.plan === undefined ? { kind: 'approve' } : typeof value.plan === 'number' ? { kind: 'approve', plan: value.plan } : null
    case 'now': case 'leave': return { kind: value.kind }
    case 'answer': return isObject(value.answers) ? { kind: 'answer', answers: value.answers as Record<string, string> } : null
    case 'say': {
      const id = line(value.id, 100)
      // Words for a slice that cannot be read must not go to the whole run instead.
      if (!id || (value.slice !== undefined && slice === null) || (value.text !== undefined && text(value.text) === null)) return null
      return { kind: 'say', id, text: str(value.text), attachments: files(), ...(slice !== null ? { slice } : {}) }
    }
    case 'again': case 'accept': case 'keep': return slice === null ? null : { kind: value.kind, slice }
    case 'undo': return slice === null ? null : { kind: 'undo', slice, ...(value.force === true ? { force: true } : {}) }
    case 'drop': return Array.isArray(value.slices) ? { kind: 'drop', slices: textsOf(value.slices) } : null
    case 'dismiss': {
      const finding = text(value.finding)
      return slice === null || finding === null ? null : { kind: 'dismiss', slice, finding }
    }
    case 'command': {
      const ok = flag(value.ok)
      return slice === null || ok === null ? null : { kind: 'command', slice, ok }
    }
    case 'look': {
      const [check, ok] = [text(value.check), flag(value.ok)]
      return check === null || ok === null ? null : { kind: 'look', check, ok, text: str(value.text), ...(files().length ? { attachments: files() } : {}) }
    }
    case 'mend': return { kind: 'mend', title: str(value.title) }
    case 'hint': {
      const [id, ok] = [text(value.id), flag(value.ok)]
      return id === null || ok === null ? null : { kind: 'hint', id, ok }
    }
    case 'settings': return isObject(value.patch) ? { kind: 'settings', patch: value.patch } : null
    case 'edit': {
      const edit = readEdit(value.edit)
      return edit && { kind: 'edit', edit }
    }
    default: return null
  }
}

const textsOf = (v: unknown[]) => v.filter(x => typeof x === 'string')

/** As `readAction`: a field of the wrong type makes it no edit, for half of one is not what the person did. */
function readEdit(e: unknown): PlanEdit | null {
  if (!isObject(e)) return null
  const fits = (key: string, ...types: ('string' | 'null' | 'list' | 'none')[]) => {
    const v = e[key]
    const type = v === undefined ? 'none' : v === null ? 'null' : Array.isArray(v) ? v.every(x => typeof x === 'string') ? 'list' : '' : typeof v
    return (types as string[]).includes(type)
  }
  const id = fits('id', 'string')
  const more = fits('brings', 'string', 'none') && fits('checks', 'list', 'none') && fits('after', 'list', 'none')
  const ok = {
    title: () => fits('title', 'string'),
    check: () => id && fits('text', 'string', 'none') && fits('command', 'string', 'null', 'none'),
    'add-check': () => id && fits('text', 'string') && fits('command', 'string', 'null'),
    'remove-check': () => id,
    slice: () => id && fits('title', 'string', 'none') && fits('brief', 'string', 'none') && more,
    'add-slice': () => id && fits('title', 'string') && fits('brief', 'string') && more,
    'remove-slice': () => id,
    'move-slice': () => id && typeof e.to === 'number' && Number.isFinite(e.to),
    project: () => fits('setup', 'string', 'null', 'none') && fits('commands', 'list', 'none'),
  } satisfies Record<PlanEdit['what'], () => boolean>
  const what = str(e.what)
  return Object.hasOwn(ok, what) && ok[what as PlanEdit['what']]() ? e as unknown as PlanEdit : null
}

function takeAction(run: SliceRun, action: RunAction, now: number): boolean {
  if (run.status === 'draft' && action.kind !== 'settings' && !(action.kind === 'edit' && action.edit.what === 'title')) return false
  if (!does(run, action, now)) return false
  // The whole is only looked at while nothing else is due.
  if (run.now?.doing === 'last' && run.slices.some(s => !isSettled(s) || s.undo && !s.undo.problem)) movePlanner(run)
  goOnAfter(run, action, now)
  touch(run, now)
  return true
}

/** These do not ask for what failed to be tried again. */
const QUIET: readonly RunAction['kind'][] = ['edit', 'settings', 'dismiss', 'look', 'keep']

/** These only note what the person thinks of what is there: a run that rests or is done stays as it is. */
const NOTES: readonly RunAction['kind'][] = ['leave', 'hint']

/** A run that waits, or was done, goes on when there is something to do again; else it says what it waits for now. */
function goOnAfter(run: SliceRun, action: RunAction, now: number): void {
  if (NOTES.includes(action.kind)) return
  if (run.status !== 'waiting' && run.status !== 'done') {
    // A step left word that the run has to rest, and what the person did comes before that.
    if (run.status === 'running' && run.rest && !QUIET.includes(action.kind)) clearRest(run)
    return
  }
  if (run.rest && (run.rest.reason === 'failed' || run.rest.reason === 'folder') && QUIET.includes(action.kind)) return
  const before = { status: run.status, rest: run.rest, endedAt: run.endedAt }
  clearRest(run)
  toRunning(run, now)
  if (nextSteps(run, now).length || wakeAt(run, now) !== null) return void delete run.summary
  // Something may wait for the person now: a sign-in, a check, a slice nobody can begin.
  const over = !signInsNeeded(run).length && run.slices.every(isSettled) && run.checks.every(c => c.state !== 'open' && c.state !== 'failed')
  if (before.status === 'done' && over) {
    run.status = 'done'
    delete run.runningSince
    if (before.endedAt !== undefined) run.endedAt = before.endedAt
    return
  }
  settle(run, now)
  if (before.rest && run.rest?.reason === before.rest.reason) run.rest.at = before.rest.at
}

function clearRest(run: SliceRun): void {
  if (run.rest?.reason === 'failed') run.planner.tries = 0
  delete run.rest
}

function does(run: SliceRun, a: RunAction, now: number): boolean {
  const s = 'slice' in a ? sliceOf(run, a.slice) : undefined
  switch (a.kind) {
    case 'approve': return (a.plan === undefined || a.plan === run.plan?.at) && approve(run, now)
    case 'answer': return answer(run, a.answers)
    case 'say': return say(run, a, now)
    case 'again': {
      if (s?.state !== 'aside') return false
      again(run, s, now)
      return true
    }
    case 'accept': return !!s && accept(run, s, now)
    case 'drop': return drop(run, a.slices, now)
    case 'undo': {
      if (!s || !hasLanded(s) || !s.landed || (s.undo && !s.undo.problem)) return false
      // Commands that failed without it count only when the person sees them now, and takes it out all the same.
      const { at } = s.landed
      if (!a.force || s.undo?.problem?.reason !== 'checks') s.runs = s.runs.filter(r => r.at <= at)
      s.undo = { at: now, ...(a.force ? { force: true } : {}) }
      s.turn++
      return true
    }
    case 'keep': {
      // It is being taken off the branch this moment.
      if (!s?.undo || s.now?.doing === 'land') return false
      delete s.undo
      delete s.now
      s.turn++
      return true
    }
    case 'dismiss': return !!s && dismiss(s, a.finding)
    case 'command': return !!s && answerCommand(run, s, a.ok, now)
    case 'look': return look(run, a, now)
    case 'mend': return mend(run, a.title, now)
    case 'leave': {
      if (!findingsLeft(run).length) return false
      // The reviews carry the clock of where the run is driven, which may be ahead of the person's.
      run.leftAt = Math.max(now, ...run.slices.flatMap(s => s.reviews.map(r => r.at)))
      return true
    }
    case 'hint': {
      const hint = run.hints?.find(h => h.id === a.id)
      if (!hint || hint.answer) return false
      hint.answer = a.ok ? 'yes' : 'no'
      return true
    }
    case 'edit': return edit(run, a.edit, now)
    case 'settings': return changeSettings(run, a.patch)
    case 'now': {
      // Nor for a folder or a planner that failed (`goOnAfter`).
      const failed = run.status === 'waiting' && (run.rest?.reason === 'folder' || run.rest?.reason === 'failed')
      if (!run.holds.length && !failed) return false
      run.holds = []
      return true
    }
    default: return false
  }
}

/** Building starts. What the trial has found so far is final, and one that is going on goes on. */
function approve(run: SliceRun, now: number): boolean {
  if (!run.plan || run.plan.approvedAt !== undefined || (!isBuilt(run) && run.slices.every(s => s.state === 'dropped'))) return false
  if (planning(run)) movePlanner(run)
  if (!isBuilt(run)) {
    settleCommands(run, now)
    for (const c of run.checks) if (!c.already && c.state === 'open' && c.run?.command === c.command && passed(c.run)) makeHollow(c)
  }
  run.plan.approvedAt = now
  delete run.plan.changed
  log(run, 'approved', now)
  return true
}

/** A project command that fails without the run's doing blocks nothing. */
function settleCommands(run: SliceRun, now: number): void {
  for (const p of run.project) if (p.state === 'untried' && p.run?.command === p.command && !passed(p.run)) p.state = 'broken'
  for (const c of run.checks) if (c.already && c.command && c.run?.command === c.command && !passed(c.run)) wasNotTrue(run, c, now)
  refreshChecks(run, now)
}

/** What was to be true already is not: it has to be made true like the rest, by the last slice when none names it. */
function wasNotTrue(run: SliceRun, c: Check, now: number): void {
  if (buildersOf(run, c).every(isSettled)) {
    const last = run.slices.findLast(s => s.state === 'waiting')
    if (!last) return setCheck(c, 'failed', now)
    last.checks.push(c.id)
  }
  delete c.already
}

/** What a trial says once building goes on: there is no planner to correct it any more. */
function takeTrial(run: SliceRun, result: CommandRun, now: number): void {
  for (const p of run.project) {
    if (p.command !== result.command || p.state !== 'untried') continue
    p.run = { ...result }
    p.state = passed(result) ? 'works' : 'broken'
  }
  for (const c of run.checks.filter(x => x.command === result.command && x.state === 'open')) {
    if (nobodyBuilds(run, c)) {
      c.run = { ...result }
      setCheck(c, passed(result) ? 'passed' : 'failed', now)
    } else if (c.already) {
      c.run = { ...result }
      if (!passed(result)) wasNotTrue(run, c, now)
    } else if (notBegunOn(run, c)) {
      if (passed(result)) makeHollow(c)
      else c.run = { ...result }
    }
  }
}

/** Nothing of the plan is left to try or to correct: it stands, and is approved when nobody wants to be asked. */
function conclude(run: SliceRun, now: number): void {
  if (!run.plan || isBuilt(run) || planReason(run) || tryDue(run)) return
  settleCommands(run, now)
  if (!asksFirst(run)) approve(run, now)
}

function answer(run: SliceRun, answers: Record<string, string>): boolean {
  if (!run.plan || run.plan.approvedAt !== undefined) return false
  const given = run.plan.questions.filter(q => Object.hasOwn(answers, q.id) && clean(answers[q.id], LIMITS.words))
  if (!given.length) return false
  for (const q of given) q.answer = clean(answers[q.id], LIMITS.words)
  if (planReason(run) === 'answers') wakePlanner(run)
  return true
}

function say(run: SliceRun, a: Extract<RunAction, { kind: 'say' }>, now: number): boolean {
  const attachments = a.attachments ?? []
  const text = clean(a.text, LIMITS.words)
  // An id that is there already: the same words came twice.
  if ((!text && !attachments.length) || run.notes.some(n => n.id === a.id)) return false
  const s = sliceOf(run, a.slice)
  if (a.slice !== undefined && !s) return false
  const note = { id: a.id, by: 'person', attachments } as const
  if (s && !isSettled(s) && !s.leave) {
    addNote(run, { ...note, text, slice: s.id }, now)
    wakeBuilder(run, s, now)
  } else {
    addNote(run, { ...note, text: s ? `${s.title}: ${text}` : text }, now)
    wakePlanner(run)
  }
  log(run, 'said', now, { slice: s?.id })
  return true
}

function again(run: SliceRun, s: Slice, now: number): void {
  const { reason } = s.aside!
  // The same content gets another chance: a result that counted against it is forgotten.
  if (reason === 'checks') s.runs = s.runs.filter(passed)
  goBack(s)
  log(run, 'again', now, { slice: s.id })
}

function accept(run: SliceRun, s: Slice, now: number): boolean {
  const reason = s.aside?.reason
  if (reason !== 'checks' && reason !== 'findings' && reason !== 'empty') return false
  s.tries = newTries()
  log(run, 'accepted', now, { slice: s.id })
  if (reason === 'checks') {
    // What they let pass before still holds.
    const what = [...acceptedCommands(s), ...failing(run, s).map(r => r.command)]
    s.accepted = { at: now, reason, what: [...new Set(what)] }
    move(s, 'checking')
  } else if (reason === 'findings') {
    const left = serious(s)
    for (const f of left) f.state = 'accepted'
    // The findings say it themselves, so commands that were accepted before are not forgotten for them.
    if (s.accepted?.reason !== 'checks') s.accepted = { at: now, reason, what: left.map(f => f.id) }
    move(s, 'merging')
  } else {
    s.accepted = { at: now, reason, what: [] }
    finish(run, s, now)
  }
  return true
}

/** Commands that fail on exactly what the slice holds now. */
const failing = (run: SliceRun, s: Slice): CommandRun[] => provenBy(run, s).map(c => resultOf(s, c)).filter(r => r !== undefined).filter(r => !passed(r))
/** Commands that may fail on it, on the person's word. */
const acceptedCommands = (s: Slice): string[] => s.accepted?.reason === 'checks' ? s.accepted.what : []

function drop(run: SliceRun, ids: string[], now: number): boolean {
  const going = run.slices.filter(s => ids.includes(s.id) && !isSettled(s) && !(s.leave && s.state === 'merging'))
  for (const s of going) {
    if (!s.landing) leaveOut(run, s, now)
    else {
      // Its commit may be on the branch already: then it is taken out again (`applyLanded`).
      s.leave = true
      settleLanding(s)
    }
  }
  if (going.length) refreshChecks(run, now)
  if (going.length) conclude(run, now)
  return !!going.length
}

function leaveOut(run: SliceRun, s: Slice, now: number): void {
  move(s, 'dropped')
  takeBackCommands(run, s, now)
  s.endedAt = now
  log(run, 'dropped', now, { slice: s.id })
}

function dismiss(s: Slice, id: string): boolean {
  const review = s.reviews.find(r => r.findings.some(f => f.id === id && (f.state === 'open' || f.state === 'disputed')))
  const f = review?.findings.find(x => x.id === id)
  if (!review || !f || s.state === 'dropped') return false
  f.state = 'dismissed'
  f.by = 'person'
  const heavy = review.findings.filter(x => x.severity === 'serious')
  // A review that found nothing else does not count.
  if (f.severity === 'serious' && heavy.every(x => x.state === 'dismissed')) s.tries.reviews = Math.max(0, s.tries.reviews - 1)
  // Nothing is left to fix, unless its builder is at it already.
  const fixes = s.state === 'aside' ? s.aside!.reason === 'findings' : s.state === 'building' && s.why === 'findings' && !s.now && !s.cut
  if (fixes && reviewed(s)) {
    if (s.state === 'aside') s.tries = newTries()
    move(s, 'merging')
  }
  return true
}

function answerCommand(run: SliceRun, s: Slice, ok: boolean, now: number): boolean {
  if (s.aside?.reason !== 'command' || !s.proposals?.length) return false
  if (ok) for (const p of s.proposals) useCommand(run, s, p, true, now)
  // The prompt of its builder's next turn says that the person wants the planned one (`refused`).
  log(run, 'command', now, { slice: s.id, n: ok ? 1 : 0 })
  if (ok) move(s, 'checking')
  else toBuild(run, s, 'checks', now)
  return true
}

/** Somebody can say now whether it is true. */
export function canLook(run: SliceRun, c: Check): boolean {
  if (run.plan?.approvedAt === undefined || c.state === 'left-out') return false
  const builders = buildersOf(run, c)
  return c.already ? run.slices.every(isSettled) : !!builders.length && builders.every(s => s.state === 'merged')
}

/** What only the person can settle now: no command can tell, or its command failed and nobody is at work on it. */
export function looksDue(run: SliceRun): Check[] {
  return run.checks.filter(c => canLook(run, c) && (c.state === 'failed' || (c.state === 'open' && (!c.command || setupFailed(run)))))
}

/** A sentence as a title: cut between two words. */
const short = (text: string, max: number): string => { const t = line(text, 1e6); return t.length > max ? `${t.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : t }

function look(run: SliceRun, { check: id, ok, text, attachments }: Extract<RunAction, { kind: 'look' }>, now: number): boolean {
  const c = checkOf(run, id)
  if (!c || !canLook(run, c) || (!ok && run.slices.length >= LIMITS.slicesEver)) return false
  const ran = c.command && c.run?.command === c.command ? c.run : undefined
  if (ok) setCheck(c, ran && !passed(ran) ? 'accepted' : 'passed', now)
  else {
    setCheck(c, 'failed', now)
    const said = clean(text, LIMITS.words)
    if (said) c.said = said
    else delete c.said
    const how = ran && `The command ${JSON.stringify(ran.command)} ${passed(ran) ? 'passes all the same' : 'fails'}.${ran.output ? ` The end of its output:\n${ran.output.slice(-2000)}` : ''}`
    const slice = newSlice({
      id: makeId(`fix-${c.id}`, run.slices.map(s => s.id), 's'), title: short(c.text, LIMITS.title), checks: [c.id], after: [], from: 'person',
      brief: clean([
        ...(said
          ? ['The person looked at the result and wants something changed. Do all that they say:', said, `It is about this, which is not true for them yet: "${c.text}"`]
          : [`The person looked at the result, and this is not true yet: "${c.text}"`, 'Find out what is missing, and change it.']), how,
      ].filter(Boolean).join('\n'), LIMITS.brief),
    })
    delete c.already
    // It would pass for a slice that changes nothing.
    if (passed(ran)) makeHollow(c)
    run.slices.push(slice)
    // A picture of what is wrong goes to whoever puts it right.
    if (attachments?.length) addNote(run, { id: freshNote(run), by: 'person', text: said, attachments, slice: slice.id }, now)
  }
  log(run, 'looked', now, { n: ok ? 1 : 0, detail: c.text })
  return true
}

/** One slice for all that was left: its builder and its reviewer get the findings as they were written (`mends`). */
function mend(run: SliceRun, name: string, now: number): boolean {
  const left = mendable(run)
  if (!left.length) return false
  const titles = left.map(l => line(l.finding.title, LIMITS.finding))
  run.slices.push(newSlice({
    id: makeId('mend', run.slices.map(s => s.id), 's'), title: short(line(name, LIMITS.finding) || titles[0]!, LIMITS.title), checks: [], after: [], from: 'person',
    mends: left.map(l => ({ slice: l.slice, finding: l.finding.id })),
    brief: clean(['The person wants these put right, which reviewers still see in what has landed:', ...titles.map(t => `- ${t}`)].join('\n'), LIMITS.brief),
  }))
  log(run, 'changed', now, { n: 1 })
  return true
}

function changeSettings(run: SliceRun, patch: Extract<RunAction, { kind: 'settings' }>['patch']): boolean {
  const builder = choiceOf(patch.builder)
  const reviewer = choiceOf(patch.reviewer)
  const planner = choiceOf(patch.planner)
  const any = !!builder || !!reviewer || !!planner || patch.planner === null || Number.isFinite(patch.atOnce)
  if (builder) run.settings.builder = builder
  if (reviewer) run.settings.reviewer = reviewer
  if (planner || patch.planner === null) run.settings.planner = planner
  if (Number.isFinite(patch.atOnce)) run.settings.atOnce = settingsOf({ atOnce: patch.atOnce }).atOnce
  return any
}

/* ---------- the plan by hand ---------- */

function edit(run: SliceRun, e: PlanEdit, now: number): boolean {
  if (e.what === 'title') {
    const title = line(e.title, LIMITS.title)
    if (!title) return false
    run.title = title
    return true
  }
  if (!run.plan || !changePlan(run, e)) return false
  refreshChecks(run, now)
  // Whatever the planner or the trial is at stands on another plan now.
  if (run.now) movePlanner(run)
  waitForTrial(run)
  conclude(run, now)
  log(run, 'changed', now)
  return true
}

/** The plan says something else now, whatever a builder or a trial had to do with the old one. */
function newCommand(c: Check, command: string | null): void {
  c.command = command
  delete c.planned
  delete c.hollow
  delete c.run
}

/** The person took it out: the planner is told, so that it does not come back by itself. */
function noteRemoved(run: SliceRun, what: string): void {
  run.plan!.removed = [...(run.plan!.removed ?? []).filter(x => x !== what), what].slice(-REMOVED)
}

const notStarted = (s: Slice | undefined): s is Slice => s?.state === 'waiting'

const knownChecks = (run: SliceRun, ids: string[]) => [...new Set(ids)].filter(id => checkOf(run, id))
const knownSlices = (run: SliceRun, ids: string[], but: string) => [...new Set(ids)].filter(id => id !== but && sliceOf(run, id))

function changePlan(run: SliceRun, e: PlanEdit): boolean {
  const built = isBuilt(run)
  switch (e.what) {
    case 'check': {
      const c = checkOf(run, e.id)
      const text = e.text === undefined ? undefined : line(e.text, LIMITS.checkText)
      const command = e.command?.trim() ? commandOf(e.command) : null
      if (!c || !canChangeCheck(run, c) || text === '' || (e.command?.trim() && !command)) return false
      if (text) c.text = text
      if (e.command !== undefined && command !== c.command) newCommand(c, command)
      return true
    }
    case 'add-check': {
      const text = line(e.text, LIMITS.checkText)
      const command = e.command?.trim() ? commandOf(e.command) : null
      // The last slice that has not started makes it true, until the person says another one.
      const last = run.slices.findLast(notStarted)
      if (!freeId(e.id) || checkOf(run, e.id) || !text || (e.command?.trim() && !command) || run.checks.length >= CHECKS_EVER || !last) return false
      run.checks.push({ id: e.id, text, command, state: 'open' })
      last.checks.push(e.id)
      return true
    }
    case 'remove-check': {
      const c = checkOf(run, e.id)
      if (!c || !canChangeCheck(run, c)) return false
      noteRemoved(run, c.text)
      run.checks = run.checks.filter(x => x.id !== e.id)
      unname(run, [e.id])
      return true
    }
    case 'slice': {
      const s = sliceOf(run, e.id)
      const title = e.title === undefined ? undefined : line(e.title, LIMITS.title)
      if (!notStarted(s) || title === '') return false
      const after = e.after && knownSlices(run, e.after, s.id)
      if (after && circle(run, s.id, after)) return false
      if (title) s.title = title
      const brings = line(e.brings, LIMITS.brings)
      if (brings) s.brings = brings
      else if (e.brings !== undefined) delete s.brings
      if (e.brief !== undefined) s.brief = clean(e.brief, LIMITS.brief)
      if (e.checks) s.checks = knownChecks(run, e.checks)
      if (after) s.after = after
      restartOpening(s)
      return true
    }
    case 'add-slice': {
      const title = line(e.title, LIMITS.title)
      if (!freeId(e.id) || sliceOf(run, e.id) || !title || run.slices.length >= (built ? LIMITS.slicesEver : LIMITS.slices)) return false
      run.slices.push(newSlice({
        id: e.id, title, brings: line(e.brings, LIMITS.brings), brief: clean(e.brief, LIMITS.brief), checks: knownChecks(run, e.checks ?? []), after: knownSlices(run, e.after ?? [], e.id),
        ...(built ? { from: 'person' } : {}),
      }))
      return true
    }
    case 'remove-slice': {
      const s = sliceOf(run, e.id)
      if (!notStarted(s)) return false
      noteRemoved(run, s.title)
      removeSlice(run, e.id)
      // The person took it out, with what they had said to it.
      run.notes = run.notes.filter(n => n.slice !== e.id || n.taken !== undefined)
      for (const n of run.notes) if (n.slice === e.id) delete n.slice
      return true
    }
    case 'move-slice': {
      const from = run.slices.findIndex(s => s.id === e.id)
      if (!notStarted(run.slices[from]) || !Number.isFinite(e.to)) return false
      const [s] = run.slices.splice(from, 1)
      run.slices.splice(Math.max(0, Math.min(run.slices.length, Math.round(e.to))), 0, s!)
      return true
    }
    case 'project': {
      const setup = e.setup?.trim() ? commandOf(e.setup) : null
      const commands = e.commands?.filter(c => c.trim())
      if ((e.setup?.trim() && !setup) || commands?.some(c => !commandOf(c)) || (commands && commands.length > LIMITS.project)) return false
      if (e.setup !== undefined && setup !== run.setup) newSetup(run, setup)
      if (commands) run.project = projectOf(commands).map(p => run.project.find(x => x.command === p.command) ?? p)
      return true
    }
    default: return false
  }
}

/** Another way to get a copy ready: whatever ran on one before says nothing, as long as nothing is built. */
function newSetup(run: SliceRun, setup: string | null): void {
  run.setup = setup
  delete run.setupRun
  if (isBuilt(run)) return
  for (const p of run.project) untry(p)
  for (const c of run.checks) delete c.run
}

function circle(run: SliceRun, id: string, after: string[]): boolean {
  const seen = new Set<string>()
  const reaches = (at: string): boolean => {
    if (at === id) return true
    if (seen.has(at)) return false
    seen.add(at)
    return !!sliceOf(run, at)?.after.some(reaches)
  }
  return after.some(reaches)
}

/** Its copy is being made for a slice that has changed meanwhile, and may have to wait again. */
function restartOpening(s: Slice): void {
  if (!s.now) return
  delete s.now
  s.turn++
}

/** One whose checks have a new command is not opened before that was tried. */
function waitForTrial(run: SliceRun): void {
  for (const s of run.slices) if (notStarted(s) && triesFirst(run, s)) restartOpening(s)
}

/** No slice is to make them true any more. */
function unname(run: SliceRun, ids: string[]): void {
  for (const s of run.slices) if (s.checks.some(c => ids.includes(c))) s.checks = s.checks.filter(c => !ids.includes(c))
}

function removeSlice(run: SliceRun, id: string): void {
  run.slices = run.slices.filter(s => s.id !== id)
  for (const s of run.slices) if (s.after.includes(id)) s.after = s.after.filter(a => a !== id)
}

/* ---------- steps ---------- */

/** The engine starts a step: says what is happening (`now`), counts a builder's turn, notes when a slice started. */
export function begin(run: SliceRun, step: Step, now: number): void {
  if (!isCurrent(run, step)) return
  mark(run, step, { doing: DOING[step.kind] }, now)
  const s = sliceOf(run, step.slice)
  if (step.kind === 'plan' || step.kind === 'build') giveAll(run, step)
  if (!s) return
  // The reviewer may write in the copy, and nobody after it may find that.
  if (step.kind === 'review' && s.change) s.restore = s.change.commit
  // A command that did not come to an end says little about the content: it gets another chance.
  if (step.kind === 'check' || step.kind === 'merge') s.runs = s.runs.filter(r => !r.stopped)
  if (step.kind === 'open' || step.kind === 'build') s.startedAt ??= now
  if (step.kind === 'build') s.tries.turns++
}

const DOING: Record<Step['kind'], Now['doing']> = {
  start: 'open', branch: 'open', plan: 'plan', try: 'setup', open: 'open', build: 'build', check: 'merge', review: 'review', merge: 'merge', undo: 'undo', last: 'last', close: 'close',
}

/** What is happening within a step (`Now`), for the person. Null: nothing. */
export function mark(run: SliceRun, step: Step, what: Omit<Now, 'at'> | null, now: number): void {
  // Tidying up is nothing to watch, and must not hide what the planner does.
  if (step.kind === 'close' || !isCurrent(run, step)) return
  const part = step.slice === undefined ? run : sliceOf(run, step.slice)!
  const detail = clean(what?.detail, DETAIL)
  if (what) part.now = { doing: what.doing, at: now, ...(detail ? { detail } : {}) }
  else delete part.now
  touch(run, now)
}

/** `start`, `branch`: where slices land. */
export function applyTarget(run: SliceRun, target: { branch: string; start: string }, now: number): void {
  run.target = { branch: target.branch, start: target.start }
  delete run.now
  touch(run, now)
}

/** A copy was made or is gone (null). */
export function applyFolder(run: SliceRun, place: string, folder: Folder | null, now: number): void {
  const read = folderOf(folder)
  if (read) run.folders[place] = read
  else delete run.folders[place]
  // Whatever a reviewer had left is gone with the old copy.
  const s = sliceOf(run, place)
  if (s) delete s.restore
  // The planner has its copy: its turn begins.
  if (read && place === PLAN && run.now?.doing === 'open' && planReason(run)) run.now = { doing: 'plan', at: now }
  touch(run, now)
}

/** The copy is as it was before a reviewer worked in it (`Slice.restore`). */
export function applyRestored(run: SliceRun, slice: string, now: number): void {
  const s = sliceOf(run, slice)
  if (!s?.restore) return
  delete s.restore
  touch(run, now)
}

/** How the setup command went: `run.setupRun` for `try`, `slice.setup` for a slice. */
export function applySetup(run: SliceRun, step: Step, result: CommandRun, now: number): void {
  const read = commandRunOf(result)
  if (!read || !isCurrent(run, step)) return
  const s = sliceOf(run, step.slice)
  if (s) s.setup = read
  else if (step.kind === 'try') run.setupRun = read
  touch(run, now)
}

/**
 * One command's result: `slice.runs` for `check` and `merge`, the project's or a check's for `try`. While building goes on,
 * a trial settles it at once: a project command `works` or is `broken`; a check nobody has begun on whose command passes
 * loses it (`hollow`); one nobody builds any more is `passed` or `failed`; an `already` one that fails has to be built, or is
 * `failed` when no slice is left for it.
 */
export function applyCommand(run: SliceRun, step: Step, result: CommandRun, now: number): void {
  const read = commandRunOf(result)
  if (!read || !isCurrent(run, step)) return
  if (step.kind === 'try' && isBuilt(run)) takeTrial(run, read, now)
  else if (step.kind === 'try') {
    const project = run.project.find(p => p.command === read.command)
    if (project) project.run = { ...read }
    if (project && passed(read)) project.state = 'works'
    for (const c of run.checks) if (c.command === read.command) c.run = { ...read }
  } else if (step.kind === 'check' || step.kind === 'merge') {
    keepRun(run, sliceOf(run, step.slice)!, read)
  } else return
  touch(run, now)
}

/** The newest run of each command there still is. */
function keepRun(run: SliceRun, s: Slice, result: CommandRun): void {
  const known = (command: string) => run.project.some(p => p.command === command) || run.checks.some(c => c.command === command)
  s.runs = [...s.runs.filter(r => r.command !== result.command && known(r.command)), result]
}

/** `try` is over. With nothing for the planner to correct, or no corrections left, project commands that fail become
 * `broken`, and a run that does not ask first is approved. */
export function applyTried(run: SliceRun, step: Step, now: number): void {
  if (!isCurrent(run, step)) return
  movePlanner(run)
  log(run, 'tried', now)
  conclude(run, now)
  touch(run, now)
}

/** `open` is over: its builder starts. A setup command that failed is in its first prompt, and is not tried again. */
export function applyOpened(run: SliceRun, step: Step, now: number): void {
  if (!isCurrent(run, step)) return
  const s = sliceOf(run, step.slice)!
  if (s.state === 'waiting') {
    toBuild(run, s, 'build', now)
    log(run, 'opened', now, { slice: s.id })
  } else {
    // Its copy was lost, and it goes on where it was.
    s.turn++
    delete s.now
  }
  touch(run, now)
}

/**
 * A turn of an agent came back. `attempt` is 0 for the step's first turn. With `repair` the engine sends that text in the
 * same conversation and applies the answer with `attempt + 1`; it comes at most `LIMITS.repairs` times. `pictures`: paths the
 * engine fetches (`Driver.picture`, `applyPicture`).
 *
 * `error`: a limit, the network or a sign-in puts the agent on hold (`run.holds`) and the step stays due; anything else is
 * tried again, `LIMITS.failures` in a row, then the slice is set aside (`agent`) or the run rests (`failed`). `stopped`: the
 * person ended the turn in its chat: aside (`stopped`), or the run rests.
 *
 * - `plan`: the plan, or its change. Notes and answers it got are `taken`. New commands are tried again before approval.
 *   After approval: added and changed slices are due; a new command, and a check that was changed or dropped, needs a new
 *   approval unless `mode` is `auto`.
 * - `build`: `did`, `message`, proposals (used at once in `auto`, else aside `command`), answers to findings. A question:
 *   aside `question`. Words that came meanwhile: `building` again (`words`). Else `checking`.
 * - `review`: nothing serious open: `merging`. Else `building` (`findings`), or aside after `LIMITS.reviewRounds`.
 * - `last`: more slices (`from: 'last'`), at most `LIMITS.lastSlices`, or the summary. Rules it suggests are kept (`hints`).
 */
export function applyTurn(run: SliceRun, step: Step, outcome: TurnOutcome, attempt: number, now: number): { repair?: string; pictures?: string[] } {
  if (!isCurrent(run, step) || !agentOf(run, step.kind)) return {}
  const result = takeTurn(run, step, outcome, attempt, now)
  touch(run, now)
  return result
}

function takeTurn(run: SliceRun, step: Step, outcome: TurnOutcome, attempt: number, now: number): { repair?: string; pictures?: string[] } {
  if (outcome.status !== 'done') {
    failTurn(run, step, outcome, outcome.error || outcome.text, now)
    return {}
  }
  release(run, step)
  /** What the reply says; else it is sent back, or counts as a failure of the agent. */
  const read = <T>(reply: { ok: true; value: T } | { ok: false; why: string }, use: (value: T) => void): { repair?: string } => {
    if (reply.ok) {
      use(reply.value)
      return {}
    }
    if (attempt < LIMITS.repairs) return { repair: repairText(step.kind, reply.why) }
    failTurn(run, step, outcome, reply.why, now)
    return {}
  }
  const s = sliceOf(run, step.slice)
  switch (step.kind) {
    case 'plan': return isBuilt(run)
      ? read(readChange(outcome.text, run), r => takeChange(run, r, now))
      : read(readPlan(outcome.text, run), r => takePlan(run, step, r, now))
    case 'review': return read(readReview(outcome.text, run, s!), r => takeReview(run, s!, r, now))
    case 'last': return read(readLast(outcome.text, run), r => takeLast(run, r, now))
    default: {
      const reply = readBuild(outcome.text, run, s!)
      takeBuild(run, s!, reply, now)
      return { pictures: reply.pictures }
    }
  }
}

/** The planner has answered: what it had in its prompt is done with. */
function plannerDone(run: SliceRun, now: number): void {
  takeWords(run, undefined, now)
  if (run.plan) takeAnswers(run.plan)
  run.planner.tries = 0
  delete run.planner.cut
  movePlanner(run)
}

const planned = (c: PlannedCheck): Check => ({ id: c.id, text: c.text, command: c.command, ...(c.already ? { already: true } : {}), state: 'open' })

/** The checks and slices of a plan, as they are before something changes them. */
type Parts = Pick<SliceRun, 'checks' | 'slices'>
const partsOf = (run: SliceRun): Parts => ({ checks: run.checks.map(c => ({ ...c })), slices: run.slices.map(s => ({ ...s })) })

/** What of a new plan the person has not read: nothing marks a first one, one that is new throughout, or what the planner corrected by itself. */
function newsOf(run: SliceRun, was: Parts): Plan['changed'] {
  const checks = run.checks.filter(c => !was.checks.some(o => o.id === c.id && o.text === c.text && o.command === c.command)).map(c => c.id)
  // A plan of an older build does not say what its slices bring.
  const slices = run.slices.filter(s => !was.slices.some(o => o.id === s.id && o.title === s.title && o.brief === s.brief && (!o.brings || o.brings === s.brings))).map(s => s.id)
  const n = checks.length + slices.length
  return n && n < run.checks.length + run.slices.length ? { checks, slices } : undefined
}

function takePlan(run: SliceRun, step: Step, r: PlanReply, now: number): void {
  const old = run.plan
  const was = partsOf(run)
  plannerDone(run, now)
  // The title it had stands, unless the person asked for something.
  if (!run.title || step.why === 'words') run.title = r.title || run.title
  // What ran on the same kind of copy does not run again.
  const ran = r.setup === run.setup ? [...run.project, ...run.checks].map(x => x.run).filter(x => x !== undefined) : []
  if (r.setup !== run.setup) newSetup(run, r.setup)
  const runOf = (command: string | null) => { const found = ran.find(x => x.command === command); return found ? { run: { ...found } } : {} }
  run.project = projectOf(r.project).map(p => { const had = runOf(p.command); return { ...p, ...had, state: had.run && passed(had.run) ? 'works' : 'untried' } })
  run.checks = r.checks.map(c => ({ ...planned(c), ...runOf(c.command) }))
  const gone = run.slices.filter(s => !r.slices.some(x => x.id === s.id))
  for (const s of gone) wordsToRun(run, s)
  for (const n of run.notes) if (gone.some(s => s.id === n.slice)) delete n.slice
  run.slices = r.slices.map(newSlice)
  run.plan = { at: now, said: r.said, questions: askedNow(r.questions, old?.questions ?? []), corrections: (old?.corrections ?? 0) + (step.why === 'correct' ? 1 : 0), ...(old?.removed ? { removed: old.removed } : {}), ...(old?.settled ? { settled: old.settled } : {}) }
  const changed = step.why === 'correct' ? old?.changed : old && newsOf(run, was)
  if (changed) run.plan.changed = changed
  const answer = r.answer ?? r.said
  if (old && step.why !== 'correct' && answer) addNote(run, { id: freshNote(run), by: 'planner', text: answer }, now)
  refreshChecks(run, now)
  log(run, !old ? 'planned' : step.why === 'correct' ? 'corrected' : 'changed', now, { n: run.slices.length })
  conclude(run, now)
}

/** What the person agreed to has changed, or an agent brings new commands: they are asked again, except where nothing asks. */
function askAgain(run: SliceRun, was: Parts): void {
  if (run.settings.mode === 'auto' || !run.plan) return
  delete run.plan.approvedAt
  const changed = newsOf(run, was)
  if (changed) run.plan.changed = changed
  for (const s of run.slices) {
    if (!s.now || s.landing || s.now.doing === 'build' || s.now.doing === 'review' || s.now.doing === 'land') continue
    delete s.now
    s.turn++
  }
}

function addParts(run: SliceRun, checks: PlannedCheck[], slices: PlannedSlice[], from: 'last' | 'person'): void {
  run.checks.push(...checks.map(planned))
  run.slices.push(...slices.map(s => newSlice({ ...s, from })))
}

function takeChange(run: SliceRun, r: ChangeReply, now: number): void {
  const was = partsOf(run)
  plannerDone(run, now)
  let agreed = !r.checks.add.some(c => c.command)
  for (const change of r.checks.change) {
    const c = checkOf(run, change.id)
    if (!c) continue
    if (change.text && change.text !== c.text) {
      c.text = change.text
      agreed = false
    }
    if (change.command === undefined || change.command === c.command) continue
    newCommand(c, change.command)
    agreed = false
  }
  addParts(run, r.checks.add, r.slices.add, 'person')
  for (const change of r.slices.change) {
    const s = sliceOf(run, change.id)
    if (!notStarted(s)) continue
    if (change.title) s.title = change.title
    if (change.brings) s.brings = change.brings
    if (change.brief) s.brief = change.brief
    if (change.checks) s.checks = [...change.checks]
    if (change.after) s.after = [...change.after]
    restartOpening(s)
  }
  for (const id of r.slices.drop) {
    const s = sliceOf(run, id)
    if (!notStarted(s)) continue
    wordsToRun(run, s)
    leaveOut(run, s, now)
  }
  // They stay in sight as left out: the person agreed to them once.
  for (const id of r.checks.drop) {
    const c = checkOf(run, id)
    if (c && c.state !== 'left-out') agreed = false
    if (c) delete c.already
  }
  unname(run, r.checks.drop)
  breakCircles(run.slices)
  refreshChecks(run, now)
  if (r.said) addNote(run, { id: freshNote(run), by: 'planner', text: r.said }, now)
  for (const t of r.tell) {
    const s = sliceOf(run, t.slice)
    if (!s || isSettled(s)) continue
    addNote(run, { id: freshNote(run), by: 'planner', text: t.words, slice: s.id }, now)
    wakeBuilder(run, s, now)
  }
  waitForTrial(run)
  if (!agreed) askAgain(run, was)
  const n = r.slices.add.length + r.slices.change.length + r.slices.drop.length + r.checks.change.length + r.checks.drop.length
  if (n) log(run, 'changed', now, { n })
}

/** What a picture is called once it was fetched. */
const nameOf = (path: string): string => line(path.replaceAll('\\', '/').split('/').pop(), 300)

function takeBuild(run: SliceRun, s: Slice, r: BuildReply, now: number): void {
  takeWords(run, s.id, now)
  s.tries.agent = 0
  delete s.cut
  // Bringing two sides together does not change what the slice is about.
  const { did, message } = s
  if (r.did && !(did && s.why === 'conflict')) s.did = r.did
  if (r.message && !(message && s.why === 'conflict')) s.message = r.message
  // A picture made anew takes the place of the one an earlier turn left under its name.
  const names = r.pictures.map(nameOf)
  if (names.length) s.pictures = s.pictures.filter(p => !names.includes(p.name))
  for (const a of r.findings) {
    const f = openFindings(s).find(x => x.id === a.id)
    if (!f) continue
    if (a.test) f.test = a.test
    if (a.answer) f.answer = a.answer
    if (a.disputed) f.state = 'disputed'
  }
  log(run, 'built', now, { slice: s.id })
  // The person said something while it was at work: that comes first, also before a question.
  if (waitingWords(run, s.id).length) return toBuild(run, s, 'words', now)
  // Without an answer it goes on by itself then, which is what `words` says when there are none.
  if (r.ask) return setAside(run, s, { reason: 'question', detail: r.ask, back: 'building' }, now, 'words')
  if (r.proposals.length && run.settings.mode !== 'auto') {
    setAside(run, s, { reason: 'command', back: 'checking' }, now)
    s.proposals = r.proposals.map(p => ({ ...p }))
    return
  }
  for (const p of r.proposals) useCommand(run, s, p, false, now)
  if (r.proposals.length) log(run, 'command', now, { slice: s.id, n: 1 })
  move(s, 'checking')
}

const same = (a: string | undefined, b: string | undefined) => (a ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === (b ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

function takeReview(run: SliceRun, s: Slice, r: ReviewReply, now: number): void {
  const all = s.reviews.flatMap(x => x.findings)
  for (const e of r.earlier) {
    const f = all.find(x => x.id === e.id)
    // What the person settled stays settled.
    if (!f || f.state === 'dismissed' || f.state === 'accepted') continue
    f.state = e.state
    if (e.state === 'dismissed') f.by = 'reviewer'
    if (e.state === 'open' && e.why && !f.detail.includes(e.why)) f.detail = clean(`${f.detail}\n\n${e.why}`, LIMITS.finding)
    if (e.state === 'dismissed' && e.why) f.answer ??= clean(e.why, LIMITS.said)
  }
  const settled = all.filter(f => f.state === 'dismissed' || f.state === 'accepted')
  const ids = all.map(f => f.id)
  const findings = r.findings.map((f): Finding => {
    const id = `f${ids.length + 1}`
    ids.push(id)
    // The same thing once more, although it was settled.
    const before = settled.find(d => same(d.title, f.title) && same(d.file, f.file))
    return { ...f, id, state: before?.state ?? 'open', ...(before?.by ? { by: before.by } : {}) }
  })
  s.reviews.push({ id: `r${s.reviews.length + 1}`, at: now, tree: s.change?.tree ?? '', onto: s.change?.onto ?? '', said: r.said, findings })
  delete s.joined
  s.tries.agent = 0
  for (const w of s.swapped ?? []) w.judged = true
  const left = serious(s)
  log(run, 'reviewed', now, { slice: s.id, n: left.length })
  if (!left.length) {
    s.tries.reviews = 0
    return move(s, 'merging')
  }
  s.tries.reviews++
  if (s.tries.reviews >= LIMITS.reviewRounds) setAside(run, s, { reason: 'findings', back: 'building' }, now, 'findings')
  else toBuild(run, s, 'findings', now)
}

function takeLast(run: SliceRun, r: LastReply, now: number): void {
  const was = partsOf(run)
  const rounds = (run.last?.rounds ?? 0) + 1
  run.last = { rounds, at: now, landed: landedSlices(run).length, said: r.said }
  if (r.said) run.summary = r.said
  for (const { text, why } of r.rules ?? []) {
    const hints = run.hints ?? []
    if (hints.length >= HINTS || [...hints.map(h => h.text), ...(run.refused ?? [])].some(x => same(x, text))) continue
    run.hints = [...hints, { id: makeId('', hints.map(h => h.id), 'h'), text, ...(why ? { why } : {}) }]
  }
  addParts(run, r.checks, r.slices, 'last')
  run.planner.tries = 0
  movePlanner(run)
  refreshChecks(run, now)
  if (r.checks.some(c => c.command)) askAgain(run, was)
  log(run, 'last', now, { n: r.slices.length })
}

export function applyPicture(run: SliceRun, step: Step, picture: Attachment, now: number): void {
  // It comes after the turn it belongs to, so the slice has moved on already.
  const s = sliceOf(run, step.slice)
  const read = attachmentOf(picture)
  if (!s || !read || step.kind !== 'build' || s.state === 'dropped' || step.turn > s.turn) return
  s.pictures = [...s.pictures.filter(p => p.id !== read.id), read].slice(-LIMITS.pictures)
  touch(run, now)
}

/** A turn that is going on took the person's words (`Driver.steer`): the note needs no turn of its own any more. */
export function applyHandedOver(run: SliceRun, note: string, now: number): void {
  const n = run.notes.find(x => x.id === note)
  if (!n || n.taken !== undefined) return
  take(n, now)
  touch(run, now)
}

/**
 * `check` or `merge`: the copy's content is gathered. True: go on with the commands.
 * A conflict: `building` (`conflict`), or aside. Nothing changed (`empty`): true when every check of its own has a command
 * that did not come from its builder unseen (they decide), else its builder is asked once more, then aside (`empty`).
 */
export function applyGathered(run: SliceRun, step: Step, gathered: Gathered, now: number): boolean {
  if (!isCurrent(run, step)) return false
  const s = sliceOf(run, step.slice)!
  // First it has to be known whether what was sealed before is on the branch (`applyLanded`).
  if (s.landing) return false
  const goOn = takeContent(run, s, gathered, now)
  touch(run, now)
  return goOn
}

function takeContent(run: SliceRun, s: Slice, gathered: Gathered, now: number): boolean {
  if (gathered.how === 'conflict') {
    s.conflict = filesOf(gathered.files)
    s.tries.conflicts++
    log(run, 'conflict', now, { slice: s.id, n: s.conflict.length })
    if (s.tries.conflicts > LIMITS.conflicts) setAside(run, s, { reason: 'conflict', files: s.conflict, back: 'building' }, now, 'conflict')
    else toBuild(run, s, 'conflict', now)
    return false
  }
  if (s.conflict) s.joined = filesOf([...new Set([...s.joined ?? [], ...s.conflict])])
  delete s.conflict
  const { how } = gathered
  const first = !s.change
  const change = changeOf(how === 'change' ? gathered.change : { commit: gathered.commit, tree: gathered.tree, onto: '', shown: gathered.commit, files: [], left: gathered.left })
  if (change) s.change = change
  if (how === 'change') return true
  // Nothing to build can be right when commands prove all it was to make true. No reviewer will see them.
  const own = run.checks.filter(c => s.checks.includes(c.id))
  if (own.length && own.every(c => c.command) && !unjudged(s)) return true
  // Some agents only talk in their first turn. Told so, they build it, or say why there is nothing to build.
  if (first) {
    delete s.did
    delete s.message
    toBuild(run, s, 'build', now)
  }
  else setAside(run, s, { reason: 'empty', detail: s.did, files: gathered.left, back: 'building' }, now, 'build')
  return false
}

/**
 * `check` or `merge`: every command that is due has a result on this content. True, for `merge` only: seal it and land it.
 * Passed, or let pass by the person (`accepted.what`): `reviewing` after `check` (`merging` when a review of exactly this
 * change passed already, `merged` when nothing had changed). Failed: `building` (`checks`), or aside after `LIMITS.checkTries` in a row.
 */
export function applyProven(run: SliceRun, step: Step, now: number): boolean {
  if (!isCurrent(run, step)) return false
  const s = sliceOf(run, step.slice)!
  const lands = takeProof(run, s, step, now)
  touch(run, now)
  return lands
}

function takeProof(run: SliceRun, s: Slice, step: Step, now: number): boolean {
  // The plan changed under it: something has not run yet, so the step is done again.
  if (!s.change || commandsDue(run, step).length) {
    delete s.now
    return false
  }
  const may = acceptedCommands(s)
  const failed = failing(run, s).filter(r => !may.includes(r.command))
  const nothing = !s.change.files.length
  if (failed.length) {
    s.tries.checks++
    log(run, 'failed', now, { slice: s.id, n: failed.length })
    if (s.tries.checks >= LIMITS.checkTries) setAside(run, s, { reason: 'checks', back: 'checking' }, now)
    else toBuild(run, s, 'checks', now)
    return false
  }
  s.tries.checks = 0
  if (!failing(run, s).length) log(run, 'passed', now, { slice: s.id, n: provenBy(run, s).length })
  if (nothing) {
    finish(run, s, now)
    return false
  }
  if (step.kind === 'merge') return true
  move(s, reviewed(s) ? 'merging' : 'reviewing')
  return false
}

/** Nobody knows whether it passes on what is there now. */
function untry(p: ProjectCheck): void {
  p.state = 'untried'
  delete p.run
}

/** It is on the branch, or there was nothing to bring there: what was due with it is settled with the runs that prove it. */
function finish(run: SliceRun, s: Slice, now: number): void {
  const may = acceptedCommands(s)
  for (const c of checksDue(run, s)) {
    // Proven after this one was sealed, while nobody knew yet whether it had landed: so on content without it.
    if (s.change?.files.length && c.state === 'passed' && c.command && passed(c.run) && !resultOf(s, c.command)) reopen(c, now)
    if (!c.command) {
      // The person said no to it, and this slice was to change that: they look again.
      if (c.state === 'failed') setCheck(c, 'open', now)
      continue
    }
    const result = resultOf(s, c.command)
    if (result) c.run = { ...result }
    if (passed(result)) setCheck(c, 'passed', now)
    else if (result ? may.includes(c.command) : s.accepted?.reason === 'empty' && s.checks.includes(c.id)) setCheck(c, 'accepted', now)
  }
  for (const p of run.project) {
    const result = resultOf(s, p.command)
    if (!result || p.state !== 'works') continue
    p.run = { ...result }
    if (!passed(result)) p.state = 'broken'
  }
  move(s, 'merged')
  s.endedAt = now
  for (const key of ['landing', 'leave', 'conflict', 'joined', 'cut', 'swapped'] as const) delete s[key]
  // What was missing to get a copy ready may be there now.
  if (setupFailed(run) && needsSetup(s.change?.files.map(f => f.path) ?? [])) delete run.setupRun
  wordsToRun(run, s)
  log(run, 'landed', now, { slice: s.id, n: s.change?.files.length ?? 0 })
}

/** `merge`: the commit that is about to land. The engine saves the record for real before it lands it. */
export function applySealed(run: SliceRun, step: Step, landing: { commit: string; onto: string }, now: number): void {
  if (!isCurrent(run, step)) return
  sliceOf(run, step.slice)!.landing = { commit: landing.commit, onto: landing.onto }
  touch(run, now)
}

/**
 * `merge`: how landing went. Landed: `merged`, and the checks due with it are `passed` (or `accepted`) with the run that
 * proves them. Moved: again, at most `LIMITS.moved` times. The person's files are in the way: aside (`yours`).
 */
export function applyLanded(run: SliceRun, step: Step, landed: Landed, now: number): void {
  if (!isCurrent(run, step)) return
  const s = sliceOf(run, step.slice)!
  const { landing, leave } = s
  if (landed.how === 'landed') {
    if (!landing) return
    const { commit } = landing
    const files = s.change?.files ?? []
    s.landed = { commit, at: now, files: files.length, added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0) }
    finish(run, s, now)
    // The person had left it out before anybody knew that it was there.
    if (leave) s.undo = { at: now }
    return touch(run, now)
  }
  delete s.landing
  delete s.leave
  if (landed.how === 'moved') s.tries.moved++
  if (leave) {
    leaveOut(run, s, now)
    refreshChecks(run, now)
  }
  // Words that came while it was about to land go to its builder now.
  else if (waitingWords(run, s.id).length) wakeBuilder(run, s, now)
  else if (landed.how === 'yours') setAside(run, s, { reason: 'yours', files: landed.files, back: 'merging' }, now)
  else if (s.tries.moved > LIMITS.moved) setAside(run, s, { reason: 'folder', detail: 'The branch moved on each time this was about to land.', back: 'merging' }, now)
  else move(s, 'merging')
  touch(run, now)
}

/**
 * `undo`: how it went. `landed`: `dropped` with `landed.undone`, its checks `open` or `left-out`. By `force` nothing was
 * proven without it: every check a command had proven is `open` and every project command `untried`, until `try` says how
 * they do, except those the person was shown as failing (`accepted`, `broken`). Else it stays in, and
 * `undo.problem` says why.
 */
export function applyUndone(run: SliceRun, step: Step,
  result: { how: 'landed'; commit: string } | { how: 'conflict' | 'yours'; files: string[] } | { how: 'checks'; failed: CommandRun[] },
  now: number): void {
  const s = sliceOf(run, step.slice)
  // It is off the branch, whatever the person did in that moment.
  if (!s?.landed || !hasLanded(s) || (result.how !== 'landed' && !isCurrent(run, step))) return
  if (result.how === 'landed') takeOut(run, s, result.commit, now)
  else {
    s.turn++
    delete s.now
    const undo = s.undo!
    if (result.how === 'checks') {
      const failed = result.failed.map(commandRunOf).filter(r => r !== null)
      // Kept for when it is taken out all the same.
      for (const r of failed) keepRun(run, s, r)
      undo.problem = { reason: 'checks', detail: clean(failed.map(r => r.command).join('\n'), DETAIL) }
    } else undo.problem = { reason: result.how, files: filesOf(result.files) }
  }
  touch(run, now)
}

function takeOut(run: SliceRun, s: Slice, commit: string, now: number): void {
  const landed = s.landed!
  const force = !!s.undo?.force
  // Commands the person saw failing without it. They took it out all the same, so these are settled.
  const broken = new Map(force ? s.runs.filter(r => !passed(r) && r.at > landed.at).map(r => [r.command, r]) : [])
  if (run.last && landed.at <= run.last.at) run.last.landed = Math.max(0, run.last.landed - 1)
  landed.undone = { commit, at: now }
  move(s, 'dropped')
  delete s.undo
  // Nothing is left to do for one that was only there to put something in it right, unless the person said more about it.
  for (const m of run.slices) {
    if (isSettled(m) || m.landing || m.checks.length || !mendsNothing(run, m) || run.notes.some(n => n.slice === m.id && n.by === 'person')) continue
    wordsToRun(run, m)
    leaveOut(run, m, now)
  }
  refreshChecks(run, now)
  for (const c of run.checks) {
    if (c.state === 'left-out') continue
    const result = c.command ? broken.get(c.command) : undefined
    if (result && c.state === 'passed') {
      c.run = { ...result }
      setCheck(c, 'accepted', now)
    // Without `force` all that still has to hold was proven without it.
    } else if ((force && c.state === 'passed' && passed(c.run)) || !holdsWithout(run, c, s)) reopen(c, now)
  }
  if (force) {
    for (const p of run.project) {
      if (p.state !== 'works') continue
      const result = broken.get(p.command)
      if (!result) untry(p)
      else {
        p.state = 'broken'
        p.run = { ...result }
      }
    }
  }
  log(run, 'undone', now, { slice: s.id })
}

/** The disk or Git refused an operation of the step (its sentence): aside (`folder`), `undo.problem`, or the run rests. */
export function applyTrouble(run: SliceRun, step: Step, detail: string, now: number): void {
  if (!isCurrent(run, step)) return
  const s = sliceOf(run, step.slice)
  if (step.kind === 'close') {
    // Nobody needs it: what is left of it goes when the run is tidied (`tidy`).
    delete run.folders[step.place!]
  } else if (!s) {
    movePlanner(run)
    rest(run, 'folder', now, detail)
  } else if (step.kind === 'undo') {
    s.turn++
    delete s.now
    const text = clean(detail, DETAIL)
    s.undo!.problem = { reason: 'folder', ...(text ? { detail: text } : {}) }
  } else {
    setAside(run, s, { reason: 'folder', detail, back: s.state as Aside['back'] }, now, s.why)
  }
  touch(run, now)
}
