/**
 * What a run asks the person, one question at a time, and whom the words are for that they type under it. The page is a
 * list and one box: the box shows the first of these questions, and its count leads to the others. Codes, never sentences
 * (`words.ts` says them), and never a change of the record. The desktop's box and the phone's are the same.
 */

import type { Attachment } from '../types/chat.ts'
import type { PlanQuestion, RestReason, RunAction, Slice, SliceRun } from '../types/slices.ts'
import { canLook } from './apply.ts'
import { LIMITS } from './contract.ts'
import { planReason } from './next.ts'
import { asksFirst, checkOf, findingsLeft, hasLanded, isBuilt, isSettled, mendable, openFindings, sliceOf } from './record.ts'
import { changedAnswers, checkTrouble, isReworking, landedOn, needsOf, projectTroubles, stageOf, talkOf, wholeOf, type Button, type ButtonLabel, type Do, type Need } from './view.ts'

/** Whom typed words are for. */
export type Typed =
  /** The whole run: its planner. `about`: the slice that is open, which its words are about. */
  | { to: 'run'; about?: string }
  /** The builder of this slice. */
  | { to: 'slice'; slice: string }
  /** They say what is wrong with this check. */
  | { to: 'wrong'; check: string }
  /** They are the person's own answer to a question of the planner. */
  | { to: 'pick'; question: string }
  /** They are the rule, in the person's words. */
  | { to: 'rule'; hint: string }

export type Asked =
  /** The person said that something is wrong with `text`, which counted as true: with what? */
  | { code: 'wrong'; text: string }
  | { code: 'paused'; by: Extract<RestReason, 'person' | 'stopped' | 'closed' | 'gone'> }
  /** Something of the run waits for the person. `problems`, `reviews`: what its reviewer still sees, after how many looks. */
  | { code: 'need'; need: Need; problems: number; reviews: number }
  /** The planner had to assume something: `question.assumed`, which the plan stands on. `picked`: what the person has chosen since. */
  | { code: 'pick'; question: PlanQuestion; options: string[]; picked: string | null }
  /** `said`: the planner's words. `troubles`: commands of the plan that do not work as they should. */
  | { code: 'plan'; said: string; troubles: number }
  /** The person has answered something else than the plan stands on. */
  | { code: 'replan' }
  /** Nothing is left in the plan that could be built. */
  | { code: 'empty' }
  /** `slice`: the one all of them are in. */
  | { code: 'left'; n: number; slice?: string }
  | { code: 'rule'; text: string; why: string }
  /** `none`: all of it was left out or taken out again. `open`: what nobody proved. `on`: where the work is. */
  | { code: 'done'; said: string; none: boolean; open: number; on: ReturnType<typeof landedOn> }

export interface Question {
  key: string
  what: Asked
  /** The slice it is about: it comes first while that one is open. */
  slice?: string
  /** What can be pressed instead of writing, the best first. That one is the page's filled button, unless it is `plain`. */
  answers: Button[]
  typed: Typed
  pictures: Attachment[]
}

export interface Asking {
  /** The chats (keys of `run.chats`) whose agent waits for an approval or an answer. */
  asking?: readonly string[]
  /** What the person chose for the planner's questions and has not sent yet, by question. */
  picked?: Readonly<Record<string, string>>
  /** The slice that is open beside the page. */
  open?: string | null
  /** A check the person wants to say something is wrong with (`write` with `wrong`). */
  wrong?: string | null
}

const act = (label: ButtonLabel, action: RunAction): Button => ({ label, does: { do: 'act', action } })
const button = (label: ButtonLabel, does: Do): Button => ({ label, does })
const WHOLE: Typed = { to: 'run' }

/** What something that needs the person asks. */
export function askOf(run: SliceRun, need: Need): Question {
  const w = need.what
  const s = sliceOf(run, need.slice)
  // What was only a way to the box is the box itself here.
  const answers = need.buttons.filter(b => b.does.do !== 'write')
  const look = w.code === 'look' || w.code === 'lookAgain' || w.code === 'lookFailed' || w.code === 'lookUntried'
  // Without room for one more slice nothing can be built for it: then the words are for the planner.
  const typed: Typed = look && run.slices.length < LIMITS.slicesEver ? { to: 'wrong', check: need.key.slice('look '.length) }
    : w.code === 'aside' || w.code === 'command' ? { to: 'slice', slice: need.slice! } : WHOLE
  return {
    key: need.key, slice: need.slice, answers, typed, pictures: need.pictures,
    what: { code: 'need', need, problems: s ? openFindings(s, 'serious').length : 0, reviews: s?.reviews.length ?? 0 },
  }
}

/** How many commands of the plan do not do what they are there for. */
export const planTroubles = (run: SliceRun): number =>
  run.checks.filter(c => c.state === 'left-out' || checkTrouble(c)).length + projectTroubles(run).length

function ofPlan(run: SliceRun, picked: Readonly<Record<string, string>>): Question[] {
  const plan = run.plan
  if (!plan || stageOf(run) !== 'plan' || isReworking(run)) return []
  // Nobody is asked: it goes on once its commands were tried.
  if (run.status === 'running' && !asksFirst(run)) return []
  // The planner could not take in yet what the person said: this plan is not what they are asked about.
  const due = planReason(run)
  if (due === 'words' || due === 'answers') return []
  const picks = plan.questions.map((q): Question => {
    const chosen = picked[q.id] ?? q.answer ?? null
    return {
      key: `pick ${q.id}`, answers: [], typed: { to: 'pick', question: q.id }, pictures: [],
      // An answer in the person's own words stands beside the planner's, which does not always say what it assumed.
      what: { code: 'pick', question: q, options: [...new Set([q.assumed, ...q.options, chosen ?? ''])].filter(Boolean), picked: chosen },
    }
  })
  if (!isBuilt(run) && run.slices.every(s => s.state === 'dropped')) return [{ key: 'empty', what: { code: 'empty' }, answers: [{ ...button('newGoal', { do: 'new' }), plain: true }], typed: WHOLE, pictures: [] }]
  const other = changedAnswers(run, picked)
  const answer = talkOf(run, plan.at)?.answer?.text
  return [...picks, other
    ? { key: 'replan', what: { code: 'replan' }, answers: [button('replan', { do: 'answers' })], typed: WHOLE, pictures: [] }
    : { key: 'plan', what: { code: 'plan', said: answer || plan.said, troubles: planTroubles(run) }, answers: [act('build', { kind: 'approve', plan: plan.at })], typed: WHOLE, pictures: [] }]
}

/** Once everything is built and looked at: what may still be put right, and what the reviews can learn from it. */
function ofEnd(run: SliceRun): Question[] {
  if (run.status !== 'done') return []
  const isNew = (slice: string, finding: string) => !!sliceOf(run, slice)?.reviews.some(r => r.at > (run.leftAt ?? 0) && r.findings.some(f => f.id === finding))
  const left = mendable(run).length ? findingsLeft(run) : []
  const hints = (run.hints ?? []).filter(h => !h.answer)
  const [slice, ...others] = [...new Set(left.map(l => l.slice))]
  return [
    ...(left.some(l => isNew(l.slice, l.finding.id))
      ? [{ key: 'left', what: { code: 'left' as const, n: left.length, ...(others.length ? {} : { slice }) }, answers: [button('fixIt', { do: 'mend' }), act('leaveIt', { kind: 'leave' })], typed: WHOLE, pictures: [] }]
      : []),
    ...hints.map((h): Question => ({
      key: `rule ${h.id}`, what: { code: 'rule', text: h.text, why: h.why ?? '' }, typed: { to: 'rule', hint: h.id }, pictures: [],
      answers: [button('always', { do: 'rule', hint: h.id }), act('no', { kind: 'hint', id: h.id, ok: false })],
    })),
  ]
}

const isDone = (run: SliceRun): Question => ({
  key: 'done', typed: WHOLE, pictures: [],
  what: { code: 'done', said: wholeOf(run), none: !run.slices.some(hasLanded), open: run.checks.filter(c => c.state !== 'passed' && c.state !== 'left-out').length, on: landedOn(run) },
  answers: [run.settings.newBranch && run.slices.some(s => hasLanded(s) && s.landed) ? button('pull', { do: 'pull' }) : { ...button('newGoal', { do: 'new' }), plain: true }],
})

function paused(run: SliceRun): Question {
  const by = run.rest?.reason
  return {
    key: 'paused', what: { code: 'paused', by: by === 'stopped' || by === 'closed' || by === 'gone' ? by : 'person' },
    answers: [button('goOn', { do: 'resume' })], typed: WHOLE, pictures: [],
  }
}

/**
 * Everything the person is asked now, the most urgent first. The box shows one of them (`questionAt`). What goes on by
 * itself, and that all is done, is only said when there is nothing to ask.
 */
export function questionsOf(run: SliceRun, { asking = [], picked = {}, open = null, wrong = null }: Asking = {}): Question[] {
  if (run.status === 'draft' || run.archived) return []
  const c = wrong === null ? undefined : checkOf(run, wrong)
  // One thing at a time: they are in the middle of saying it.
  if (c && canLook(run, c)) {
    return [{ key: `wrong ${c.id}`, what: { code: 'wrong', text: c.text }, answers: [{ ...button('forget', { do: 'forget' }), plain: true }], typed: { to: 'wrong', check: c.id }, pictures: [] }]
  }
  const needs = needsOf(run, asking)
  const all = [
    ...(run.status === 'paused' ? [paused(run)] : []),
    ...needs.filter(n => !n.quiet).map(n => askOf(run, n)),
    // At rest the plan is asked about once it goes on.
    ...(run.status === 'paused' ? [] : ofPlan(run, picked)), ...ofEnd(run),
  ]
  if (!all.length) all.push(...(run.status === 'done' ? [isDone(run)] : needs.map(n => askOf(run, n))))
  // Whatever it waits for, there is a way on.
  if (!all.length && run.status === 'waiting') all.push(paused(run))
  const own = open ? all.filter(q => q.slice === open) : []
  if (own.length) return [...own, ...all.filter(q => q.slice !== open)]
  // What is typed is for the slice that is open: what another one asks would take it for its answer. Its row says that it waits.
  return writes(run, open) ? all.filter(q => !q.slice) : all
}

/** Which question the box shows: the one the person went to, else the first. -1: there is none. */
export const questionAt = (questions: readonly Question[], at: string | null): number =>
  questions.length ? Math.max(0, questions.findIndex(q => q.key === at)) : -1

/** The slice that is open takes words: it is built, or will be. */
function writes(run: SliceRun, open: string | null | undefined): Slice | undefined {
  const s = stageOf(run) === 'build' && !run.archived ? sliceOf(run, open ?? undefined) : undefined
  return s && !isSettled(s) ? s : undefined
}

/** Whom the words are for that are typed under `question`, with `open` beside the page. */
export function typedTo(run: SliceRun, question: Question | null | undefined, open: string | null = null): Typed {
  if (question && question.typed.to !== 'run') return question.typed
  const s = writes(run, open)
  if (s) return { to: 'slice', slice: s.id }
  const about = sliceOf(run, open ?? undefined)
  return about ? { to: 'run', about: about.id } : WHOLE
}

/* ---------- the box, with something in it already ---------- */

/** What stands in the box and is not sent yet, from its first letter on. */
export interface Meant {
  /** Whom it is for. */
  typed: Typed
  /** Whom it was for at first. */
  first: Typed
  /** A direct reply stays with the asking builder even if its slice was already selected. */
  reply?: true
  /** Where the page was then: the slice beside it, and the check something is wrong with. */
  open: string | null
  wrong: string | null
}
/** `at`: the question the person went to, or was at when they began to write. */
export interface Place { at?: string | null; open?: string | null; wrong?: string | null }
export interface Box {
  /** What is asked over the words. */
  question: Question | null
  /** Whom they are for. */
  typed: Typed
  /** That has changed since they were begun, or is not whom the question asks for: it has to be said. */
  tell: boolean
}

const alike = (a: Typed, b: Typed) => JSON.stringify(a) === JSON.stringify(b)

/** Whom words are for that were meant for `to`: still that one while it takes them, else the planner, who always does. */
function stillFor(run: SliceRun, questions: readonly Question[], to: Typed): Typed {
  switch (to.to) {
    case 'slice': {
      const s = sliceOf(run, to.slice)
      return s && !isSettled(s) && !s.leave ? to : s ? { to: 'run', about: s.id } : WHOLE
    }
    case 'wrong': {
      const c = checkOf(run, to.check)
      return c && canLook(run, c) && run.slices.length < LIMITS.slicesEver ? to : WHOLE
    }
    case 'pick': case 'rule': return questions.some(q => alike(q.typed, to)) ? to : WHOLE
    default: return to
  }
}

/**
 * What the box shows. Nothing that happens by itself makes words the answer to something else than they were written for
 * (`meant`): they stay with whom they were for, and while somebody is `writing` no other question comes up over them.
 */
export function boxOf(run: SliceRun, questions: readonly Question[], { at = null, open = null }: Place, meant: Meant | null = null, writing = false): Box {
  const there = questions.find(q => q.key === at)
  const next = there ?? questions[0] ?? null
  if (!meant) return { question: next, typed: typedTo(run, next, open), tell: false }
  const typed = stillFor(run, questions, meant.typed)
  const question = there || !writing || alike(typedTo(run, next, open), typed) ? next : null
  return { question, typed, tell: !alike(typed, meant.first) || !alike(typed, typedTo(run, question, open)) }
}

/**
 * Whom the words are meant for: called with their first letter (`was` null), and whenever the page is somewhere else. Only the
 * person takes them along: to the check they want to say something is wrong with, or to the slice they open. An answer stays
 * with its question even then.
 */
export function meantFor(run: SliceRun, questions: readonly Question[], place: Place, was: Meant | null = null): Meant {
  const { open = null, wrong = null } = place
  const to = (typed: Typed): Meant => ({ typed, first: was?.first ?? typed, open, wrong })
  if (!was || (wrong !== null && wrong !== was.wrong)) {
    const box = boxOf(run, questions, place)
    return box.question?.typed.to === 'slice' ? { ...to(box.typed), reply: true } : to(box.typed)
  }
  const typed = stillFor(run, questions, was.typed)
  const free = !was.reply && (typed.to === 'run' || (typed.to === 'slice' && typed.slice === was.open))
  // A slice that is gone from the plan was not shut by the person.
  const went = open !== was.open && (open !== null || !!sliceOf(run, was.open ?? undefined))
  return free && went ? to(typedTo(run, null, open)) : { ...was, open, wrong }
}

/** What sending the words does. Null: they change nothing in the run by themselves (`pick`, `rule`), so the page does it. */
export function actionOf(run: SliceRun, typed: Typed, words: { id: string; text: string; attachments?: Attachment[] }): RunAction | null {
  const { id, text } = words
  const attachments = words.attachments?.length ? { attachments: words.attachments } : {}
  switch (typed.to) {
    case 'slice': return { kind: 'say', id, text, slice: typed.slice, ...attachments }
    case 'wrong': return { kind: 'look', check: typed.check, ok: false, text, ...attachments }
    case 'run': {
      // The planner has to know what was open, for the words rarely say it.
      const about = sliceOf(run, typed.about)
      return { kind: 'say', id, text: about && text ? `${about.title}: ${text}` : text, ...attachments }
    }
    default: return null
  }
}

/** Every answer of the plan as the person has it now, for the action `answer`. */
export const answersOf = (run: SliceRun, picked: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries((run.plan?.questions ?? []).map(q => [q.id, picked[q.id] ?? q.answer ?? q.assumed]))
