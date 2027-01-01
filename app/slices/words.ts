/**
 * What a run says: `view.ts`'s codes as sentences, made from any `t`, for the desktop and the phone. Text somebody else
 * wrote (titles, commands, details) is put in as it is, to be shown as text.
 */

import { AGENTS, type AgentId } from '../types/chat.ts'
import type { Choice, SliceRun } from '../types/slices.ts'
import { timeTexts } from '../utils/timeText.ts'
import { endedOf, type CommandRow, type FindingRow, type SliceCheck } from './detail.ts'
import type { Question, Typed } from './questions.ts'
import type { Ask, Button, CheckRow, Do, Doing, EventRow, Facts, Line, Need, SliceRow, Trouble, Under, Work } from './view.ts'
import { stageOf } from './view.ts'

/** Looks a message up by the desktop's key; the count picks the plural. */
export type Lookup = (key: string, values?: Record<string, string | number>, count?: number) => string

export interface WordsOptions {
  t: Lookup
  /** The language tag times are written in. */
  locale: () => string
  /** What a model is called. */
  model: (choice: Choice) => string
}

/** A sentence in parts, so that a command in it can be set as code, and words that lead somewhere can be pressed. */
export type Said = (string | { code: string } | { link: string; does: Do })[]
export const plain = (said: Said): string => said.map(p => (typeof p === 'string' ? p : 'code' in p ? p.code : p.link)).join('')

/** Facts in a row: a line breaks between two of them, never before the dot and not within a short one. */
const inRow = (facts: string[]): string => facts.filter(Boolean).map(f => (f.length <= 24 ? f.replaceAll(' ', '\u00a0') : f)).join('\u00a0· ')

/** What a gap of a message is filled with while it is split; nothing anybody writes. */
const GAP = '\u0001'
/** Where the words that lead somewhere begin and end: `{a}` and `{z}` of a message. */
const FROM = '\u0002'
const TO = '\u0003'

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

  /** A message whose words between `{a}` and `{z}` lead somewhere. */
  function withLink(key: string, does: Do, values: Record<string, string | number> = {}, count?: number): Said {
    const [before = '', rest = ''] = t(key, { ...values, a: FROM, z: TO }, count).split(FROM)
    const [link = '', after = ''] = rest.split(TO)
    return [before, { link, does }, after].filter(p => p !== '')
  }

  /** At most two files by name. */
  function files(list: readonly string[]): string {
    const named = list.slice(0, 2).map(f => f.split('/').pop() || f).join(', ')
    return list.length > 2 ? counted('slices.q.files', list.length - 2, { files: named }) : named
  }

  /** The line under the title: how far it is, and at the end what the reviews were good for. */
  function facts(f: Facts): string {
    if (f.stage === 'setup' || f.stage === 'planning') return ''
    if (f.stage === 'plan' && !f.begun) return counted('slices.fact.planned', f.slices)
    const all = f.landed === f.slices
    return inRow([
      !f.slices ? '' : all ? counted('slices.fact.allDone', f.slices) : t('slices.fact.done', { done: f.landed, n: f.slices }),
      f.fixed && (all || f.stage === 'done') ? counted('slices.fact.fixed', f.fixed) : '', span(f.ms),
    ])
  }
  /** What the reviews found in all, as a line of its own: "18 problems fixed, 2 weren’t real". */
  function found(f: Pick<Facts, 'fixed' | 'unreal'>): string {
    const said = [f.fixed ? counted('slices.fact.fixed', f.fixed) : '', f.unreal ? counted('slices.fact.unreal', f.unreal) : ''].filter(Boolean).join(', ')
    return said.charAt(0).toLocaleUpperCase() + said.slice(1)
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

  /** The line under a slice's title (`underOf`). */
  function under(u: Under, now: number): Said {
    switch (u.code) {
      case 'brings': return [u.text]
      case 'waits': return [t('slices.waitsForYou')]
      default: return [...does(u.does, now), ...(u.since === undefined ? [] : [` · ${span(now - u.since)}`])]
    }
  }

  /** What is going on that is no slice's, as a row: its title and the line under it. */
  function work(w: Work, now: number): { title: string; said: Said } {
    const since = w.since === undefined ? '' : span(now - w.since)
    const who = w.choice ? model(w.choice) : ''
    if (w.code === 'planning') return { title: t('slices.planning.who', { model: who }), said: [inRow([t('slices.planning.reads'), since])] }
    return { title: t(`slices.work.${w.code}`), said: [inRow([who, since])].filter(Boolean) }
  }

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

  /** How a problem was settled, and by whom. Empty: it is open. */
  function settled({ finding: f, noneBy }: Pick<FindingRow, 'finding' | 'noneBy'>): string {
    return f.state === 'open' ? '' : t(`slices.side.${f.state}${f.state === 'dismissed' && noneBy ? `_${noneBy}` : ''}`)
  }

  const trouble = (code: Trouble): string => t(`slices.trouble.${code}`)
  /** Why a check has no command any more. */
  const hollow = (command: string): Said => withCode('slices.side.hollow', command)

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

  const button = (b: Pick<Button, 'label'>): string => t(`slices.button.${b.label}`)

  /** Two pieces of somebody's text as sentences, one after the other. */
  const sentences = (...texts: string[]): string => texts.map(x => x.trim()).filter(Boolean).map((x, i, all) => (i < all.length - 1 && !/[.!?…:。]$/.test(x) ? `${x}.` : x)).join(' ')

  const details = (id?: string): Do => id ? { do: 'open', step: id } : { do: 'open', step: 'run', whole: true }

  /** What a need asks: its question, and what it is about in one sentence. What somebody else said about it is `detail`. */
  function needAsks({ need: n, problems, reviews }: Extract<Question['what'], { code: 'need' }>, now: number): { title: string; said: Said; detail?: string } {
    const w = n.what
    const title = n.title ?? ''
    const ask = (key: string, said: Said, detail?: string) => ({ title: t(`slices.q.${key}`), said, ...(detail ? { detail } : {}) })
    const slice = details(n.slice)
    switch (w.code) {
      case 'asks': return ask('asks', [n.title ? t('slices.q.asksSlice', { title }) : t(w.who === 'last' ? 'slices.q.asksLast' : 'slices.q.asksPlanner')])
      case 'failed': return ask('again', [t(w.built ? 'slices.q.failedLater' : 'slices.q.failed')], w.detail)
      case 'folder': return ask('again', [t('slices.q.folder')], w.detail)
      case 'signin': return { title: t('slices.q.signin', { agent: agent(w.agent) }), said: [t('slices.q.signinWhy')] }
      case 'hold': return {
        title: t('slices.q.hold', { agent: agent(w.agent) }),
        said: [`${t(`slices.q.${w.reason}`)} ${w.until ? t('slices.q.until', { time: until(w.until, now) }) : t('slices.goesOnItself')}`],
      }
      case 'look': return ask('look', [title])
      case 'lookAgain': return ask('lookAgain', [title])
      case 'lookUntried': return ask('look', [title], plain(withCode('slices.q.untried', w.command)))
      case 'lookFailed': return ask('lookFailed', withLink('slices.q.lookFails', { do: 'open', step: `check:${n.key.slice('look '.length)}` }, { check: title }))
      case 'command': return ask('command', [
        ...withCode(w.check ? 'slices.q.commandCheck' : 'slices.q.commandSetup', w.command, { title, check: w.check ?? '' }), ...(w.more > 0 ? [` ${counted('slices.q.commandMore', w.more)}`] : []),
      ])
      case 'undo': {
        const key = ({ conflict: 'undoConflict', checks: 'undoChecks', yours: 'undoYours', folder: 'undoFolder' } as const)[w.reason]
        return ask(w.reason === 'checks' ? 'undoAnyway' : w.reason === 'yours' ? 'yours' : 'undoKeep', [t(`slices.q.${key}`, { title })], w.files.length ? files(w.files) : w.detail)
      }
      case 'aside': switch (w.reason) {
        case 'findings': return ask('keepTrying', withLink('slices.q.findings', slice, { title, problems: counted('slices.q.problems', problems || 1), reviews: counted('slices.q.reviews', reviews || 1) }))
        case 'checks': return ask('keepTrying', withLink('slices.q.checks', slice, { title, tries: counted('slices.q.tries', w.n || 1) }))
        case 'conflict': return ask('keepTrying', [t('slices.q.conflict', { title })], w.files.length ? files(w.files) : undefined)
        case 'question': return ask('question', [w.detail ? t('slices.q.about', { title, said: w.detail }) : t('slices.q.asksSlice', { title })])
        case 'yours': return ask('yours', [w.files.length ? t('slices.q.yoursIn', { title, files: files(w.files) }) : t('slices.q.yoursBare', { title })])
        case 'empty': return ask('empty', [t('slices.q.emptyOf', { title })], w.detail)
        case 'stopped': return ask('stopped', [t('slices.q.stoppedOf', { title })])
        case 'folder': return ask('again', [t('slices.q.git', { title })], w.detail)
        default: return ask('again', [t('slices.q.agent', { title })], w.detail)
      }
    }
  }

  /** What is asked, and the sentence under it. `unpushed`: what the run made is only on this computer, as far as Git knows. */
  function question({ what: w }: Pick<Question, 'what'>, now: number, { unpushed = false }: { unpushed?: boolean } = {}): { title: string; said: Said; detail?: string } {
    switch (w.code) {
      case 'wrong': return { title: t('slices.q.wrong'), said: [w.text] }
      case 'paused': return { title: t('slices.q.paused'), said: [t(`slices.q.paused_${w.by}`)] }
      case 'need': return needAsks(w, now)
      // What the plan takes until the person says something else is marked where the answers stand.
      case 'pick': return { title: w.question.text, said: [] }
      case 'plan': return { title: t('slices.q.plan'), said: [w.said, ...(w.troubles ? [w.said ? ' ' : '', ...withLink('slices.q.troubles', { do: 'edit' }, { n: w.troubles }, w.troubles)] : [])].filter(p => p !== '') }
      case 'replan': return { title: t('slices.q.replan'), said: [t('slices.q.replanWhy')] }
      case 'empty': return { title: t('slices.q.nothing'), said: [t('slices.q.nothingWhy')] }
      case 'left': return { title: t('slices.q.left'), said: withLink('slices.q.leftWhat', details(w.slice), { n: w.n }, w.n) }
      case 'rule': return { title: t('slices.q.rule'), said: [sentences(w.text, w.why)] }
      case 'done': {
        if (w.none) return { title: t('slices.q.doneNone'), said: [t('slices.q.doneNoneWhy')] }
        const commits = w.on ? withLink(unpushed ? 'slices.q.onUnpushed' : 'slices.q.on', { do: 'commits' }, { n: w.on.commits, branch: w.on.branch }, w.on.commits) : []
        const open = w.open ? withLink('slices.q.notProven', details(), { n: w.open }, w.open) : []
        const parts = [w.said ? [w.said] : [], open, commits].filter(p => p.length)
        return { title: t(w.open ? 'slices.q.doneOpen' : 'slices.q.done'), said: parts.flatMap((p, i): Said => (i ? [' ', ...p] : p)) }
      }
    }
  }

  /** What stands in the empty field: whom the words are for, and what about. */
  function placeholder(run: SliceRun, typed: Typed, asked?: Question | null): string {
    const stage = stageOf(run)
    switch (typed.to) {
      case 'wrong': case 'pick': case 'rule': return t(`slices.say.${typed.to}`)
      case 'slice': {
        const w = asked?.slice === typed.slice && asked.what.code === 'need' ? asked.what.need.what : null
        return t(w?.code === 'aside' && w.reason === 'question' ? 'slices.say.answer' : w?.code === 'aside' || w?.code === 'command' ? 'slices.say.stuck' : 'slices.say.slice')
      }
      default: return t(`slices.say.${stage === 'plan' && typed.about ? 'planAbout' : ({ setup: 'goal', planning: 'planning', plan: 'plan', build: 'run', done: 'done' } as const)[stage]}`)
    }
  }

  /** Whom the words in the box are for (`Box.tell`): a slice, or what is asked about, by its name. */
  function whom(run: SliceRun, typed: Typed): string {
    const title = typed.to === 'slice' ? run.slices.find(s => s.id === typed.slice)?.title
      : typed.to === 'wrong' ? run.checks.find(c => c.id === typed.check)?.text
        : typed.to === 'pick' ? run.plan?.questions.find(q => q.id === typed.question)?.text
          : typed.to === 'rule' ? run.hints?.find(h => h.id === typed.hint)?.text : undefined
    return title ? t('slices.toSlice', { title }) : t('slices.toWhole')
  }

  /** What the slice is called that puts right what was left. */
  const mendTitle = (left: readonly { finding: { title: string } }[]): string => (left.length === 1 ? t('slices.mendOne', { title: left[0]!.finding.title }) : t('slices.mendTitle'))

  /** The one sentence before something that is not taken back easily. */
  function ask(a: Ask): { title: string; body: string; label: string; danger: boolean } {
    switch (a.code) {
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

  return { model, agent, span, ago, until, files, facts, found, terms, row, does, under, work, proof, result, checked, settled, trouble, hollow, line, button, question, placeholder, whom, mendTitle, ask, event }
}
export type SliceWords = ReturnType<typeof sliceWords>
