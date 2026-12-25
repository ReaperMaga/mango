import type { Orchestration, Phase, PhaseTask, TeamMessage } from '~/types/orchestration'
import { runNote } from '~/utils/runDock'
import { redactCredentials } from '~/utils/runRedaction'
import type { RunLookup } from '~/utils/runWords'
import type { Key, Translate } from '@/i18n/translate'
import { inside } from '@/i18n/ofText'
import { memberName } from './memberName'
import { problemText } from './problem'

/**
 * A run as the person reads it: what Mango itself wrote into the record (why it waits, paused or went on, what is not
 * proven, why a task came back) in their language. The record keeps its English, so this is a copy for the views alone:
 * whatever is sent or saved comes from the record. What the team and the person wrote stays as they wrote it.
 */
export function saidRun(run: Orchestration, t: Translate): Orchestration {
  const say = (text: string) => known(text, t, () => problemText(text, t))
  const out = { ...run }
  if (run.note) out.note = say(run.note)
  if (run.noteCode?.detail) {
    const detail = run.noteCode.detail
    // It stands inside another sentence and may have lost its full stop.
    out.noteCode = { ...run.noteCode, detail: known(`: ${detail}`, t, () => inside(detail, t, redactCredentials)) }
  }
  if (run.tracker?.problem) out.tracker = { ...run.tracker, problem: say(run.tracker.problem) }
  if (run.policy?.dropped) out.policy = { ...run.policy, dropped: say(run.policy.dropped) }
  if (run.outcome?.detail) out.outcome = { ...run.outcome, detail: say(run.outcome.detail) }
  if (run.unattended?.unconfirmed || run.unattended?.waiting) {
    out.unattended = {
      ...run.unattended,
      ...(run.unattended.unconfirmed ? { unconfirmed: say(run.unattended.unconfirmed) } : {}),
      ...(run.unattended.waiting ? { waiting: say(run.unattended.waiting) } : {}),
    }
  }
  if (run.decisions?.length) {
    out.decisions = run.decisions.map(d => ({
      ...d,
      // A teammate's question is its own; the others Mango asks, with what is still open a line each.
      ...(d.kind === 'question' ? {} : { question: say(d.question) }),
      ...(d.answer ? { answer: d.auto ? say(d.answer) : advice(run, d.answer, t) } : {}),
    }))
  }
  if (run.summary) out.summary = signed(run.summary, say)
  if (run.messages?.some(isMangos)) out.messages = run.messages.map(m => (isMangos(m) ? { ...m, text: say(m.text) } : m))
  out.phases = run.phases.map(p => saidPhase(p, t, say))
  return out
}

/** Why it paused or failed, for a row that shows nothing else of the run. */
export const saidNote = (run: Orchestration, t: Translate): string => {
  const words: RunLookup = (key, values, count) => t(key as Key, values, count)
  const named = { ...saidRun({ ...run, phases: [], decisions: [], messages: [] }, t), personas: run.personas.map(p => ({ ...p, name: memberName(p, t) })) }
  return redactCredentials(runNote(named, words) ?? '')
}

/** Mango's own message to the team; the person's never begins like it. */
const isMangos = (m: TeamMessage) => m.text.startsWith('Mango: ')

/** An answer a teammate gave, which Mango put its name before. */
function advice(run: Orchestration, answer: string, t: Translate): string {
  const [, id, text] = /^Advisory response from (\S+): (.*)$/s.exec(answer) ?? []
  return id ? t('m.problemsRun.adviceFrom', { name: run.personas.find(p => p.id === id)?.name || id, text: text! }) : answer
}

function saidPhase(p: Phase, t: Translate, say: (text: string) => string): Phase {
  const out = { ...p }
  if (p.waived) out.waived = say(p.waived)
  // One the person accepted has their own reason.
  if (p.closure?.exception?.startsWith('Mango went on by itself. ')) out.closure = { ...p.closure, exception: say(p.closure.exception) }
  if (p.summary) out.summary = signed(p.summary, say)
  if (p.rounds.some(r => r.fixed)) out.rounds = p.rounds.map(r => (r.fixed ? { ...r, fixed: signed(r.fixed, say) } : r))
  if (p.evidence?.some(e => e.source === 'agent')) out.evidence = p.evidence.map(e => (e.source === 'agent' ? { ...e, summary: signed(e.summary, say) } : e))
  if (p.tasks?.some(x => x.report || x.handoff?.report)) out.tasks = p.tasks.map(x => saidTask(x, say))
  return out
}

function saidTask(task: PhaseTask, say: (text: string) => string): PhaseTask {
  if (!task.report && !task.handoff?.report) return task
  const out = { ...task }
  // Mango writes why a task failed; a finished one's report is the agent's.
  if (task.report) out.report = task.status === 'failed' ? say(task.report) : signed(task.report, say)
  if (task.handoff?.report) out.handoff = { ...task.handoff, report: say(task.handoff.report) }
  return out
}

/** What Mango puts where an agent's reply had no words of its own. */
const WORDLESS = new Set(['Done.', 'Built.', 'Fixed.', 'Unverified'])

/** An agent's report, under a line of Mango's where its work in the background had to be stopped. */
function signed(report: string, say: (text: string) => string): string {
  if (WORDLESS.has(report)) return say(report)
  if (!report.startsWith('Mango: ')) return report
  const end = report.indexOf('\n')
  return end < 0 ? say(report) : say(report.slice(0, end)) + report.slice(end)
}

/** What was said before: a run is read again every few seconds, and most of it is the same. */
const memory = new Map<string, string>()
function known(text: string, t: Translate, say: () => string): string {
  // The text itself says which language `t` speaks, one that changes its language too.
  const key = `${t('m.problemsRun.done')}\n${text}`
  const had = memory.get(key)
  if (had !== undefined) return had
  const said = say()
  if (memory.size > 500) memory.clear()
  memory.set(key, said)
  return said
}
