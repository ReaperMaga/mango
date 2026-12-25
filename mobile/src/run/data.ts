import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { waitingFor, type Thread } from '~/types/chat'
import type { Orchestration, Persona } from '~/types/orchestration'
import type { GraphLiveState } from '~/types/runGraph'
import { statsOf, type OrchestrationStats } from '~/utils/orchestration'
import { projectRun, type RunProjection } from '~/utils/runGraph'
import { placeShots, runSteps, type RunSteps } from '~/utils/runSteps'
import { captureGroups, capturesOf, type Capture } from '~/utils/runWorkspace'
import { writable, type TeamRun } from '@/remote/teams'
import { useT, type Translate } from '@/i18n'
import { shownChat } from '@/screens/projectRows'
import type { ElsewhereRun } from '@/state/threadModel'
import { useThreads } from '@/state/threads'
import { saidRun } from './saidRun'
import type { TeamState } from './useTeam'

/** Everything a view of a run reads, worked out once: the desktop's `RunData` (`composables/runWorkspace.ts`) for the phone. */
export interface RunData {
  path: string
  /** The run as it is saved: what is changed, sent or compared comes from here. */
  team: TeamRun
  /** The same run to look at, Mango's own words in it in the person's language (`saidRun`). */
  run: Orchestration
  projection: RunProjection
  steps: RunSteps
  shots: Capture[]
  /** Pictures of the same thing, before and after. */
  groups: Capture[][]
  /** The pictures each step took. */
  taken: Map<string, Capture[]>
  stats: OrchestrationStats
  /** Each member's chat, as shown. */
  chats: Record<string, Thread>
  /** This phone may write to it (`writable`). Any other run is only looked at. */
  mine: boolean
  /** The member whose own chat waits for the person, on the computer that drives it, and for what. */
  prompt: Prompt | null
}

export interface Prompt { person: Persona; kind: 'approval' | 'answer' }

export interface RunDataOptions {
  /** The clock for what is still going on; null for a run that is only looked back at. */
  now: number | null
  freshness: GraphLiveState['freshness']
  observedAt: number | null
  /** The team's chats by persona, as shown. */
  chats?: Record<string, Thread>
  prompt?: Prompt | null
  /** The run's last projection: an unchanged graph is kept. */
  previous?: RunProjection | null
  /** The language it is read in; without one its texts are the record's. */
  t?: Translate
}

/** What every view of a run gets: its projection, steps, pictures and numbers. Never changes the record. */
export function runData(team: TeamRun, { now, freshness, observedAt, chats = {}, prompt = null, previous, t }: RunDataOptions): RunData {
  const run = t ? saidRun(team.run, t) : team.run
  const projection = projectRun(run, { now, freshness, observedAt }, previous)
  const steps = runSteps(run, projection.graph, projection.live)
  const shots = capturesOf(run)
  return {
    path: run.projectPath, team, run, projection, steps, shots,
    groups: captureGroups(shots),
    taken: placeShots(steps, shots),
    chats,
    stats: statsOf(run, Object.values(chats), now ?? run.updatedAt),
    mine: writable(team),
    prompt,
  }
}

/** How current the copy shown is: behind while the environment cannot be read, unknown until it was. */
export const freshnessOf = (s: Pick<TeamState, 'offline' | 'failing' | 'observedAt'>): GraphLiveState['freshness'] =>
  s.offline || s.failing ? 'remote-stale' : s.observedAt === null ? 'unknown' : 'remote-current'

/** Whose chat waits for a permission or an answer, the first in the team's order. `far`: what other computers have going, by chat. */
export function waitingMember(run: Orchestration, chats: Record<string, Thread>, far: Record<string, ElsewhereRun | undefined>): Prompt | null {
  if (run.archived || run.status !== 'running') return null
  for (const person of run.personas) {
    const chat = chats[person.id]
    if (chat?.status === 'waiting') return { person, kind: far[chat.id]?.asks ?? waitingFor(chat) }
  }
  return null
}

/** The team's chats by persona, with the turn another computer has under way, and who of them waits for the person. */
export function useRunChats(run: Orchestration | undefined): Pick<RunData, 'chats' | 'prompt'> {
  const members = Object.entries(run?.chats ?? {})
  const chats = useThreads(useShallow(s => members.map(([, id]) => s.threads[id])))
  const far = useThreads(useShallow(s => members.map(([, id]) => s.elsewhere[id])))
  return useMemo(() => {
    const out: Record<string, Thread> = {}
    const going = Object.fromEntries(members.map(([, id], i) => [id, far[i]]))
    members.forEach(([persona, id], i) => {
      const chat = chats[i]
      if (chat) out[persona] = shownChat(chat, far[i] ? { [id]: far[i] } : {})
    })
    return { chats: out, prompt: run ? waitingMember(run, out, going) : null }
  }, [run, chats, far]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** A clock that ticks only while the run does. */
function useClock(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [on])
  return now
}

/** `runData` of the run on screen; null while there is none. */
export function useRunData(state: TeamState): RunData | null {
  const { team, observedAt } = state
  const t = useT()
  const run = team?.run
  const freshness = freshnessOf(state)
  const tick = useClock(run?.status === 'running' && freshness === 'remote-current')
  // Never before the copy it is about.
  const now = run ? Math.max(tick, observedAt ?? 0, run.updatedAt) : 0
  // Its graph holds words too: another language starts it anew.
  const last = useRef<{ t: Translate; projection: RunProjection } | null>(null)
  const base = useMemo(
    () => (team ? runData(team, { now: team.run.archived ? null : now, freshness, observedAt, previous: last.current?.t === t ? last.current.projection : null, t }) : null),
    [team, now, freshness, observedAt, t],
  )
  useEffect(() => { last.current = base && { t, projection: base.projection } }, [base, t])
  const { chats, prompt } = useRunChats(run)
  return useMemo(() => base && { ...base, chats, prompt, stats: statsOf(base.run, Object.values(chats), now) }, [base, chats, prompt, now])
}
