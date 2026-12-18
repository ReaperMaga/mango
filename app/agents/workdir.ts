/**
 * The folder a Claude Code session works in, told apart from a folder its shell only moved to.
 * Plain TypeScript (the adapters and the phone app use it): no Vue, Pinia or Tauri.
 *
 * Claude Code's system/init `cwd` is the session's folder: a worktree it entered (EnterWorktree)
 * and did not leave. It also follows the Bash tool's `cd` inside that folder, so a `cd Assets/Scripts`
 * would read as a move into a worktree named Scripts. A worktree is either one of Claude Code's own
 * (`<repo>/.claude/worktrees/<name>`) or a folder outside the one the session was started in.
 */

/** A path to compare: no trailing separator; a Windows path also in one case and with one kind of separator. */
export const comparable = (p: string) => {
  const t = p.replace(/(?<=.)[\\/]+$/, '')
  return /^[a-z]:/i.test(t) ? t.replace(/\//g, '\\').toLowerCase() : t
}

/**
 * Whether `cwd` is another folder than `spawned`, not just another spelling of it
 * (a trailing separator, a Windows drive letter's case, or macOS's /private/tmp for /tmp).
 */
export function movedFrom(spawned: string, cwd: string): boolean {
  const a = comparable(spawned)
  const b = comparable(cwd)
  return a !== b && b !== `/private${a}`
}

/** `path` is `base` or inside it (macOS may report /tmp as /private/tmp). */
export function isWithin(base: string, path: string): boolean {
  const b = comparable(path)
  return [comparable(base), `/private${comparable(base)}`].some((a) => {
    const sep = /^[a-z]:/i.test(a) ? '\\' : '/'
    return b === a || b.startsWith(a.endsWith(sep) ? a : a + sep)
  })
}

const CLAUDE_TREE = /^(.*)[\\/]\.claude[\\/]worktrees[\\/]([^\\/]+)(?:[\\/]|$)/

/** The Claude Code worktree (`<repo>/.claude/worktrees/<name>`) `path` is in, spelled as in `path`; the innermost one. */
export function claudeWorktreeOf(path: string): { root: string; repo: string } | null {
  const m = CLAUDE_TREE.exec(path)
  if (!m) return null
  const repo = m[1] || path.slice(0, 1)
  const at = m[0].length - (/[\\/]$/.test(m[0]) ? 1 : 0)
  return { root: path.slice(0, at), repo }
}

/**
 * Where a resumed session goes on, from the `cwd` its system/init reports: a folder other than
 * `spawned`, or null when it is still there (a `cd` inside it included).
 */
export function resumedFolder(spawned: string, cwd: string): string | null {
  const tree = claudeWorktreeOf(cwd)?.root
  let folder = cwd
  if (tree) folder = tree
  else if (isWithin(spawned, cwd)) folder = spawned
  else {
    // Started in a Claude Code worktree, left it, then moved about the repository: the repository.
    const repo = claudeWorktreeOf(spawned)?.repo
    if (repo && isWithin(repo, cwd)) folder = repo
  }
  return movedFrom(spawned, folder) ? folder : null
}

/**
 * A `git worktree add` or `git worktree remove` an agent ran in its shell (not through EnterWorktree):
 * the folder as the command wrote it, `dir` from `git -C <dir>`, and for an add the new branch
 * (`-b` / `-B`) and the commit-ish it was made from, when given.
 */
export interface WorktreeCommand {
  op: 'add' | 'remove'
  path: string
  dir: string | null
  branch: string | null
  ref: string | null
}

/**
 * A command line as words, `null` between commands (`;`, `&&`, `|`, a newline, a redirection).
 * Quotes as a POSIX shell or PowerShell takes them, near enough to read paths and branch names: a
 * backslash outside quotes escapes only a space, quote or separator, so `..\mango-x` stays a path.
 */
function shellWords(command: string): (string | null)[] {
  const out: (string | null)[] = []
  let cur = ''
  let inWord = false
  const end = () => {
    if (inWord) out.push(cur)
    cur = ''
    inWord = false
  }
  for (let i = 0; i < command.length;) {
    const c = command[i]!
    if (c === '\'') {
      const close = command.indexOf('\'', i + 1)
      const stop = close < 0 ? command.length : close
      cur += command.slice(i + 1, stop)
      inWord = true
      i = stop + 1
    } else if (c === '"') {
      inWord = true
      i++
      while (i < command.length && command[i] !== '"') {
        if (command[i] === '\\' && '"$`'.includes(command[i + 1] ?? ' ')) i++
        cur += command[i++]
      }
      i++
    } else if (c === '\\' && i + 1 < command.length && /[\s"';&|<>()]/.test(command[i + 1]!)) {
      cur += command[i + 1]
      inWord = true
      i += 2
    } else if (/\s/.test(c)) {
      end()
      if (c === '\n') out.push(null)
      i++
    } else if (';&|()<>'.includes(c)) {
      // `2>&1`: the descriptor's number is no word of the command.
      if ((c === '<' || c === '>') && /^\d+$/.test(cur)) { cur = ''; inWord = false }
      end()
      out.push(null)
      i++
    } else {
      cur += c
      inWord = true
      i++
    }
  }
  end()
  return out
}

/** The `git worktree add` / `remove` calls in a shell command, in order. Words other commands only print (`echo git …`) may come along: what git lists afterwards decides. */
export function worktreeCommands(command: string): WorktreeCommand[] {
  if (!/\bworktree\b/.test(command)) return []
  const w = shellWords(command)
  const found: WorktreeCommand[] = []
  for (let i = 0; i < w.length; i++) {
    if (!/(?:^|[\\/])git(?:\.exe)?$/i.test(w[i] ?? '')) continue
    let j = i + 1
    let dir: string | null = null
    // git's own options before the subcommand: `-C <dir>` matters, `-c <name=value>` takes a value.
    for (; j < w.length && w[j]?.startsWith('-'); j++) {
      if (w[j] === '-C') dir = w[++j] ?? null
      else if (w[j] === '-c') j++
    }
    if (w[j] !== 'worktree' || (w[j + 1] !== 'add' && w[j + 1] !== 'remove')) continue
    const op = w[j + 1] as 'add' | 'remove'
    let branch: string | null = null
    const positional: string[] = []
    let options = true
    for (j += 2; j < w.length && w[j] !== null; j++) {
      const a = w[j]!
      if (options && a === '--') options = false
      else if (options && (a === '-b' || a === '-B')) branch = w[++j] ?? null
      else if (options && a === '--reason') j++
      else if (options && a.startsWith('-') && a.length > 1) continue
      else positional.push(a)
    }
    i = j
    if (!positional[0]) continue
    found.push({ op, path: positional[0], dir, branch: op === 'add' ? branch : null, ref: op === 'add' ? positional[1] ?? null : null })
  }
  return found
}

/**
 * `path` as a command run in `cwd` names it: an absolute path as it is (Git Bash's `/c/Users/…` as
 * `C:\Users\…` when `cwd` is a Windows folder), anything else joined onto `cwd`, `.` and `..` resolved.
 * Null for what can't be known from here (`~`, a variable).
 */
export function resolveIn(cwd: string, path: string): string | null {
  if (/^[~$%]/.test(path)) return null
  const win = /^[a-z]:/i.test(cwd)
  let full: string
  if (/^[a-z]:[\\/]/i.test(path)) full = path
  else if (win && /^\/[a-z](?:\/|$)/i.test(path)) full = `${path[1]!.toUpperCase()}:${path.slice(2) || '\\'}`
  else if (path.startsWith('/') || (win && /^[\\/]/.test(path))) full = path
  else full = `${cwd}/${path}`
  const sep = win || /^[a-z]:/i.test(full) ? '\\' : '/'
  const [head, ...rest] = full.split(/[\\/]+/)
  const parts: string[] = []
  for (const p of rest) {
    if (!p || p === '.') continue
    if (p === '..') parts.pop()
    else parts.push(p)
  }
  return `${head}${sep}${parts.join(sep)}`
}

/** The last folder of a path, whichever separator it uses. */
const leaf = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p

/**
 * The linked worktree in `list` (git's, read after the command) that a `git worktree add` made:
 * the folder it resolved to, else the one on its new branch, else the only one whose folder has its name.
 */
export function addedWorktree<T extends { path: string; branch: string | null }>(
  list: T[], project: string, cmd: WorktreeCommand, resolved: string | null,
): T | null {
  const linked = list.filter(w => movedFrom(project, w.path))
  const at = resolved ? linked.find(w => comparable(w.path) === comparable(resolved)) : undefined
  if (at) return at
  const onBranch = cmd.branch ? linked.find(w => w.branch === cmd.branch) : undefined
  if (onBranch) return onBranch
  const named = linked.filter(w => leaf(w.path) === leaf(cmd.path))
  return named.length === 1 ? named[0]! : null
}

/**
 * Whether a `git worktree remove` took away `worktree`, the folder a chat works in: the command
 * named it (by its folder, or by its name) and git no longer lists it.
 */
export function removedWorktree(list: { path: string }[], worktree: string, cmd: WorktreeCommand, resolved: string | null): boolean {
  if (list.some(w => comparable(w.path) === comparable(worktree))) return false
  return resolved ? comparable(resolved) === comparable(worktree) || leaf(cmd.path) === leaf(worktree) : leaf(cmd.path) === leaf(worktree)
}

/**
 * The working copy a chat saved with `worktree` really works in, for chats older builds moved into a
 * plain folder of their project on a `cd`: such a folder is the project itself (null), and one inside a
 * Claude Code worktree is that worktree. Any other folder is kept as it is.
 */
export function savedWorktree(projectPath: string, worktree: string): string | null {
  if (!movedFrom(projectPath, worktree)) return null
  if (!isWithin(projectPath, worktree)) return worktree
  const tree = claudeWorktreeOf(worktree)
  return tree && isWithin(projectPath, tree.repo) && movedFrom(projectPath, tree.root) ? tree.root : null
}
