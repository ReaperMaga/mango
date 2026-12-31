import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useRouter, type Href } from 'expo-router'
import { isProvider, type Attachment } from '~/types/chat'
import type { RunAction, SliceRun } from '~/types/slices'
import { actionOf, answersOf, type Question, type Typed } from '~/slices/questions'
import { mendable } from '~/slices/record'
import type { Do } from '~/slices/view'
import { parseEnvPath } from '~/utils/envPath'
import { useNow } from '@/chat/time'
import { backend } from '@/remote'
import { agentsOf, needsKey, type SliceAction, type SliceTeam } from '@/remote/slices'
import type { TeamState } from '@/run/useTeam'
import { changes } from '@/screens/changes'
import { goToBranch } from '@/screens/history/actions'
import { messageOf } from '@/screens/names'
import { useAttachments } from '@/screens/useAttachments'
import { useThreads } from '@/state/threads'
import { asksOf, boxOn, followed, onlyWords, stillPicked } from './box'
import { branchToSwitchTo } from './branch'
import { pageKey, setSlicePage, slicePage, useSlicePage, type SlicePage } from './page'
import { putRule } from './reviewRules'
import { busyOf, doSlices, putAway, useAsked } from './sync'
import { useSliceWords, type PhoneSliceWords } from './words'

/** What floats over a page of a run: one sheet, whose content follows what is asked in it. */
export type SliceSheet =
  | { kind: 'menu' }
  /** The same for the slice or the check this page is about. */
  | { kind: 'more' }
  | { kind: 'ask'; does: Extract<Do, { do: 'act' }> }
  /** The question before a line is taken out of a plan that waits. */
  | { kind: 'remove'; of: 'check' | 'slice'; id: string; text: string }
  /** Another branch than the run's is checked out: asked before its pull request. */
  | { kind: 'switch'; branch: string }
  | { kind: 'output'; title: string; text: string }
  | { kind: 'rules' }

/** Everything the parts of a run's page share: the run, the words, and what can be done. */
export interface SliceView {
  path: string
  team: SliceTeam
  run: SliceRun
  state: TeamState
  words: PhoneSliceWords
  now: number
  /** What this page is about: a slice, a check (`check:<id>`), the whole run (`run`), what happened (`events`). Null: the run's own page. */
  step: string | null
  /** What this page's box asks, the shown one of it, and whom typed words are for. */
  questions: Question[]
  at: number
  question: Question | null
  typed: Typed
  /** Whom they are for has to be said. */
  sayWhom: boolean
  page: SlicePage
  setPage: (patch: Partial<SlicePage>) => void
  /** What was asked of the run and its copy does not show yet. */
  busy: ReturnType<typeof busyOf>
  /** Something is on its way to the environment. */
  sending: boolean
  error: string
  dismiss: () => void
  /** It works through a provider and rests: only a computer can let it go on. The provider's agent. */
  elsewhere: ReturnType<typeof agentsOf>[number] | null
  /** Words would make it go on, which only a computer can: none are taken here. */
  mute: boolean
  sheet: SliceSheet | null
  setSheet: (sheet: SliceSheet | null) => void
  /** True once it is done, false when it failed (`error`) or something else is still on its way. */
  tell: (action: SliceAction) => Promise<boolean>
  act: (action: RunAction) => Promise<boolean>
  go: (what: Do) => void
  /** To the question after the shown one. */
  next: () => void
  /** The person's answer to a question of the planner, sent with the others. */
  pick: (question: string, answer: string) => void
  /** What stands in the field. */
  write: (text: string) => void
  /** `page.focus` as the box has seen it. A box that comes with the press that raises it has not, and takes the keyboard. */
  focused: RefObject<number>
  /** Somebody is at the field, or speaks into it. */
  setTyping: (on: boolean) => void
  setSpeaking: (on: boolean) => void
  /** There is something to send. */
  begun: boolean
  /** What goes along with the words. */
  files: ReturnType<typeof useAttachments>
  /** Sends what is written to whom it is for. */
  send: (text: string) => Promise<void>
  /** A chat of the run, when this phone has it. */
  chat: (who: string) => (() => void) | undefined
  open: (step: string) => void
  /** To where the pull request of a run on a branch of its own is opened, once that branch is the one checked out. */
  pull: () => Promise<void>
  /** The person's yes to that: the branch is checked out first. */
  switchAndPull: (branch: string) => Promise<void>
  /** This run goes to the earlier ones, and the next goal is set up. */
  newGoal: () => void
}

/** What can be done on a page of a run, and what its box asks there. */
export function useSliceView(state: TeamState, team: SliceTeam, step: string | null = null): SliceView {
  const { path } = state
  const { run } = team
  const { id } = run
  const key = pageKey(id, step)
  const router = useRouter()
  const words = useSliceWords(path)
  const page = useSlicePage(key)
  const focused = useRef(page.focus)
  // What was picked belongs to the run, whichever page it was picked on.
  const { picked } = useSlicePage(id)
  const now = useNow(run.status === 'running' ? 1000 : 30_000)
  const pressed = useAsked(s => s[id])
  const threads = useThreads(s => s.threads)
  const [sheet, setSheet] = useState<SliceSheet | null>(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const acting = useRef(false)
  const files = useAttachments(path)
  const [typing, setTyping] = useState(false)
  const [speaking, setSpeaking] = useState(false)

  const asks = useCallback((mine: Readonly<Record<string, string>>) => asksOf(run, step, page.wrong, mine), [run, step, page.wrong])
  const questions = useMemo(() => asks(picked), [asks, picked])
  const { question, typed, tell: sayWhom } = boxOn(run, questions, step, page, typing || speaking)
  const at = questions.findIndex(q => q.key === question?.key)
  const setPage = useCallback((patch: Partial<SlicePage>) => setSlicePage(key, patch), [key])
  const begun = !!page.text.trim() || (files.files.length > 0 && !onlyWords(typed))
  useLayoutEffect(() => {
    const now = followed(run, questions, step, page, begun || speaking)
    if (now) setPage(now)
  }, [run, questions, step, page, begun, speaking, setPage])
  const write = (text: string) => {
    // With the letter itself: a question that comes the next moment is too late.
    const now = text.trim() ? followed(run, questions, step, page, true) : null
    setPage({ ...now, text })
  }
  const setAt = (on: boolean) => {
    // They see what is asked: it stays over words that were written for something else.
    if (on && !typing && page.meant && question) setPage({ at: question.key })
    setTyping(on)
  }
  useEffect(() => {
    const left = stillPicked(run, picked)
    if (left !== picked) setSlicePage(id, { picked: left })
  }, [run, picked, id])
  // What went wrong was about the question before. Words that could not be sent are still there, and so is why.
  const asked = question?.key
  const had = useRef(asked)
  useEffect(() => {
    if (had.current !== asked && !begun) setError('')
    had.current = asked
  }, [asked, begun])

  const push = useCallback((pathname: string, params: Record<string, string>) => router.push({ pathname, params } as unknown as Href), [router])

  /** One thing at a time. True once it is done; else `error` says why not, or something was on its way already. */
  const during = async (work: () => Promise<void>) => {
    if (acting.current) return false
    acting.current = true
    setSending(true)
    setSheet(null)
    setError('')
    try {
      await work()
      return true
    } catch (e) {
      setError(messageOf(e))
      return false
    } finally {
      acting.current = false
      setSending(false)
    }
  }
  const tell = (action: SliceAction) => during(async () => {
    try {
      await doSlices(path, action)
    } catch (e) {
      // Often because the copy shown was behind: show what is there now.
      void state.reload()
      throw e
    }
  })
  const act = (action: RunAction) => tell({ kind: 'act', team, action })
  const chat = (who: string) => {
    const chatId = run.chats[who]
    return chatId && threads[chatId] ? () => push('/chat/[id]', { id: chatId }) : undefined
  }
  /** A link to what is shown already leads nowhere. */
  const toStep = (to: string) => { if (to !== step) push('/team-step', { path, id, step: to }) }
  const toChanges = () => push('/changes', { path })
  const pull = async () => {
    await during(async () => {
      await changes.refresh(path)
      const folder = changes.store.getState().folders[path]
      // What could not be read now says nothing: Changes shows why.
      const other = branchToSwitchTo(folder?.error ? null : folder?.known, run.target?.branch)
      if (other) setSheet({ kind: 'switch', branch: other })
      else toChanges()
    })
  }
  const switchAndPull = async (branch: string) => {
    await during(async () => {
      try {
        await goToBranch(backend, path, { name: branch, remote: false })
      } finally {
        await changes.refresh(path)
      }
      toChanges()
    })
  }
  const newGoal = () => { void during(() => putAway(path, id)).then((away) => { if (away) push('/team-setup', { path }) }) }

  /** The rule is in the project's file before the run hears of the yes: a run that knows of it asks no more. */
  const rule = (hint: string, text: string) => during(async () => {
    await putRule(path, text)
    await doSlices(path, { kind: 'act', team, action: { kind: 'hint', id: hint, ok: true } })
  })
  const pick = (which: string, answer: string) => {
    const mine = { ...picked, [which]: answer }
    setSlicePage(id, { picked: mine })
    const all = asks(mine)
    setPage({ at: all[Math.min(all.findIndex(q => q.key === `pick ${which}`) + 1, all.length - 1)]?.key ?? null })
  }
  const send = async (value: string) => {
    const text = value.trim()
    if (typed.to === 'pick') {
      setPage({ text: '', meant: null })
      pick(typed.question, text)
      return
    }
    const ready = onlyWords(typed) ? [] : files.files.filter(f => f.state === 'ready' && f.attachment)
    let went = false
    if (typed.to === 'rule') went = await rule(typed.hint, text)
    else {
      const action = actionOf(run, typed, { id: `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, text, attachments: ready.map(f => f.attachment!) })
      went = !!action && await act(action)
    }
    if (!went) return
    for (const f of ready) files.remove(f.key)
    setPage({
      at: null,
      ...(typed.to === 'wrong' ? { wrong: null } : {}),
      // What was written meanwhile is the next message.
      ...(slicePage(key).text.trim() === text ? { text: '' } : {}),
    })
  }

  const go = (what: Do) => {
    if (what.do === 'act' && what.ask) { setSheet({ kind: 'ask', does: what }); return }
    setSheet(null)
    switch (what.do) {
      case 'act': void act(what.action); break
      case 'write': setPage({ wrong: 'wrong' in what.to ? what.to.wrong : null, at: null, focus: page.focus + 1 }); break
      case 'forget': setPage({ wrong: null }); break
      case 'answers': void act({ kind: 'answer', answers: answersOf(run, picked) }).then((went) => { if (went) setSlicePage(id, { picked: {}, at: null }) }); break
      case 'mend': void act({ kind: 'mend', title: words.mendTitle(mendable(run)) }); break
      case 'rule': {
        const hint = run.hints?.find(h => h.id === what.hint)
        if (hint) void rule(hint.id, hint.text)
        break
      }
      case 'resume': void tell({ kind: 'resume', team }); break
      case 'chat': chat(what.who)?.(); break
      case 'changes': toChanges(); break
      case 'commits': push('/history', { path }); break
      case 'open': toStep(what.step); break
      // On the phone a plan is changed in words: what is wrong with it stands with the whole run.
      case 'edit': toStep('run'); break
      case 'pull': void pull(); break
      case 'new': newGoal(); break
      case 'signin': {
        const place = parseEnvPath(path)
        if (place) push('/settings/agent', { agent: what.agent, env: place.hostId, instance: place.instance })
      }
    }
  }

  const elsewhere = !team.held && !run.archived && needsKey(run) ? agentsOf(run).find(isProvider) ?? null : null
  return {
    path, team, run, state, words, now, step, questions, at, question, typed, sayWhom, page, setPage, write, focused, setTyping: setAt, setSpeaking, begun, files, sending, error, sheet, setSheet, tell, act, go, pick, send, chat, pull, switchAndPull, newGoal,
    busy: busyOf(run, pressed),
    dismiss: () => setError(''),
    elsewhere,
    mute: !!elsewhere && run.status === 'done' && typed.to !== 'rule' && !begun,
    next: () => setPage({ at: questions[(at + 1) % questions.length]?.key ?? null }),
    open: toStep,
  }
}
