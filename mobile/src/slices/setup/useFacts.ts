import { useCallback, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import type { CoordinatorCheck } from '~/types/ipc'
import { parseEnvPath } from '~/utils/envPath'
import { backend } from '@/remote'
import type { AgentAuth } from '@/remote/auth'
import { isUnfinished } from '@/remote/slices'
import { messageOf } from '@/screens/names'
import { useEnvs } from '@/state/envs'
import { useSliceRuns } from '@/state/sliceRuns'
import { useTeamRuns } from '@/state/teamRuns'
import { readRuns } from '../sync'
import type { GitFacts } from './obstacles'

/** What the project folder is like, for a run that builds in copies of it. */
async function readGit(path: string): Promise<GitFacts> {
  const state = await backend.gitState(path)
  if (!state.repo) return { repo: false, branch: null, commit: false, busy: false, dirty: 0 }
  const [[head], stopped] = await Promise.all([backend.gitBatch(path, [{ args: ['rev-parse', '-q', '--verify', 'HEAD^{commit}'] }]), backend.gitOperation(path)])
  return { repo: true, branch: state.branch, commit: head?.code === 0, busy: !!stopped, dirty: state.changes.length }
}

/** What the environment has for a run: read as the page opens and each time one comes back to it. */
export function useFacts(path: string) {
  const at = parseEnvPath(path)
  const env = useEnvs(st => st.envs.find(e => e.id === at?.hostId) ?? null)
  const instance = at?.instance
  const [check, setCheck] = useState<CoordinatorCheck | null>(null)
  const [auth, setAuth] = useState<AgentAuth[] | null>(null)
  const [git, setGit] = useState<GitFacts | null>(null)
  const [error, setError] = useState('')
  const slices = useSliceRuns(st => st.runs)
  const teams = useTeamRuns(st => st.runs)

  const read = useCallback(async () => {
    if (!env || !instance) return
    setError('')
    void backend.agentAuth(env, instance).then(setAuth, () => {})
    void readGit(path).then(setGit, () => {})
    void readRuns(path).catch(() => {})
    try {
      setCheck(await backend.coordinatorCheck(path))
    } catch (e) {
      setError(messageOf(e))
    }
  }, [env, instance, path])
  useFocusEffect(useCallback(() => { void read() }, [read]))

  const own = Object.values(slices).filter(s => s.run.projectPath === path).sort((a, b) => b.run.createdAt - a.run.createdAt)
  const old = Object.values(teams).find(({ run }) => run.projectPath === path && !run.archived && run.status !== 'done' && run.status !== 'draft')
  return { env, instance, check, auth, git, error, retry: read, last: own[0]?.run, open: own.find(isUnfinished)?.run.id ?? old?.run.id }
}
