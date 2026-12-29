import { isProvider, type AgentId } from '~/types/chat'
import type { CoordinatorCheck } from '~/types/ipc'
import type { SliceSettings } from '~/types/slices'
import { validBranch } from '~/slices/view'
import type { AgentAuth } from '@/remote/auth'
import { agentsOf } from '@/remote/slices'

/** What stands in the way of a start, each with one way out. Pure: the words and the ways are the screen's. */
export type Obstacle =
  /** The project has a run of either kind that is not over: it goes on there. */
  | { kind: 'run'; id: string }
  | { kind: 'no-git' | 'empty' | 'busy' | 'detached' | 'branch' | 'node' }
  | { kind: 'install' | 'signIn'; agent: AgentId }
  /** Its key never reaches a phone. */
  | { kind: 'provider'; agent: AgentId }

export interface GitFacts {
  repo: boolean
  branch: string | null
  /** There is a commit to make copies from. */
  commit: boolean
  /** A merge or a rebase stopped half way. */
  busy: boolean
  /** Files with changes the run does not see. */
  dirty: number
}

export interface SetupFacts {
  /** The project's run that is not over. */
  open?: string
  /** Null while unknown: a start is not held up by what could not be read, the run says what is wrong. */
  git: GitFacts | null
  check: CoordinatorCheck | null
  auth: readonly AgentAuth[] | null
}

export function obstacles(settings: SliceSettings, { open, git, check, auth }: SetupFacts): Obstacle[] {
  const out: Obstacle[] = []
  if (open) out.push({ kind: 'run', id: open })
  if (git) {
    if (!git.repo) out.push({ kind: 'no-git' })
    else if (!git.commit) out.push({ kind: 'empty' })
    else if (git.busy) out.push({ kind: 'busy' })
    else if (!git.branch && !settings.newBranch) out.push({ kind: 'detached' })
  }
  if (settings.newBranch !== null && !validBranch(settings.newBranch)) out.push({ kind: 'branch' })
  if (check && !check.nodeOk) out.push({ kind: 'node' })
  for (const agent of agentsOf({ settings })) {
    if (isProvider(agent)) out.push({ kind: 'provider', agent })
    else if (check && !check.clis[agent as keyof CoordinatorCheck['clis']]) out.push({ kind: 'install', agent })
    else if (auth?.some(a => a.agent === agent && a.installed && !a.loggedIn)) out.push({ kind: 'signIn', agent })
  }
  return out
}
