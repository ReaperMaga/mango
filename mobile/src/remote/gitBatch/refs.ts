import { hasControl } from '../shell'
import { safeRef } from '../git'

/**
 * A branch or tag name as one git argument: every name git takes for a branch, but nothing it would read as more than a
 * name (`main~2`, `@{u}`, `a:b`). `+main` and `@` are names; where git takes a commit, `@` is HEAD: see `revArg`.
 */
export function refArg(name: string): string {
  const ref = safeRef(name)
  const bad = hasControl(ref) || /[~^:?*[\\]|@\{|\/\/|\/\.|\.lock(?:\/|$)/.test(ref) || /^[./]|[./]$/.test(ref)
  if (bad) throw new Error(`"${ref}" is not a valid branch name`)
  return ref
}

/** A branch or tag as the commit it is on: git reads a plain `@` as HEAD, so the branch of that name says that it is one. */
export function revArg(name: string): string {
  const ref = refArg(name)
  return ref === '@' ? 'heads/@' : ref
}

/** A local branch by its full name, which no tag or remote branch can be taken for. */
export const branchRef = (name: string): string => `refs/heads/${refArg(name)}`

/** A commit by its full id; throws for anything else. */
export function shaArg(sha: string): string {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(sha)) throw new Error('That is not a commit.')
  return sha
}
