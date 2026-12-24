import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Thread } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import type { GraphLiveState } from '~/types/runGraph'
import { statsOf, type OrchestrationStats } from '~/utils/orchestration'
import { projectRun, type RunProjection } from '~/utils/runGraph'
import { placeShots, runSteps, type RunSteps } from '~/utils/runSteps'
import { captureGroups, capturesOf, type Capture } from '~/utils/runWorkspace'
import type { TeamRun } from '@/remote/teams'
import { shownChat } from '@/screens/projectRows'
import { useThreads } from '@/state/threads'
import type { TeamState } from './useTeam'

/** Everything a view of a run reads, worked out once: the desktop's `RunData` (`composables/runWorkspace.ts`) for the phone. */
export interface RunData {
  path: string
  team: TeamRun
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
  /** This phone may steer it: its environment drives it, or nobody does. Any other run is only looked at. */
  mine: boolean
}

export interface RunDataOptions {
  /** The clock for what is still going on; null for a run that is only looked back at. */
  now: number | null
  freshness: GraphLiveState['freshness']
  observedAt: number | null
  /** The team's chats by persona, as shown. */
  chats?: Record<string, Thread>
  /** The run's last projection: an unchanged graph is kept. */
  previous?: RunProjection | null
}

/** What every view of a run gets: its projection, steps, pictures and numbers. Never changes the record. */
export function runData(team: TeamRun, { now, freshness, observedAt, chats = {}, previous }: RunDataOptions): RunData {
  const { run, driver } = team
  const projection = projectRun(run, { now, freshness, observedAt }, previous)
  const steps = runSteps(run, projection.graph, projection.live)
  const shots = capturesOf(run)
  return {
    path: run.projectPath, team, run, projection, steps, shots,
    groups: captureGroups(shots),
    taken: placeShots(steps, shots),
    chats,
    stats: statsOf(run, Object.values(chats), now ?? run.updatedAt),
    mine: !run.archived && run.settings.where === 'environment' && (driver === 'environment' || driver === null),
  }
}

/** How current the copy shown is: behind while the environment cannot be read, unknown until it was. */
export const freshnessOf = (s: Pick<TeamState, 'offline' | 'failing' | 'observedAt'>): GraphLiveState['freshness'] =>
  s.offline || s.failing ? 'remote-stale' : s.observedAt === null ? 'unknown' : 'remote-current'

/** The team's chats by persona, with the turn another computer has under way. */
export function useRunChats(run: Orchestration | undefined): Record<string, Thread> {
  const members = Object.entries(run?.chats ?? {})
  const chats = useThreads(useShallow(s => members.map(([, id]) => s.threads[id])))
  const far = useThreads(useShallow(s => members.map(([, id]) => s.elsewhere[id])))
  return useMemo(() => {
    const out: Record<string, Thread> = {}
    members.forEach(([persona, id], i) => {
      const chat = chats[i]
      if (chat) out[persona] = shownChat(chat, far[i] ? { [id]: far[i] } : {})
    })
    return out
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
  const run = team?.run
  const freshness = freshnessOf(state)
  const tick = useClock(run?.status === 'running' && freshness === 'remote-current')
  // Never before the copy it is about.
  const now = run ? Math.max(tick, observedAt ?? 0, run.updatedAt) : 0
  const last = useRef<RunProjection | null>(null)
  const base = useMemo(
    () => (team ? runData(team, { now: team.run.archived ? null : now, freshness, observedAt, previous: last.current }) : null),
    [team, now, freshness, observedAt],
  )
  useEffect(() => { last.current = base?.projection ?? null }, [base])
  const chats = useRunChats(run)
  return useMemo(() => base && { ...base, chats, stats: statsOf(base.run, Object.values(chats), now) }, [base, chats, now])
}
