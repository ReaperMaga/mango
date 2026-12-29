/**
 * What a run says: `view.ts`'s codes as sentences, made from any `t`, for the desktop and the phone. Text somebody else
 * wrote (titles, commands, details) is put in as it is, to be shown as text.
 */

import { AGENTS, type AgentId } from '../types/chat.ts'
import type { Choice, SliceRun } from '../types/slices.ts'
import { timeTexts } from '../utils/timeText.ts'
import { endedOf, type CommandRow, type SliceCheck } from './detail.ts'
import type { Ask, Button, CheckRow, Doing, EventRow, Facts, Headline, Line, Need, SliceRow, Trouble } from './view.ts'

/** Looks a message up by the desktop's key; the count picks the plural. */
export type Lookup = (key: string, values?: Record<string, string | number>, count?: number) => string

export interface WordsOptions {
  t: Lookup
  /** The language tag times are written in. */
  locale: () => string
  /** What a model is called. */
  model: (choice: Choice) => string
}

/** A sentence in parts, so that a command in it can be set as code. */
export type Said = (string | { code: string })[]
export const plain = (said: Said): string => said.map(p => (typeof p === 'string' ? p : p.code)).join('')

/** Facts in a row: a line breaks between two of them, never before the dot and not within a short one. */
const inRow = (facts: string[]): string => facts.filter(Boolean).map(f => (f.length <= 24 ? f.replaceAll(' ', '\u00a0') : f)).join('\u00a0· ')

/** What a gap of a message is filled with while it is split; nothing anybody writes. */
const GAP = '\u0001'

export function sliceWords({ t, locale, model: called }: WordsOptions) {
  const times = timeTexts((key, values) => (typeof values === 'number' ? t(key, { n: values }, values) : t(key, values)), locale)
  const agent = (id: AgentId) => AGENTS[id]?.name ?? id
  /** Who a choice is, in a sentence. "Default" would say nothing there: its agent does. */
  const model = (c: Choice) => (c.model === 'default' ? agent(c.agent) : called(c))
  const counted = (key: string, n: number, values: Record<string, string | number> = {}) => t(key, { ...values, n }, n)

  /** How long, calm enough to stand in a row: seconds only in the first minute. */
  function span(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000))
    if (s < 60) return t('common.time.s', { n: s })
    const m = Math.floor(s / 60)
    return m < 60 ? t('common.time.m', { n: m }) : t('common.time.hm', { h: Math.floor(m / 60), m: m % 60 })
  }
  function ago(at: number, now: number): string {
    const ms = now - at
    if (ms < 45_000) return t('common.time.justNow')
    return ms < 86_400_000 ? t('slices.ago', { time: span(Math.max(ms, 60_000)) }) : times.longAgo(at, now)
  }

  /** A moment ahead: the time, with the day when it is not today. */
  function until(at: number, now: number): string {
    const d = new Date(at)
    const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
    return times.sameDay(at, now) ? time : `${d.toLocaleDateString(locale(), { weekday: 'short' })} ${time}`
  }

  /** A message whose `key` value is a command. */
  function withCode(key: string, value: string, values: Record<string, string | number> = {}, count?: number): Said {
    const [before = '', after = ''] = t(key, { ...values, command: GAP }, count).split(GAP)
    return [before, { code: value }, after].filter(p => p !== '')
  }

  /** At most two files by name. */
  function files(list: readonly string[]): string {
    const named = list.slice(0, 2).map(f => f.split('/').pop() || f).join(', ')
    return list.length > 2 ? counted('slices.need.files', list.length - 2, { files: named }) : named
  }

  function facts(f: Facts): string {
    return inRow([counted('slices.fact.landed', f.slices, { landed: f.landed }), f.checks ? t('slices.fact.proven', { proven: f.proven, n: f.checks }) : '', span(f.ms)])
  }

  /** Where it all goes and who reads it, before the person agrees to the plan. */
  const terms = (run: Pick<SliceRun, 'settings' | 'target'>, ...more: string[]): string => inRow([
    t('slices.setup.into', { branch: run.settings.newBranch ?? run.target?.branch ?? '' }),
    t('slices.setup.reviewer', { model: model(run.settings.reviewer) }),
    counted('slices.setup.atOnce', run.settings.atOnce), ...more,
  ])

  function does(d: Doing, now: number): Said {
    switch (d.code) {
      case 'command': return withCode('slices.doing.command', d.command)
      case 'fixFindings': return [counted('slices.doing.fixFindings', d.n)]
      case 'held': return [t('slices.doing.held', { agent: agent(d.agent) })]
      case 'stuck': return [t(`slices.stuck.${d.reason}`)]
      case 'behind': return [t('slices.doing.behind', { title: d.title })]
      case 'after': return [t('slices.doing.after', { titles: d.titles.join(', ') })]
      case 'landed': return [d.accepted ? t('slices.doing.accepted') : counted('slices.doing.landed', d.files, { ago: ago(d.at, now) })]
      case 'undone': return [t('slices.doing.undone', { ago: ago(d.at, now) })]
      default: return [t(`slices.doing.${d.code}`)]
    }
  }
  /** What is going on with a slice, with its time. */
  const row = (r: SliceRow, now: number): Said => [...does(r.does, now), ...(r.since ? [` · ${span(now - r.since)}`] : [])]

  /** How it went stands alone, or goes on after its command. */
  const begin = (said: string): string => said.charAt(0).toLocaleUpperCase(locale()) + said.slice(1)

  /** What stands behind a check. `long`: with its command, where the page is about the proof. */
  function proof(c: CheckRow, now: number, long = false): Said {
    const p = c.proof
    const after = (command: string, said: string): Said => (long ? [{ code: command }, ` · ${said}`] : [begin(said)])
    switch (p.code) {
      case 'passed': return after(p.command, t(p.second ? 'slices.proof.second' : 'slices.proof.passed', { ago: ago(p.at, now) }))
      case 'failed': return after(p.command, p.at === undefined ? t('slices.proof.failed') : t('slices.side.failed', { ago: ago(p.at, now) }))
      case 'wrong': return [p.said ? t('slices.proof.wrong', { said: p.said }) : t('slices.proof.wrongBare')]
      default: return [t(`slices.proof.${p.code}`)]
    }
  }

  /** How a command's last run went: "Failed 3m ago, on an earlier version". */
  function result({ run, old, broken }: Pick<CommandRow, 'run' | 'old' | 'broken'>, now: number): string {
    if (!run) return begin(t('slices.side.notRun'))
    const ended = endedOf(run)
    const key = ended === 'passed' ? run.second ? 'slices.proof.second' : 'slices.proof.passed' : `slices.side.${ended}`
    return begin([t(key, { ago: ago(run.at, now) }), old ? t('slices.side.old') : '', broken ? t('slices.side.broken') : ''].filter(Boolean).join(', '))
  }

  /** How a check stands for one slice. */
  function checked(c: SliceCheck, now: number): string {
    switch (c.state) {
      case 'passed': case 'failed': return c.run ? result(c, now) : begin(t('slices.proof.failed'))
      case 'wrong': return c.said ? t('slices.proof.wrong', { said: c.said }) : t('slices.proof.wrongBare')
      case 'later': return t('slices.side.later', { titles: c.with.join(', ') })
      default: return t(`slices.proof.${c.state}`)
    }
  }

  const trouble = (code: Trouble): string => t(`slices.trouble.${code}`)
  /** Why a check has no command any more. */
  const hollow = (command: string): Said => withCode('slices.side.hollow', command)

  function headline(h: Headline): Said {
    if (h.code === 'trying') return h.command ? withCode('slices.head.tryingOne', h.command) : [t('slices.head.trying')]
    return [t(`slices.head.${h.code === 'paused' ? h.by : h.code}`)]
  }

  /** A run in a few words, for where it is one of many. */
  function line({ says: l }: Line, now: number): string {
    switch (l.code) {
      case 'needs': return l.n > 1 ? `${t('slices.needsYou')} · ${l.n}` : t('slices.needsYou')
      case 'working': return t('slices.line.working', { landed: l.landed, n: l.slices })
      case 'held': return l.agent ? t('slices.doing.held', { agent: agent(l.agent) }) : t('slices.head.held')
      case 'done': case 'doneOpen': return `${t(`slices.line.${l.code}`)} · ${ago(l.at, now)}`
      case 'draft': case 'pausing': case 'paused': case 'stopped': case 'last': return t(`slices.line.${l.code}`)
      default: return t(`slices.head.${l.code}`)
    }
  }

  /** What happened, in a sentence: Mango's own words. What somebody else said about it is `detail`. */
  function need(n: Need, now: number): { said: Said; detail?: string } {
    const w = n.what
    switch (w.code) {
      case 'asks': return { said: [t(`slices.need.${({ planner: 'asksPlanner', builder: 'asksBuilder', reviewer: 'asksReviewer', last: 'asksLast' } as const)[w.who]}`)] }
      case 'failed': case 'folder': return { said: [t(`slices.need.${w.code}`)], detail: w.detail }
      case 'signin': return { said: [t('slices.need.signin', { agent: agent(w.agent) })] }
      case 'hold': return { said: [[t(`slices.need.${w.reason}`, { agent: agent(w.agent) }), w.until ? t('slices.need.until', { time: until(w.until, now) }) : ''].filter(Boolean).join(' ')] }
      case 'look': case 'lookAgain': return { said: [t(`slices.need.${w.code}`, { branch: w.branch })] }
      case 'lookFailed': case 'lookUntried': return { said: withCode(`slices.need.${w.code}`, w.command) }
      case 'command': return {
        said: [...withCode(w.check ? 'slices.need.command' : 'slices.need.commandSetup', w.command, { check: w.check ?? '' }), ...(w.more > 0 ? [` ${counted('slices.need.commandMore', w.more)}`] : [])],
      }
      case 'undo': {
        const key = ({ conflict: 'undoConflict', checks: 'undoChecks', yours: 'undoYours', folder: 'undoFolder' } as const)[w.reason]
        return { said: [t(`slices.need.${key}`)], detail: w.files.length ? files(w.files) : w.detail }
      }
      case 'aside': switch (w.reason) {
        case 'checks': return { said: w.command ? withCode('slices.need.checksOne', w.command, { n: w.n }, w.n) : [counted('slices.need.checks', w.n)] }
        case 'findings': return { said: [counted('slices.need.findings', w.n)], detail: w.titles?.join(' · ') }
        case 'conflict': return { said: [w.files.length ? t('slices.need.conflictIn', { files: files(w.files) }) : t('slices.need.conflict')] }
        case 'yours': return { said: [w.files.length ? t('slices.need.yours', { files: files(w.files) }) : t('slices.need.yoursBare')] }
        // The question itself says more than that there is one.
        case 'question': return { said: [w.detail || t('slices.need.question')] }
        case 'folder': return { said: [t('slices.need.git')], detail: w.detail }
        // In its builder's words why.
        case 'empty': return { said: [t('slices.need.empty')], detail: w.detail }
        case 'agent': return { said: [t('slices.need.agent')], detail: w.detail }
        default: return { said: [t(`slices.need.${w.reason}`)] }
      }
    }
  }

  const button = (b: Pick<Button, 'label'>): string => t(`slices.button.${b.label}`)

  /** What the slice is called that puts right what was left. */
  const mendTitle = (left: readonly { finding: { title: string } }[]): string => (left.length === 1 ? t('slices.mendOne', { title: left[0]!.finding.title }) : t('slices.mendTitle'))

  /** The one sentence before something that is not taken back easily. */
  function ask(a: Ask): { title: string; body: string; label: string; danger: boolean } {
    switch (a.code) {
      case 'accept': return {
        title: t('slices.ask.acceptTitle'), label: t('slices.ask.acceptDo'), danger: false,
        body: [
          a.reason === 'checks' ? t('slices.ask.acceptChecks', { title: a.slice }) : counted('slices.ask.acceptFindings', a.titles.length, { title: a.slice }),
          ...a.titles.map(x => `· ${x}`),
        ].join('\n'),
      }
      case 'drop': return {
        title: t('slices.ask.dropTitle'), label: t('slices.ask.dropDo'), danger: true,
        body: a.others.length ? t('slices.ask.dropWith', { title: a.slice, others: a.others.join(', ') }) : t('slices.ask.drop', { title: a.slice }),
      }
      case 'undo': return { title: t('slices.ask.undoTitle'), label: t('slices.ask.undoDo'), danger: true, body: t('slices.ask.undo', { title: a.slice, branch: a.branch }) }
      case 'force': return { title: t('slices.ask.undoTitle'), label: t('slices.ask.undoDo'), danger: true, body: t('slices.ask.force', { title: a.slice }) }
    }
  }

  function event({ event: e, title }: EventRow): string {
    const values = { title: title ?? t('slices.untitled') }
    switch (e.kind) {
      case 'reviewed': return e.n ? counted('slices.event.reviewed', e.n, values) : t('slices.event.reviewedClean', values)
      case 'failed': return counted('slices.event.failed', e.n ?? 1, values)
      case 'planned': return counted('slices.event.planned', e.n ?? 0)
      default: return t(`slices.event.${e.kind}`, values)
    }
  }

  return { model, agent, span, ago, until, files, facts, terms, row, does, proof, result, checked, trouble, hollow, headline, line, need, button, mendTitle, ask, event }
}
export type SliceWords = ReturnType<typeof sliceWords>
