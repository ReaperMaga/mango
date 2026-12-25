import type { StoppedOperation } from './operation'
import { BRANCH_FORMAT } from './branches'
import './changesPreview'
import { HEAD, previewFailed, previewGit, previewOk, type PreviewRepo } from './preview'
import {
  addCommit, before, between, blank, broughtIn, goTo, historyOf, HOUR, JONAS, MARA, moveHead, PRIYA, resolve, setHistory, stops, TOMAS, writePast,
  type Commit, type History, type HistoryFile, type Stop,
} from './previewHistory'
import type { GitChange } from '../types'

/**
 * The preview's branches: what `branches.ts` and `operation.ts` ask, answered from its made-up history. In `shop-api`
 * (on `feat/orders`) `feat/receipts` merges cleanly, `feat/pricing` stops on three conflicts (one no text), `spike/…` is not merged and
 * `fix/rounding` is checked out in a worktree.
 */

/** `?git=merge|rebase`: `shop-api` starts in the middle of one. */
export type PreviewGitState = 'merge' | 'rebase'
export function parsePreviewGit(search: string | undefined): PreviewGitState | null {
  const value = new URLSearchParams(search ?? '').get('git')
  return value === 'merge' || value === 'rebase' ? value : null
}
export const pagePreviewGit = parsePreviewGit((globalThis as { location?: { search?: string } }).location?.search)

/** Which other working tree has the branch checked out. */
const heldBy = (repo: PreviewRepo, name: string) => (repo.trees?.() ?? []).find(t => t.repo !== repo && t.repo.branch === name)

/* ---------- the story of shop-api ---------- */

const RATES = 'src/pricing/rates.ts'
const DISCOUNTS = 'src/pricing/discounts.ts'
const LEGACY = 'src/legacy/cart.ts'
const PHOTO = 'assets/price-list.png'
const LONG = 'spike/full-text-search-across-orders-customers-and-refunds-with-typo-tolerance'

const discounts = (rule: string) => `diff --git a/${DISCOUNTS} b/${DISCOUNTS}
--- a/${DISCOUNTS}
+++ b/${DISCOUNTS}
@@ -8,5 +8,5 @@ export function discountFor(order: Order) {
   const member = order.customer.memberSince !== null
-  return member ? 0.05 : 0
+  ${rule}
 }
`
const DIFFS: Record<string, string> = {
  [DISCOUNTS]: `diff --cc ${DISCOUNTS}
index 3f1c2a9,8b0e4d1..0000000
--- a/${DISCOUNTS}
+++ b/${DISCOUNTS}
@@@ -8,5 -8,5 +8,9 @@@ export function discountFor(order: Order) {
    const member = order.customer.memberSince !== null
++<<<<<<< HEAD
 +  return member && order.total > 50 ? 0.05 : 0
++=======
+   return member ? rates.member : rates.guest
++>>>>>>> feat/pricing
  }
`,
  [LEGACY]: `* Unmerged path ${LEGACY}\n`,
  // No text: git leaves our version in the folder and says nothing about the lines.
  [PHOTO]: `diff --cc ${PHOTO}\nindex 5d1f0c2,a90b7e4..0000000\nBinary files differ\n`,
  [RATES]: `diff --git a/${RATES} b/${RATES}
new file mode 100644
--- /dev/null
+++ b/${RATES}
@@ -0,0 +1,2 @@
+/** Discounts by customer, as a share of the order. */
+export const rates = { member: 0.08, guest: 0 }
`,
}

const file = (path: string, added: number, deleted: number, status: HistoryFile['status'] = 'M'): HistoryFile => ({ path, status, added, deleted })

/** Give `shop-api` its branches, on top of the shop's past, and stop it in the middle of something when asked. */
export function seedBranches(repo: PreviewRepo, state: PreviewGitState | null): void {
  const h: History = { ...blank(), clashing: new Set(['feat/pricing']) }
  const { main: past } = writePast(h, 230 * HOUR)
  const add = (parent: string, author: string, subject: string, hoursAgo: number, files: HistoryFile[], hash?: string) =>
    addCommit(h, { parents: [parent], author, subject, time: Date.now() - hoursAgo * HOUR, files, ...(hash ? { hash } : {}) })

  const sdk = add(past.at(-1)!, JONAS, 'Charge through the new payment SDK', 200, [file('src/payments/charge.ts', 52, 30), file('src/payments/client.ts', 24, 9), file('package.json', 2, 2)])
  const base = add(sdk, JONAS, 'Run CI on Node 24', 120, [file('.github/workflows/ci.yml', 4, 4), file('package.json', 2, 2)])
  const refund = add(base, MARA, 'Refund an order in full, once', 30, [file('src/orders/refund.ts', 44, 0, 'A'), file('src/payments/charge.ts', 9, 4), file('tests/refund.test.ts', 8, 0, 'A')])
  const orders = add(refund, MARA, 'Reserve stock before charging', 5, [file('src/orders/checkout.ts', 21, 9), file('src/stock/reserve.ts', 13, 0)], HEAD)
  const main = add(base, TOMAS, 'Report the version on /health', 48, [file('src/health.ts', 5, 1), file('tests/health.test.ts', 2, 1)])
  const pdf = add(base, PRIYA, 'Render a receipt as PDF', 28, [file('src/receipts/pdf.ts', 70, 0, 'A'), file('src/receipts/template.ts', 22, 0, 'A'), file('package.json', 4, 0)])
  const receipts = add(pdf, PRIYA, 'Email the receipt after payment', 20, [file('src/receipts/mail.ts', 33, 0, 'A'), file('src/payments/webhook.ts', 8, 5)])
  const cart = add(base, TOMAS, 'Drop the legacy cart', 70, [file(LEGACY, 0, 9, 'D')])
  const table = add(cart, TOMAS, 'Read discounts from a table', 55, [file(RATES, 2, 0, 'A'), file(DISCOUNTS, 20, 8), { path: PHOTO, status: 'M', added: null, deleted: null }])
  const pricing = add(table, TOMAS, 'Give members 8 %', 52, [file(RATES, 1, 1)])
  const early = past.findLast(id => h.commits.get(id)!.time < Date.now() - 610 * HOUR)!
  const heads: Record<string, string> = {
    'feat/orders': orders, main, 'feat/receipts': receipts, 'feat/pricing': pricing, 'chore/node-24': base,
    'fix/rounding': add(main, JONAS, 'Round totals half to even', 9, [file('src/pricing/round.ts', 11, 3), file('tests/round.test.ts', 7, 0)]),
    [LONG]: add(early, PRIYA, 'Try trigram search', 610, [file('src/search/trigrams.ts', 186, 0, 'A'), file('src/search/index.ts', 54, 12)]),
  }
  for (const [name, id] of Object.entries(heads)) h.refs.set(`refs/heads/${name}`, id)
  for (const name of ['feat/orders', 'main', 'feat/pricing']) h.refs.set(`refs/remotes/origin/${name}`, heads[name]!)
  h.refs.set('refs/remotes/origin/feat/export', add(base, JONAS, 'Export orders as CSV', 90, [file('src/orders/export.ts', 96, 0, 'A'), file('src/orders/index.ts', 6, 2), file('tests/export.test.ts', 28, 0, 'A')]))
  h.waiting.set('refs/remotes/origin/feat/orders', add(orders, PRIYA, 'Name the reason a checkout failed', 1, [file('src/orders/checkout.ts', 9, 4), file('tests/checkout.test.ts', 6, 0)]))
  for (const name of ['feat/orders', 'main', 'feat/pricing']) h.tracks.set(name, { gone: false, ahead: 0, behind: 0 })
  h.tracks.set('chore/node-24', { gone: true, ahead: 0, behind: 0 })
  repo.branches.splice(0, repo.branches.length, ...Object.keys(heads))
  repo.head = orders
  setHistory(repo, h)
  if (state === 'merge') stopMerge(h, repo, 'feat/pricing', pricing)
  if (state === 'rebase') stopRebase(h, repo, 'feat/pricing', pricing, { step: 2, steps: 2, later: [] })
}

/* ---------- operations ---------- */

/** What is in progress in the folder, as `RemoteBackend.gitOperation` answers. */
export function previewOperation(repo: PreviewRepo): StoppedOperation | null {
  const stop = stops.get(repo)
  return stop ? { ...stop.op } : null
}

const conflicted = (repo: PreviewRepo) => repo.changes.filter(c => c.kind === 'conflicted')

function conflictIn(repo: PreviewRepo, files: readonly string[]): void {
  repo.changes = [
    ...repo.changes.filter(c => !files.includes(c.path)),
    ...files.map((path): GitChange => ({ path, kind: 'conflicted', staged: false, additions: null, deletions: null })),
  ]
  for (const f of files) repo.diffs[f] = DIFFS[f] ?? ''
}

const snapshot = (repo: PreviewRepo): Stop['before'] =>
  ({ branch: repo.branch, head: repo.head!, changes: repo.changes.map(c => ({ ...c })), diffs: { ...repo.diffs } })

function stopMerge(h: History, repo: PreviewRepo, name: string, target: string): void {
  const op: StoppedOperation = {
    kind: 'merge', branch: repo.branch, incoming: name, commit: null, subject: null, step: null, steps: null,
    message: mergeMessage(repo, name), revs: ['HEAD', target],
  }
  stops.set(repo, { op, target, before: snapshot(repo), later: [] })
  repo.changes = [...repo.changes, { path: RATES, kind: 'added', staged: true, additions: 2, deletions: 0 }]
  repo.diffs[RATES] = DIFFS[RATES]!
  conflictIn(repo, [DISCOUNTS, LEGACY, PHOTO])
}

function stopRebase(h: History, repo: PreviewRepo, name: string, target: string, at: { step: number; steps: number; later: string[][] }): void {
  const from = repo.head!
  const applying = between(h, target, from).at(-at.step)
  const subject = applying?.subject ?? null
  const op: StoppedOperation = {
    kind: 'rebase', branch: repo.branch, incoming: name, commit: applying?.hash.slice(0, 7) ?? null, subject, step: at.step, steps: at.steps,
    message: subject, revs: [target, from],
  }
  stops.set(repo, { op, target, before: snapshot(repo), later: at.later })
  goTo(h, repo, null, target)
  conflictIn(repo, [DISCOUNTS, LEGACY, PHOTO])
}

const mergeMessage = (repo: PreviewRepo, name: string) => `Merge branch '${name}'${repo.branch && repo.branch !== 'main' ? ` into ${repo.branch}` : ''}`

/** A merge commit of HEAD and `target`. */
const mergeIn = (h: History, repo: PreviewRepo, target: string, message: string) =>
  moveHead(h, repo, addCommit(h, { parents: [repo.head!, target], subject: message, files: broughtIn(h, repo.head!, target) }))

/** The branch's own commits again, on top of `target`. */
function rebaseOn(h: History, repo: PreviewRepo, from: string, target: string): void {
  let tip = target
  for (const { hash: _, ...c } of between(h, target, from).filter(c => c.parents.length < 2).reverse()) tip = addCommit(h, { ...c, parents: [tip], time: Date.now() })
  moveHead(h, repo, tip)
}

/** `--abort`, `--continue` and `--skip` of whatever is in progress; null for anything else. */
function stepOf(kind: string) {
  return (repo: PreviewRepo, args: readonly string[]) => {
    const how = args.find(a => a === '--abort' || a === '--continue' || a === '--skip')
    if (!how) return null
    const h = historyOf(repo)
    const stop = stops.get(repo)
    if (!stop || stop.op.kind !== kind) return previewFailed(`fatal: no ${kind} in progress`, 128)
    if (how === '--abort') {
      stops.delete(repo)
      const { branch, head, changes, diffs } = stop.before
      if (kind === 'rebase') goTo(h, repo, branch, head)
      Object.assign(repo, { changes, diffs })
      return ''
    }
    if (how === '--continue' && conflicted(repo).length) return previewFailed('error: you must resolve all conflicts first')
    repo.changes = stop.before.changes.map(c => ({ ...c }))
    const next = stop.later.shift()
    if (kind === 'rebase' && next) {
      const step = stop.op.step! + 1
      const applying = between(h, stop.target, stop.before.head).at(-step)
      const subject = applying?.subject ?? null
      stop.op = { ...stop.op, step, commit: applying?.hash.slice(0, 7) ?? null, subject, message: subject }
      conflictIn(repo, next)
      return previewFailed('CONFLICT (content): merge conflict')
    }
    stops.delete(repo)
    if (kind === 'rebase') {
      goTo(h, repo, stop.before.branch, stop.before.head)
      rebaseOn(h, repo, stop.before.head, stop.target)
    } else if (kind === 'merge') mergeIn(h, repo, stop.target, stop.op.message ?? 'Merge')
    return ''
  }
}
for (const kind of ['merge', 'rebase', 'cherry-pick', 'revert']) previewGit(kind, stepOf(kind))

/** The one name a command is given. */
const named = (args: readonly string[]) => args.slice(1).filter(a => !a.startsWith('-'))
const busy = (repo: PreviewRepo) => (stops.has(repo) ? previewFailed(`fatal: a ${stops.get(repo)!.op.kind} is in progress. Finish or abort it first.`, 128) : null)

previewGit('merge', (repo, args) => {
  const [name] = named(args)
  if (!name) return null
  const h = historyOf(repo)
  const target = resolve(h, repo, name)
  if (!target) return previewFailed(`merge: ${name} - not something we can merge`)
  if (busy(repo)) return busy(repo)
  if (!between(h, repo.head!, target).length) return 'Already up to date.\n'
  if (h.clashing.has(name)) {
    stopMerge(h, repo, name, target)
    return previewFailed('Automatic merge failed; fix conflicts and then commit the result.')
  }
  if (between(h, target, repo.head!).length) mergeIn(h, repo, target, mergeMessage(repo, name))
  else moveHead(h, repo, target)
  return ''
})

previewGit('rebase', (repo, args) => {
  const [name] = named(args)
  if (!name || args.length > 2) return null
  const h = historyOf(repo)
  const target = resolve(h, repo, name)
  if (!target) return previewFailed(`fatal: invalid upstream '${name}'`, 128)
  if (busy(repo)) return busy(repo)
  if (repo.changes.some(c => c.kind !== 'untracked')) return previewFailed('error: cannot rebase: You have unstaged changes.\nerror: Please commit or stash them.')
  if (!between(h, repo.head!, target).length) return ''
  const steps = between(h, target, repo.head!).length
  if (h.clashing.has(name) && steps) {
    stopRebase(h, repo, name, target, { step: 1, steps, later: steps > 1 ? [[DISCOUNTS]] : [] })
    return previewFailed('CONFLICT (content): merge conflict')
  }
  rebaseOn(h, repo, repo.head!, target)
  return ''
})

/* ---------- one side of a conflicted file ---------- */

const stuck = (repo: PreviewRepo, args: readonly string[]) => {
  const file = args.at(-1)!.replace(/^\.\//, '')
  return args.at(-2) === '--' ? conflicted(repo).find(c => c.path === file) : undefined
}

previewGit('ls-files', (repo, args) => {
  if (!args.includes('-u')) return null
  const at = stuck(repo, args)
  // What comes in deleted the old cart: it has no third stage.
  const stages = at ? (at.path === LEGACY ? [1, 2] : [1, 2, 3]) : []
  return stages.map(n => `100644 ${HEAD} ${n}\t${at!.path}\0`).join('')
})

// Its versions in the index, as `takenWhole` compares them.
const version = (repo: PreviewRepo, arg: string | undefined) => {
  const [, n, path] = /^:([1-3]):(.+)$/.exec(arg ?? '') ?? []
  return path !== undefined && conflicted(repo).some(c => c.path === path) && !(path === LEGACY && n === '3') ? path : null
}
previewGit('cat-file', (repo, args) => (args[1] !== '-s' ? null : version(repo, args[2]) ? '2048\n' : previewFailed('fatal: path is not in the index', 128)))

previewGit('restore', (repo, args) => {
  const side = args.find(a => a === '--ours' || a === '--theirs')
  const at = side && stuck(repo, args)
  if (!side) return null
  if (!at) return previewFailed('error: pathspec did not match any file(s) known to git')
  repo.diffs[at.path] = at.path === DISCOUNTS ? discounts(side === '--ours' ? 'return member && order.total > 50 ? 0.05 : 0' : 'return member ? rates.member : rates.guest') : ''
  return ''
})

previewGit('rm', (repo, args) => {
  const at = stuck(repo, args)
  if (!at) return null
  Object.assign(at, { kind: 'deleted', staged: true, additions: 0, deletions: 9 })
  repo.diffs[at.path] = `diff --git a/${at.path} b/${at.path}\ndeleted file mode 100644\n--- a/${at.path}\n+++ /dev/null\n`
  return ''
})

/* ---------- branches ---------- */

previewGit('switch', (repo, args) => {
  const h = historyOf(repo)
  if (busy(repo)) return busy(repo)
  const [name, from] = named(args)
  if (args.includes('--detach')) {
    const id = resolve(h, repo, name ?? 'HEAD')
    if (!id) return previewFailed(`fatal: invalid reference: ${name}`, 128)
    goTo(h, repo, null, id)
    return ''
  }
  if (!name) return null
  const ref = `refs/heads/${name}`
  if (args.includes('--create')) {
    const failed = makeBranch(h, repo, name, from)
    if (failed) return failed
  } else if (!h.refs.has(ref)) return previewFailed(`fatal: invalid reference: ${name}`, 128)
  const held = heldBy(repo, name)
  if (held) return previewFailed(`fatal: '${name}' is already used by worktree at '${held.dir}'`, 128)
  goTo(h, repo, name, h.refs.get(ref)!)
  return ''
})

function makeBranch(h: History, repo: PreviewRepo, name: string, from = 'HEAD') {
  if (h.refs.has(`refs/heads/${name}`)) return previewFailed(`fatal: a branch named '${name}' already exists`, 128)
  const id = resolve(h, repo, from)
  if (!id) return previewFailed(`fatal: not a valid object name: '${from}'`, 128)
  h.refs.set(`refs/heads/${name}`, id)
  if (h.refs.has(`refs/remotes/${from.replace(/^refs\/remotes\//, '')}`)) h.tracks.set(name, { gone: false, ahead: 0, behind: 0 })
  repo.branches.push(name)
  return null
}

previewGit('branch', (repo, args) => {
  const h = historyOf(repo)
  const [name, to] = named(args)
  if (!name) return null
  const [ref, option] = [`refs/heads/${name}`, args.find(a => a.startsWith('-'))]
  if (option === undefined) return makeBranch(h, repo, name, to) ?? ''
  if (!h.refs.has(ref)) return previewFailed(`error: branch '${name}' not found`)
  if (option === '-m' && to) {
    if (h.refs.has(`refs/heads/${to}`) && to !== name) return previewFailed(`fatal: a branch named '${to}' already exists`, 128)
    const [id, track] = [h.refs.get(ref)!, h.tracks.get(name)]
    const tree = repo.branch === name ? { repo } : heldBy(repo, name)
    forget(h, repo, name)
    h.refs.set(`refs/heads/${to}`, id)
    if (track) h.tracks.set(to, track)
    repo.branches.push(to)
    if (tree) tree.repo.branch = to
    return ''
  }
  if (option !== '-d' && option !== '-D') return null
  const dir = repo.branch === name ? repo.dir : heldBy(repo, name)?.dir
  if (dir !== undefined) return previewFailed(`error: cannot delete branch '${name}' used by worktree at '${dir}'`)
  const upstream = h.refs.get(`refs/remotes/origin/${name}`)
  if (option === '-d' && between(h, h.tracks.get(name) && upstream ? upstream : repo.head!, h.refs.get(ref)!).length) {
    return previewFailed(`error: the branch '${name}' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D ${name}'`)
  }
  forget(h, repo, name)
  return ''
})

function forget(h: History, repo: PreviewRepo, name: string): void {
  h.refs.delete(`refs/heads/${name}`)
  h.tracks.delete(name)
  repo.branches.splice(repo.branches.indexOf(name), 1)
}

/* ---------- reads ---------- */

previewGit('remote', (repo, args) => (args.length === 1 ? 'origin\n' : args[1] === '-v' ? `origin\thttps://github.com/acme/${repo.dir?.split('/').at(-1) ?? 'app'}.git (fetch)\n` : null))
// Nothing is set here.
previewGit('config', () => previewFailed(''))
previewGit('check-ref-format', (_repo, args) => (/[\s~^:?*[\\]|\.\.|\/$|\.lock$/.test(args.at(-1)!) ? previewFailed('') : `${args.at(-1)}\n`))
previewGit('show-ref', (repo, args) => (args.includes('--verify') ? (historyOf(repo).refs.has(args.at(-1)!) ? '' : previewFailed('')) : null))
previewGit('worktree', (repo, args) => (args[1] === 'list'
  ? (repo.trees?.() ?? [{ dir: repo.dir ?? '/', repo }]).map((t) => {
      historyOf(t.repo)
      return [`worktree ${t.dir}`, `HEAD ${t.repo.head}`, t.repo.branch ? `branch refs/heads/${t.repo.branch}` : 'detached', '', ''].join('\0')
    }).join('')
  : null))

previewGit('rev-parse', (repo, args) => (args.includes('--show-toplevel') ? `${repo.dir ?? '/'}\n` : null))

previewGit('for-each-ref', (repo, args) => {
  const h = historyOf(repo)
  // What `requestBlock` asks: `main` is the default branch.
  if (args.includes('--format=%(refname) %(symref)')) return h.refs.has('refs/remotes/origin/main') ? 'refs/remotes/origin/HEAD refs/remotes/origin/main\nrefs/remotes/origin/main \n' : ''
  const wanted = args.slice(1).filter(a => !a.startsWith('-'))
  const refs = [...h.refs].filter(([ref]) => wanted.some(w => ref.startsWith(`${w}/`)))
  if (args.includes('--format=%(refname)')) return refs.map(([ref]) => `${ref}\n`).join('')
  if (args.includes('--format=%(objectname) %(refname)')) return refs.map(([ref, id]) => `${id} ${ref}\n`).join('')
  if (!args.includes(BRANCH_FORMAT)) return null
  const time = (id: string) => h.commits.get(id)?.time ?? 0
  return refs.sort((a, b) => time(b[1]) - time(a[1])).map(([ref, id]) => {
    const name = ref.replace(/^refs\/(heads|remotes)\//, '')
    const local = ref.startsWith('refs/heads/')
    const track = !local ? undefined : name !== repo.branch ? h.tracks.get(name) : repo.upstream ? { gone: h.tracks.get(name)?.gone ?? false, ahead: repo.ahead, behind: repo.behind } : undefined
    const said = !track ? '' : track.gone ? 'gone' : [...(track.ahead ? [`ahead ${track.ahead}`] : []), ...(track.behind ? [`behind ${track.behind}`] : [])].join(', ')
    return [ref, name, track ? `origin/${name}` : '', said, Math.floor(time(id) / 1000), h.commits.get(id)?.subject ?? ''].join('\x1f')
  }).join('\n')
})

/** The commits of a range `a..b`; null when one of them is unknown. */
function range(repo: PreviewRepo, text: string | undefined): Commit[] | null {
  const h = historyOf(repo)
  const [from, to] = (text ?? '').split('..').map(r => resolve(h, repo, r))
  return from && to ? between(h, from, to) : null
}
const single = (commits: Commit[]) => commits.filter(c => c.parents.length < 2)

previewGit('rev-list', (repo, args) => {
  if (!args.includes('--count')) return null
  const commits = range(repo, args.at(-1))
  if (!commits) return previewFailed('fatal: bad revision', 128)
  return `${(args.includes('--no-merges') ? single(commits) : commits).length}\n`
})

previewGit('diff', (repo, args) => {
  if (args.includes('--numstat') && args.at(-1) === '--' && args.at(-2)!.startsWith(':')) {
    const [a, b] = args.slice(-3, -1).map(arg => version(repo, arg))
    return !a || !b ? previewFailed('fatal: bad revision', 128) : a === PHOTO ? `-\t-\t${a}\n` : `1\t1\t${a}\n`
  }
  const [from, to] = args.slice(-2)
  if (args[1] !== '--numstat' || to !== 'HEAD' || !/^[0-9a-f]{40}$/.test(from!)) return null
  return single(range(repo, `${from}..HEAD`) ?? []).flatMap(c => c.files.map(f => `${f.added ?? '-'}\t${f.deleted ?? '-'}\t${f.path}\n`)).join('')
})

previewGit('merge-base', (repo, args) => {
  const h = historyOf(repo)
  const [a, b] = args.slice(-2).map(r => resolve(h, repo, r))
  return args[1] !== '--is-ancestor' ? null : a && b && before(h, b).has(a) ? '' : previewFailed('')
})

previewGit('log', (repo, args) => {
  // Only what `conflictHistory` asks: the subjects of a range.
  if (!args.includes('--format=%s') || args.at(-1) !== '--' || !args.at(-2)!.includes('..')) return null
  const most = Number(args.find(a => a.startsWith('--max-count='))?.slice('--max-count='.length) ?? 50)
  return (range(repo, args.at(-2)) ?? []).slice(0, most).map(c => `${c.subject}\n`).join('')
})

/* ---------- fetch and pull ---------- */

/** What the next fetch brings: a commit someone else pushed. */
function fetchIn(h: History, repo: PreviewRepo): void {
  for (const [ref, id] of h.waiting) {
    h.refs.set(ref, id)
    const branch = ref.slice('refs/remotes/origin/'.length)
    const track = h.tracks.get(branch)
    if (track) track.behind++
    for (const { repo: tree } of repo.trees?.() ?? [{ repo }]) if (tree.branch === branch && tree.upstream) tree.behind++
  }
  h.waiting.clear()
}

previewGit('fetch', (repo) => {
  fetchIn(historyOf(repo), repo)
  return previewOk()
})

previewGit('pull', (repo) => {
  const h = historyOf(repo)
  if (busy(repo)) return busy(repo)
  fetchIn(h, repo)
  const theirs = h.refs.get(`refs/remotes/origin/${repo.branch}`)
  if (!repo.behind || !theirs) return 'Already up to date.\n'
  const { ahead } = repo
  if (between(h, theirs, repo.head!).length) mergeIn(h, repo, theirs, `Merge branch '${repo.branch}' of github.com:acme/shop-api`)
  else moveHead(h, repo, theirs)
  Object.assign(repo, { behind: 0, ahead: between(h, theirs, repo.head!).length && ahead + 1 })
  return ''
})
