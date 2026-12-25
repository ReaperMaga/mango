import type { Thread } from '~/types/chat'
import { buildConflictPrompt } from '~/utils/conflictPrompt'
import { parseEnvPath } from '~/utils/envPath'
import { fileInFolder } from '~/utils/gitLog'
import { workdirOf } from '~/utils/worktrees'
import type { Translate } from '@/i18n'
import type { RemoteBackend } from '@/remote/types'
import { conflictHistory, type StoppedOperation } from '@/remote/gitBatch'
import { useEnvs } from '@/state/envs'
import { usePrefs } from '@/state/prefs'
import { modeForProject, PHONE_AGENTS } from '@/state/prefsModel'
import { readOnlyChat } from '@/state/threadModel'
import { useThreads, type ThreadsState } from '@/state/threads'
import { dirOf } from './work'

/**
 * "Solve with agent" (the desktop's `solveConflicts.ts`): a request worded as the person would write it, sent to the
 * latest chat in the folder or a new one. Only ever on their tap: it spends their quota.
 */

type Backend = Pick<RemoteBackend, 'gitBatch' | 'gitOperation' | 'gitWorktrees' | 'agentsInstalled'>

/** The latest open chat working in `folder` that this phone may write in. */
export function chatForConflicts({ threads, elsewhere }: Pick<ThreadsState, 'threads' | 'elsewhere'>, folder: string): Thread | null {
  return Object.values(threads)
    .filter(t => workdirOf(t) === folder && !t.archived && !t.awaitingWorktree && !readOnlyChat(t) && !elsewhere[t.id])
    .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null
}

/** The project a folder belongs to: itself, or the one it is a linked worktree of. */
async function ownerOf(git: Backend, folder: string): Promise<string> {
  const known = Object.values(useThreads.getState().threads).find(t => t.worktree === folder)
  if (known) return known.projectPath
  const { worktrees } = await git.gitWorktrees(folder)
  const at = worktrees.find(w => w.path === folder)
  return (at && !at.isMain && worktrees.find(w => w.isMain)?.path) || folder
}

async function newChat(git: Backend, folder: string, branch: string | null, tr: Translate): Promise<Thread> {
  const loc = parseEnvPath(folder)
  const env = loc && useEnvs.getState().byId(loc.hostId)
  if (!env) throw new Error(tr('m.tools.envGone'))
  const [project, installed] = await Promise.all([ownerOf(git, folder), git.agentsInstalled(env, loc.instance)])
  const prefs = usePrefs.getState()
  const agent = [prefs.defaultAgent, ...PHONE_AGENTS].find(a => a && installed.includes(a))
  if (!agent) throw new Error(tr('m.tools.noAgents'))
  const threads = useThreads.getState()
  const chat = threads.create({ projectPath: project, agent, mode: modeForProject(prefs, project), branch, fresh: true })
  if (project !== folder) {
    // Before the first message: the agent starts where the conflicts are.
    threads.edit(chat.id, (d) => { d.worktree = folder })
    threads.persist(chat.id)
  }
  return chat
}

/** Ask the agent to resolve the conflicts in `folder`, or only those of the files in `only`. Resolves to the chat that was asked. */
export async function solveConflicts(git: Backend, folder: string, operation: StoppedOperation | null, files: readonly string[], tr: Translate, only: readonly string[] = []): Promise<string> {
  const [history, root] = await Promise.all([
    conflictHistory(git, folder).catch(() => ({ ours: [], theirs: [] })),
    git.gitBatch(folder, [{ args: ['rev-parse', '--show-toplevel'] }]).then(([r]) => (r?.code === 0 ? r.out.replace(/[\r\n]+$/, '') : ''), () => ''),
  ])
  // Paths as the agent sees them from where it runs.
  const shown = (file: string) => (root ? fileInFolder(dirOf(folder), root, file) ?? file : file)
  const text = buildConflictPrompt({ vcs: 'git', operation, files: files.map(shown), only: only.map(shown), ...history })
  const chat = chatForConflicts(useThreads.getState(), folder) ?? await newChat(git, folder, operation?.branch ?? null, tr)
  // As from the composer: a chat that is working gets it as a follow-up.
  void useThreads.getState().send(chat.id, text)
  return chat.id
}
