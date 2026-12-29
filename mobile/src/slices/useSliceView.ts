import { useCallback, useMemo, useRef, useState } from 'react'
import { useRouter, type Href } from 'expo-router'
import { isProvider } from '~/types/chat'
import type { RunAction, SliceRun } from '~/types/slices'
import { needsOf, nextStep, type Button, type Do, type Need, type NextStep, type To } from '~/slices/view'
import { parseEnvPath } from '~/utils/envPath'
import { useNow } from '@/chat/time'
import { backend } from '@/remote'
import { agentsOf, needsKey, type SliceAction, type SliceTeam } from '@/remote/slices'
import type { TeamState } from '@/run/useTeam'
import { changes } from '@/screens/changes'
import { goToBranch } from '@/screens/history/actions'
import { messageOf } from '@/screens/names'
import { useThreads } from '@/state/threads'
import { branchToSwitchTo } from './branch'
import { slicePage, useSlicePage, writeTo, type SlicePage } from './page'
import { busyOf, doSlices, useAsked } from './sync'
import { useSliceWords, type PhoneSliceWords } from './words'

/** What floats over a page of a run: one sheet, whose content follows what is asked in it. */
export type SliceSheet =
  | { kind: 'menu' }
  | { kind: 'ask'; does: Extract<Do, { do: 'act' }> }
  /** The other things there are to do with something. */
  | { kind: 'more'; title: string; buttons: Button[] }
  /** A line of a plan that waits: what it says, and the question before it is taken out. */
  | { kind: 'line'; of: 'check' | 'slice'; id: string }
  | { kind: 'remove'; of: 'check' | 'slice'; id: string; text: string }
  /** Another branch than the run's is checked out: asked before its pull request. */
  | { kind: 'switch'; branch: string }
  | { kind: 'output'; title: string; text: string }

/** Everything the parts of a run's page share: the run, the words, and what can be done. */
export interface SliceView {
  path: string
  team: SliceTeam
  run: SliceRun
  state: TeamState
  words: PhoneSliceWords
  now: number
  needs: Need[]
  next: NextStep
  page: SlicePage
  /** What was asked of the run and its copy does not show yet. */
  busy: ReturnType<typeof busyOf>
  /** Something is on its way to the environment. */
  sending: boolean
  error: string
  dismiss: () => void
  /** It works through a provider and rests: only a computer can let it go on. The provider's agent. */
  elsewhere: ReturnType<typeof agentsOf>[number] | null
  sheet: SliceSheet | null
  setSheet: (sheet: SliceSheet | null) => void
  /** True once it is done, false when it failed (`error`) or something else is still on its way. */
  tell: (action: SliceAction) => Promise<boolean>
  act: (action: RunAction) => Promise<boolean>
  go: (what: Do) => void
  write: (to: To | null) => void
  /** A chat of the run, when this phone has it. */
  chat: (who: string) => (() => void) | undefined
  /** The page of a slice, of a check (`check:<id>`) or of the whole run (`run`). */
  open: (step: string) => void
  /** To where the pull request of a run on a branch of its own is opened, once that branch is the one checked out. */
  pull: () => Promise<void>
  /** The person's yes to that: the branch is checked out first. */
  switchAndPull: (branch: string) => Promise<void>
  /** This run goes to the earlier ones, and the next goal is set up. */
  newGoal: () => void
}

/** The agents never wait for an approval in an environment: nobody could give it. */
const ASKING: readonly string[] = []

/** `behind`: this page lies over the run's own, which has the box to write in. */
export function useSliceView(state: TeamState, team: SliceTeam, behind = false): SliceView {
  const { path } = state
  const { run } = team
  const { id } = run
  const router = useRouter()
  const words = useSliceWords(path)
  const page = useSlicePage(id)
  const now = useNow(run.status === 'running' ? 1000 : 30_000)
  const asked = useAsked(s => s[id])
  const threads = useThreads(s => s.threads)
  const [sheet, setSheet] = useState<SliceSheet | null>(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const acting = useRef(false)
  const needs = useMemo(() => needsOf(run, ASKING), [run])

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
  const write = (to: To | null) => {
    setSheet(null)
    if (behind) router.dismissTo({ pathname: '/team', params: { path, id } } as unknown as Href)
    writeTo(id, to)
  }
  const chat = (who: string) => {
    const chatId = run.chats[who]
    return chatId && threads[chatId] ? () => push('/chat/[id]', { id: chatId }) : undefined
  }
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
  const go = (what: Do) => {
    if (what.do === 'act' && what.ask) { setSheet({ kind: 'ask', does: what }); return }
    if (what.do === 'write') { write(what.to); return }
    setSheet(null)
    switch (what.do) {
      case 'act': void act(what.action); break
      case 'resume': void tell({ kind: 'resume', team }); break
      case 'chat': chat(what.who)?.(); break
      case 'changes': toChanges(); break
      case 'signin': {
        const at = parseEnvPath(path)
        if (at) push('/settings/agent', { agent: what.agent, env: at.hostId, instance: at.instance })
      }
    }
  }

  return {
    path, team, run, state, words, now, needs, page, sending, error, sheet, setSheet, tell, act, go, write, chat, pull, switchAndPull,
    next: nextStep(run, needs, page.picked),
    busy: busyOf(run, asked),
    dismiss: () => setError(''),
    elsewhere: !team.held && !run.archived && run.status !== 'done' && needsKey(run) ? agentsOf(run).find(isProvider) ?? null : null,
    newGoal: () => { void tell({ kind: 'archive', team, away: true }).then((away) => { if (away) push('/team-setup', { path }) }) },
    open: step => push('/team-step', { path, id, step }),
  }
}

/** Every answer of the plan as it stands on the page. */
export const answersOf = (run: SliceRun): Record<string, string> =>
  Object.fromEntries((run.plan?.questions ?? []).map(q => [q.id, slicePage(run.id).picked[q.id] ?? q.answer ?? q.assumed]))
