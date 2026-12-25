import type { RemoteBackend } from '../types'
import { chosenRemote, parseRemotes } from '../github'
import { saidBy } from './operation'
import { refArg } from './refs'
import type { GitCommand, GitResult } from './types'

/**
 * Why no pull request can be opened from the branch checked out (the desktop's `prBlocked`), read before anything is
 * pushed. The desktop compares a worktree with the branch it was made from; the phone's go into the repository's default
 * branch, so that one is the base here, as the remote last showed it. Null: nothing speaks against it.
 */
export type RequestBlock = { why: 'noRemote' | 'detached' } | { why: 'onBase' | 'nothingNew'; base: string }

const ok = (r: GitResult | undefined): r is GitResult => r?.code === 0
const line = (r: GitResult | undefined) => (ok(r) ? r.out.trim() : '')
const SYMREFS = '--format=%(refname) %(symref)'
/** Where a remote says which branch is its default, and what that is called where it never did. */
const DEFAULTS: GitCommand = { args: ['for-each-ref', SYMREFS, 'refs/remotes/*/HEAD', 'refs/remotes/*/main', 'refs/remotes/*/master'] }

export async function requestBlock(git: Pick<RemoteBackend, 'gitBatch'>, path: string): Promise<RequestBlock | null> {
  const [head, list, urls, defaults, preferred] = await git.gitBatch(path, [
    { args: ['symbolic-ref', '-q', 'HEAD'] }, { args: ['remote'] }, { args: ['remote', '-v'] }, DEFAULTS, { args: ['config', '--get', 'remote.pushDefault'] },
  ])
  if (!ok(list)) throw new Error(saidBy(list!, 'git remote'))
  const names = list.out.split('\n').filter(Boolean)
  const usual = names.includes('origin') ? 'origin' : names[0]
  if (!usual) return { why: 'noRemote' }
  const branch = line(head).replace(/^refs\/heads\//, '')
  if (!branch) return { why: 'detached' }

  const remote = chosenRemote(parseRemotes(urls!.out))?.name ?? usual
  const at = `refs/remotes/${remote}/`
  const refs = new Map(line(defaults).split('\n').map(l => l.split(' ') as [string, string | undefined]))
  const into = refs.get(`${at}HEAD`) || [`${at}main`, `${at}master`].find(ref => refs.has(ref))
  // Never fetched: the forge knows better.
  if (!into?.startsWith(at)) return null
  const base = into.slice(at.length)
  const [own, count] = await git.gitBatch(path, [
    { args: ['config', '--get', `branch.${refArg(branch)}.remote`] }, { args: ['rev-list', '--count', `${into}..HEAD`] },
  ])
  // From a fork, its `main` may go into the other repository's.
  const pushedTo = line(preferred) || line(own) || usual
  if (branch === base && pushedTo === remote) return { why: 'onBase', base }
  return ok(count) && line(count) === '0' ? { why: 'nothingNew', base } : null
}
