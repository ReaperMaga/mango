/**
 * How a step row in a chat reads: what the call did in words, then its command or path dimmed.
 * Plain functions (no Vue, no i18n), so they run in Node tests (tests/toolRows.test.ts).
 */

/** A folder as a shell would have it written after `cd`: quoted or not, with or without a trailing separator. */
const clean = (dir: string) => dir.replace(/[\\/]+$/, '')

/**
 * A command without the `cd <folder> &&` an agent puts in front when `folder` is the chat's own working
 * folder (it is where the command runs anyway). Only a leading one, only into one of `folders`, and only when
 * something follows. `cd /elsewhere && …` stays as written: that is part of what the command does.
 */
export function stripCd(command: string, folders: Array<string | null | undefined>): string {
  const m = /^\s*cd\s+("([^"]*)"|'([^']*)'|(\S+))\s*(?:&&|;)\s*/.exec(command)
  if (!m) return command
  const dir = clean(m[2] ?? m[3] ?? m[4] ?? '')
  const rest = command.slice(m[0].length)
  if (!rest.trim() || !dir) return command
  const ours = folders.some(f => !!f && clean(f) === dir)
  return ours ? rest : command
}

/** An edit's `+N −M` (or a new file's `+N`) as numbers; null for any other summary. */
export function lineCounts(summary: string | undefined): { add: number; del: number | null } | null {
  const m = /^\+(\d+)(?:\s+[−-](\d+))?$/.exec(summary?.trim() ?? '')
  if (!m) return null
  return { add: Number(m[1]), del: m[2] === undefined ? null : Number(m[2]) }
}
