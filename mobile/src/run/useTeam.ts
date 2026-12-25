import { useCallback, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { create } from 'zustand'
import { backend } from '@/remote'
import { envOf, syncEnv } from '@/remote/chatSync'
import type { TeamMessage } from '~/types/orchestration'
import { drivenThere, type TeamAction, type TeamRun } from '@/remote/teams'
import { LIVE_LIST_MS, startPolling } from '@/screens/livePoll'
import { messageOf } from '@/screens/names'
import { ANSWER_UNCONFIRMED, answerKey, stillSending, type SentMessage } from './dock/sending'
import { useNetwork } from '@/state/network'
import { useTeamRuns } from '@/state/teamRuns'

/** When each project's runs were last read from its environment, for every screen that shows them. */
const lastRead = new Map<string, number>()

/** What was asked of each run and its copy does not show yet, for every screen that shows it. */
interface Asked {
  /** The stretch of work (`runningSince`) a pause was asked in. */
  pausing: Record<string, number>
  /** Messages sent into a run that goes on. */
  sent: Record<string, SentMessage[]>
  /** The question last answered (`answerKey`). */
  answered: Record<string, string>
}
const useAsked = create<Asked>(() => ({ pausing: {}, sent: {}, answered: {} }))

/** Remember what the environment has taken from this phone. */
function note({ team, ...action }: Extract<TeamAction, { team: TeamRun }>) {
  const { run } = team
  if (!drivenThere(team)) return
  useAsked.setState((s) => {
    if (action.kind === 'pause') return { pausing: { ...s.pausing, [run.id]: run.runningSince ?? 0 } }
    if (action.kind !== 'steer') return s
    const { payload } = action
    if (payload?.kind === 'answer') return { answered: { ...s.answered, [run.id]: answerKey(payload) } }
    if (payload && payload.kind !== 'message') return s
    const at = Date.now()
    const message: TeamMessage = {
      id: `sending-${at}`, text: action.text?.trim() ?? '', at, ...(action.goal ? { goal: true as const } : {}),
      ...(payload?.recipient ? { recipient: payload.recipient } : {}), ...(payload?.attachments?.length ? { attachments: payload.attachments } : {}),
    }
    return { sent: { ...s.sent, [run.id]: [...(s.sent[run.id] ?? []), { message, seen: (run.messages ?? []).map(m => m.id) }] } }
  })
}

export interface TeamState {
  path: string
  /** The project's runs. */
  teams: TeamRun[]
  /** The one asked for, when the project has it. */
  team: TeamRun | undefined
  /** The environment has answered: only then does an empty list mean that there are none. */
  loaded: boolean
  /** Why the last action or the last look failed, as the environment said it. */
  error: string
  offline: boolean
  /** The last look failed: what is shown may be behind. */
  failing: boolean
  /** When the runs were last read; null while only the saved copy is known. */
  observedAt: number | null
  busy: boolean
  /** Only the last action's part of `error`, until it is dismissed or something else is done. */
  actError: string
  dismiss: () => void
  /** A pause was asked for: the turns under way finish first. */
  pausing: boolean
  /** Messages the environment has taken and the copy shown does not have yet. */
  sending: TeamMessage[]
  /** The question that was answered last (`answerKey`): the copy may still ask it. */
  answered: string
  /** Do something to a run. True once it is done; false when it failed (`error`) or another action is still on its way. */
  act: (action: TeamAction) => Promise<boolean>
  reload: () => Promise<void>
}

/** A project's runs and one of them: the saved copy first, then the environment's, read again while the screen is looked at. */
export function useTeam(path: string, id?: string): TeamState {
  const [teams, setTeams] = useState<TeamRun[]>(() => Object.values(useTeamRuns.getState().runs).filter(t => t.run.projectPath === path))
  const [observedAt, setObservedAt] = useState(() => lastRead.get(path) ?? null)
  const [loaded, setLoaded] = useState(false)
  const [failing, setFailing] = useState(false)
  const [readError, setReadError] = useState('')
  const [actError, setActError] = useState('')
  const [busy, setBusy] = useState(false)
  const offline = useNetwork(s => s.online === false)
  const version = useRef(0)
  const acting = useRef(false)

  const reload = useCallback(async () => {
    const request = ++version.current
    try {
      const list = await backend.teamRuns(path)
      // An older look must not replace what a newer one, or an action after it, brought.
      if (version.current !== request) return
      useTeamRuns.getState().save(list)
      const now = Date.now()
      lastRead.set(path, now)
      setTeams(list)
      setObservedAt(now)
      setLoaded(true)
      setFailing(false)
    } catch (e) {
      if (version.current !== request) return
      setFailing(true)
      setReadError(messageOf(e))
      return
    }
    // The team's chats beside it: what each member does is read from them.
    const at = envOf(path)
    const problem = at ? await syncEnv(at).then(() => '', messageOf) : ''
    if (version.current === request) setReadError(problem)
  }, [path])

  useFocusEffect(useCallback(() => startPolling(reload, LIVE_LIST_MS, {
    immediate: true, canRun: () => AppState.currentState === 'active' && useNetwork.getState().online !== false,
  }), [reload]))

  const act = useCallback(async (action: TeamAction) => {
    if (acting.current) return false
    acting.current = true
    setBusy(true)
    setActError('')
    try {
      // An answer the coordinator has not confirmed in time is on its way like a message.
      await backend.teamAction(path, action).catch((e: unknown) => { if (!(e instanceof Error && e.message === ANSWER_UNCONFIRMED)) throw e })
      if (action.kind !== 'start') note(action)
      await reload()
      return true
    } catch (e) {
      setActError(messageOf(e))
      // Often because the copy shown was behind: show what is there now.
      void reload()
      return false
    } finally {
      acting.current = false
      setBusy(false)
    }
  }, [path, reload])

  const team = useMemo(() => (id ? teams.find(t => t.run.id === id) : undefined), [teams, id])
  const run = team?.run
  const pausing = useAsked(s => !!run && run.status === 'running' && s.pausing[run.id] === (run.runningSince ?? 0))
  const answered = useAsked(s => (run ? s.answered[run.id] : undefined) ?? '')
  const sent = useAsked(s => (run ? s.sent[run.id] : undefined))
  const sending = useMemo(() => stillSending(sent ?? [], run?.messages ?? []), [sent, run])
  const dismiss = useCallback(() => setActError(''), [])
  return { path, teams, team, loaded, actError, dismiss, pausing, sending, answered, error: actError || (offline ? '' : readError), offline, failing, observedAt, busy, act, reload }
}
