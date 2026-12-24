import { useCallback, useEffect, useMemo, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import type { CoordinatorCheck, GhRepoLink } from '~/types/ipc'
import { parseEnvPath } from '~/utils/envPath'
import { useAgentModels } from '@/agents/models'
import { backend } from '@/remote'
import type { AgentAuth } from '@/remote/auth'
import { messageOf } from '@/screens/names'
import { useEnvs } from '@/state/envs'
import { usePrefs } from '@/state/prefs'
import { newChatDefaults } from '@/state/prefsModel'
import { useTeamRuns } from '@/state/teamRuns'
import { useRunDrafts } from './draft'
import { installedIn } from './start'

/** The project's draft, made when there is none, and what the environment has for it: read as its page opens and each time one comes back to it. */
export function useSetupFacts(path: string) {
  const at = useMemo(() => parseEnvPath(path), [path])
  const env = useEnvs(st => st.envs.find(e => e.id === at?.hostId) ?? null)
  const [check, setCheck] = useState<CoordinatorCheck | null>(null)
  const installed = useMemo(() => installedIn(check), [check])
  const [auth, setAuth] = useState<AgentAuth[] | null>(null)
  const [repo, setRepo] = useState<GhRepoLink | null | undefined>(undefined)
  const [git, setGit] = useState<boolean | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const runs = useTeamRuns(st => st.runs)

  const read = useCallback(async () => {
    if (!env || !at) return
    setError(null)
    // What only locks a choice or warns stays unknown when it cannot be read; Node, the agents and gh decide whether it can start.
    void backend.agentAuth(env, at.instance).then(setAuth, () => {})
    void backend.ghRepo(path).then(setRepo, () => {})
    void backend.gitState(path).then(g => setGit(g.repo), () => {})
    void backend.teamRuns(path).then(list => useTeamRuns.getState().save(list), () => {})
    try {
      setCheck(await backend.coordinatorCheck(path))
    } catch (e) {
      setError(messageOf(e))
    }
  }, [env, at, path])
  useFocusEffect(useCallback(() => { void read() }, [read]))

  // As a new chat here: the agent from Settings, else the first there is, with the model and effort its chats start on.
  const ready = useRunDrafts(st => st.ready)
  const draft = useRunDrafts(st => st.drafts[path])
  const loaded = usePrefs(st => st.loaded)
  const picked = usePrefs(st => st.defaultAgent)
  const chatDefaults = usePrefs(st => st.chatDefaults)
  const agent = picked ?? installed?.[0] ?? 'claude'
  const { models } = useAgentModels(agent, path, 'default', true)
  const { model, effort } = useMemo(() => newChatDefaults({ chatDefaults }, agent, models), [chatDefaults, agent, models])
  useEffect(() => {
    if (ready && loaded && at) useRunDrafts.getState().ensure(path, { agent, model, effort })
  }, [ready, loaded, at, path, agent, model, effort])

  return {
    env, at, draft, check, installed, auth, repo, git, error, retry: read,
    runs: useMemo(() => Object.values(runs).filter(r => r.run.projectPath === path), [runs, path]),
  }
}
