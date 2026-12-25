import type { GitChange } from '../types'
import { HEAD, previewFailed, previewGit, type PreviewRepo } from './preview'
import { addCommit, broughtIn, committed, historyOf, moveHead, stops, YOU } from './previewHistory'

/**
 * The Changes screen's git in the web preview: a file staged and then changed again has two diffs, which the mock's
 * one row per file cannot say, so those are kept here. Everything else is read from the mock's changes and their diffs.
 */
interface Two { staged: string; unstaged: string }
const extras = new WeakMap<PreviewRepo, Map<string, Two>>()

/** The mock's checkout edit, its first part staged. */
const PARTLY = 'src/orders/checkout.ts'
const FILE = `diff --git a/${PARTLY} b/${PARTLY}\nindex 3f1c2a9..8b0e4d1 100644\n--- a/${PARTLY}\n+++ b/${PARTLY}\n`
const SPLIT: Two = {
  staged: `${FILE}@@ -12,5 +12,5 @@ export async function checkout(cart: Cart, customer: Customer) {
   const total = priceOf(cart)
-  if (total <= 0) throw new Error('Empty cart')
+  if (total <= 0) throw new CheckoutError('empty-cart')
   const payment = await charge(customer, total)
   return createOrder(cart, payment)
 }
@@ -30,0 +31,4 @@
+
+export class CheckoutError extends Error {
+  constructor(readonly reason: 'empty-cart' | 'out-of-stock') { super(reason) }
+}
`,
  unstaged: `${FILE}@@ -12,6 +12,13 @@ export async function checkout(cart: Cart, customer: Customer) {
   const total = priceOf(cart)
   if (total <= 0) throw new CheckoutError('empty-cart')
-  const payment = await charge(customer, total)
-  return createOrder(cart, payment)
+  const reserved = await reserveStock(cart)
+  try {
+    const payment = await charge(customer, total, { idempotencyKey: cart.id })
+    return await createOrder(cart, payment)
+  } catch (err) {
+    await releaseStock(reserved)
+    throw err
+  }
 }
`,
}

/** The files that are staged and changed again since, by path. */
function twoOf(repo: PreviewRepo): Map<string, Two> {
  let two = extras.get(repo)
  if (!two) {
    extras.set(repo, two = new Map())
    const c = repo.changes.find(x => x.path === PARTLY)
    if (c && !c.staged && c.kind === 'modified') {
      c.staged = true
      two.set(PARTLY, SPLIT)
    }
  }
  return two
}

const lines = (diff: string, sign: '+' | '-') => diff.split('\n').filter(l => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).length

/** The files a command names after `--`, as the mock has them. */
function named(repo: PreviewRepo, args: readonly string[]): GitChange[] {
  const paths = args.slice(args.indexOf('--') + 1).map(p => p.replace(/^\.\//, ''))
  return args.includes('--') ? repo.changes.filter(c => paths.includes(c.path)) : repo.changes
}
const drop = (repo: PreviewRepo, gone: readonly GitChange[]) => {
  repo.changes = repo.changes.filter(c => !gone.includes(c))
  for (const c of gone) delete repo.diffs[c.path]
}

/** A change as a record of `git status --porcelain=v2 -z`, a file with both sides as `MM`. */
function record(c: GitChange, both: boolean): string {
  const at = '0'.repeat(40)
  if (c.kind === 'untracked') return `? ${c.path}\0`
  if (c.kind === 'conflicted') return `u UU N... 100644 100644 100644 100644 ${at} ${at} ${at} ${c.path}\0`
  const letter = { modified: 'M', added: 'A', deleted: 'D', renamed: 'R' }[c.kind]
  const fields = `${c.staged ? letter : '.'}${both ? 'M' : c.staged ? '.' : letter} N... 100644 100644 100644 ${at} ${at}`
  return c.kind === 'renamed' ? `2 ${fields} R100 ${c.path}\0${c.from ?? c.path}\0` : `1 ${fields} ${c.path}\0`
}

previewGit('status', (repo, args) => {
  const two = twoOf(repo)
  // Without such a file the mock's own answer does.
  if (!two.size || !args.includes('-z')) return null
  const head = [
    `# branch.oid ${repo.head ?? HEAD}`, `# branch.head ${repo.branch ?? '(detached)'}`,
    ...(repo.upstream && repo.branch ? [`# branch.upstream origin/${repo.branch}`, `# branch.ab +${repo.ahead} -${repo.behind}`] : []),
  ]
  return `${head.join('\0')}\0${repo.changes.map(c => record(c, two.has(c.path))).join('')}`
})

previewGit('diff', (repo, args) => {
  const two = twoOf(repo)
  const cached = args.includes('--cached')
  if (args.includes('--name-status')) return repo.changes.filter(c => c.staged && c.kind === 'renamed').map(c => `R080\0${c.from}\0${c.path}\0`).join('')
  // Only the working copy against the index, and the index against the last commit.
  if (args.some((a, i) => !a.startsWith('-') && i > 0 && i < (args.includes('--') ? args.indexOf('--') : Infinity))) return null
  const side = (c: GitChange) => {
    const both = two.get(c.path)
    if (both) return cached ? both.staged : both.unstaged
    return c.staged === cached && c.kind !== 'untracked' ? repo.diffs[c.path] ?? null : null
  }
  if (!args.includes('--numstat')) return named(repo, args).map(side).join('')
  return repo.changes.map((c) => {
    const diff = side(c)
    if (diff === null) return ''
    const [add, del] = two.has(c.path) || c.additions === null ? [lines(diff, '+'), lines(diff, '-')] : [c.additions, c.deletions ?? 0]
    return c.kind === 'renamed' ? `${add}\t${del}\t\0${c.from}\0${c.path}\0` : `${add}\t${del}\t${c.path}\0`
  }).join('')
})
// What is in conflict, and one side of it, are the operation's to answer.
previewGit('ls-files', (repo, args) => (args.includes('-u') ? null : named(repo, args).filter(c => c.kind !== 'untracked').map(c => `${c.path}\0`).join('')))

previewGit('add', (repo, args) => {
  const two = twoOf(repo)
  const files = named(repo, args)
  if (args.includes('--') && !files.length) return previewFailed('fatal: pathspec did not match any files', 128)
  for (const c of files) {
    two.delete(c.path)
    c.staged = true
    if (c.kind === 'untracked') c.kind = 'added'
    else if (c.kind === 'conflicted') c.kind = 'modified'
  }
  return ''
})

previewGit('restore', (repo, args) => {
  if (args.includes('--ours') || args.includes('--theirs')) return null
  const two = twoOf(repo)
  const files = named(repo, args)
  if (args.includes('--staged') && args.includes('--worktree')) drop(repo, files)
  else if (args.includes('--worktree')) {
    for (const c of files) {
      const both = two.get(c.path)
      if (!both) { drop(repo, [c]); continue }
      two.delete(c.path)
      repo.diffs[c.path] = both.staged
      Object.assign(c, { additions: lines(both.staged, '+'), deletions: lines(both.staged, '-') })
    }
  } else {
    for (const c of files) {
      two.delete(c.path)
      c.staged = false
      if (c.kind === 'added') c.kind = 'untracked'
      else if (c.kind === 'renamed') {
        // Out of the index a rename is a new file and a deleted one.
        repo.changes.push({ path: c.from ?? c.path, kind: 'deleted', staged: false, additions: 0, deletions: null })
        c.kind = 'untracked'
        delete c.from
      }
    }
  }
  return ''
})
previewGit('clean', (repo, args) => {
  drop(repo, named(repo, args).filter(c => c.kind === 'untracked'))
  return ''
})

previewGit('commit', (repo, args, stdin) => {
  const two = twoOf(repo)
  const h = historyOf(repo)
  const amend = args.includes('--amend')
  const stop = stops.get(repo)
  const merged = stop?.op.kind === 'merge' ? stop.target : null
  if (amend && stop) return previewFailed(`fatal: You are in the middle of a ${stop.op.kind} -- cannot amend.`, 128)
  if (repo.changes.some(c => c.kind === 'conflicted')) return previewFailed('error: Committing is not possible because you have unmerged files.', 128)
  const staged = repo.changes.filter(c => c.staged)
  if (!staged.length && !amend && !merged) return previewFailed('nothing to commit')
  if (!amend && !stdin?.trim()) return previewFailed('Aborting commit due to empty commit message.')

  const last = repo.empty ? undefined : h.commits.get(repo.head!)
  const [subject = '', ...rest] = (stdin?.trim() || [last?.subject, last?.body].join('\n\n')).split('\n')
  const now = staged.map(committed)
  const kept = amend ? last?.files.filter(f => !now.some(n => n.path === f.path)) ?? [] : merged ? broughtIn(h, repo.head!, merged).filter(f => !now.some(n => n.path === f.path)) : []
  const diffs = Object.fromEntries(staged.flatMap((c) => { const diff = two.get(c.path)?.staged ?? repo.diffs[c.path]; return diff ? [[c.path, diff]] : [] }))
  // The mock knows no size for a new file, or for one of two sides: its diff has it.
  const sized = now.map(f => (two.has(f.path) || f.added === null ? { ...f, added: lines(diffs[f.path] ?? '', '+'), deleted: lines(diffs[f.path] ?? '', '-') } : f))
  const id = addCommit(h, {
    parents: amend ? last?.parents ?? [] : [...(last ? [last.hash] : []), ...(merged ? [merged] : [])],
    author: amend ? last?.author ?? YOU : YOU, subject, body: rest.join('\n').trim(), files: [...sized, ...kept], diffs: { ...(amend ? last?.diffs : {}), ...diffs },
  })
  for (const c of staged) {
    const both = two.get(c.path)
    if (!both) { drop(repo, [c]); continue }
    repo.diffs[c.path] = both.unstaged
    Object.assign(c, { staged: false, additions: lines(both.unstaged, '+'), deletions: lines(both.unstaged, '-') })
  }
  two.clear()
  if (merged) stops.delete(repo)
  const { ahead } = repo
  repo.empty = false
  moveHead(h, repo, id)
  // The commit it replaces is not counted twice; one that was pushed is now the remote's alone.
  if (amend && repo.upstream) Object.assign(repo, { ahead: Math.max(ahead, 1), behind: repo.behind + (ahead ? 0 : 1) })
  return ''
})
previewGit('var', () => 'You <you@example.com> 1700000000 +0000\n')
