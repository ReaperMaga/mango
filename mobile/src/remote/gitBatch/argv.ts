import { GIT_ENV, GIT_OPTS, gitRead } from '../git'
import type { GitCommand } from './types'

/** Diffs are git's own: no program a repository's settings name runs for them. */
const PLAIN = ['--no-ext-diff', '--no-textconv']

/** A checked read as an argv. */
export function readArgv({ args }: GitCommand): string[] {
  const at = args[0] === 'stash' && args[1] === 'show' ? 2 : ['diff', 'log', 'show'].includes(args[0] ?? '') ? 1 : 0
  return gitRead(at ? [...args.slice(0, at), ...PLAIN, ...args.slice(at)] : args)
}

/** The same from any folder of the repository, when its root is not known yet: one round trip still. */
export const atRoot = (argv: readonly string[]): string[] =>
  ['sh', '-c', 'd=$(git rev-parse --show-toplevel) && cd -- "$d" && exec "$@"', 'mango-git', ...argv]

/** A checked write as an argv. */
export const writeArgv = ({ args }: GitCommand): string[] => ['git', ...GIT_OPTS, ...args]

/** Writes never wait for an editor nobody sees: `merge --continue` and `commit --amend` keep the message there is. */
export const WRITE_ENV: [string, string][] = [...GIT_ENV, ['GIT_EDITOR', 'true']]
