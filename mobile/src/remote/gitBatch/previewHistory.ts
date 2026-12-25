import type { GitChange } from '../types'
import type { StoppedOperation } from './operation'
import { HEAD, previewFailed, previewGit, type PreviewRepo } from './preview'

/**
 * The web preview's one history: its commits, and the branches, tags and marks of the remote that stand on them. Branches,
 * Changes and History all read and move this, so what one screen does the others show. Commits never change once made.
 */

export interface HistoryFile { path: string; from?: string; status: 'A' | 'M' | 'D' | 'R'; added: number | null; deleted: number | null }
export interface Commit {
  hash: string
  parents: string[]
  author: string
  time: number
  subject: string
  body: string
  files: HistoryFile[]
  /** The diffs of files that were really changed in the preview; the others are made up from the counts. */
  diffs?: Record<string, string>
  /** Which one was made first, for two of the same moment. */
  nth: number
}
export interface Track { gone: boolean; ahead: number; behind: number }
/** What the working trees of a repository share. */
export interface History {
  commits: Map<string, Commit>
  /** Full ref names. */
  refs: Map<string, string>
  tracks: Map<string, Track>
  /** Branches that stop a merge or a rebase. */
  clashing: Set<string>
  /** Remote branches that get one more commit with the next fetch. */
  waiting: Map<string, string>
  /** What `before` worked out. */
  past: Map<string, ReadonlySet<string>>
}

/** By `PreviewRepo.branches`, the one list a project and its worktrees share. */
const histories = new WeakMap<string[], History>()

export const HOUR = 3_600_000
export const YOU = 'You'
let made = 0
/** A made-up commit id. */
const newId = (): string => {
  let [n, id] = [++made * 2654435761 % 4294967296, '']
  while (id.length < 40) id += (n = (n * 1664525 + 1013904223) % 4294967296).toString(16).padStart(8, '0')
  return id
}

export type NewCommit = Partial<Omit<Commit, 'nth'>> & Pick<Commit, 'parents' | 'subject'>
export function addCommit(h: History, c: NewCommit): string {
  const commit: Commit = { hash: newId(), author: YOU, time: Date.now(), body: '', files: [], ...c, nth: h.commits.size }
  h.commits.set(commit.hash, commit)
  return commit.hash
}

/** The newest first, as `git log --date-order` has them: a commit is never older than its parents here. */
export const newestFirst = (a: Commit, b: Commit) => b.time - a.time || b.nth - a.nth

/** A commit and all before it. */
export function before(h: History, id: string): ReadonlySet<string> {
  const known = h.past.get(id)
  if (known) return known
  const seen = new Set<string>()
  const todo = [id]
  while (todo.length) {
    const next = todo.pop()!
    if (seen.has(next)) continue
    seen.add(next)
    todo.push(...h.commits.get(next)?.parents ?? [])
  }
  h.past.set(id, seen)
  return seen
}

/** Commits of `to` that `from` doesn't have, newest first. */
export function between(h: History, from: string, to: string): Commit[] {
  const has = before(h, from)
  return [...before(h, to)].filter(id => !has.has(id)).flatMap(id => h.commits.get(id) ?? []).sort(newestFirst)
}

/** The commit a name, a full or a short id stands for. */
export function resolve(h: History, repo: PreviewRepo, rev: string): string | null {
  const name = rev.replace(/\^\{commit\}$/, '')
  if (name === 'HEAD') return repo.empty ? null : repo.head ?? null
  for (const ref of [name, `refs/${name}`, `refs/heads/${name}`, `refs/tags/${name}`, `refs/remotes/${name}`]) if (h.refs.has(ref)) return h.refs.get(ref)!
  if (!/^[0-9a-f]{4,40}$/i.test(name)) return null
  return [...h.commits.keys()].find(id => id.startsWith(name.toLowerCase())) ?? null
}

const remoteOf = (branch: string) => `refs/remotes/origin/${branch}`

/** The repository's history, with every branch the rest of the preview knows. */
export function historyOf(repo: PreviewRepo): History {
  let h = histories.get(repo.branches)
  if (!h) {
    histories.set(repo.branches, h = blank())
    if (!repo.empty) seedShop(h, repo)
  }
  if (repo.empty) return h
  repo.head ??= h.refs.get(`refs/heads/${repo.branch}`) ?? repo.trees?.()[0]?.repo.head ?? HEAD
  for (const name of [...repo.branches, ...(repo.branch ? [repo.branch] : [])]) if (!h.refs.has(`refs/heads/${name}`)) h.refs.set(`refs/heads/${name}`, repo.head)
  if (repo.upstream && repo.branch) {
    // Pushed, or read for the first time: the remote stands as far behind as the project says.
    const ref = remoteOf(repo.branch)
    if (!repo.ahead && !repo.behind) h.refs.set(ref, repo.head)
    else if (!h.refs.has(ref)) h.refs.set(ref, back(h, repo.head, repo.ahead))
  }
  return h
}

export const blank = (): History => ({ commits: new Map(), refs: new Map(), tracks: new Map(), clashing: new Set(), waiting: new Map(), past: new Map() })
/** Give a repository a history of its own. */
export function setHistory(repo: PreviewRepo, h: History): void { histories.set(repo.branches, h) }

/** The commit `n` before this one, along its first parents. */
export function back(h: History, id: string, n: number): string {
  let at = id
  for (let i = 0; i < n; i++) at = h.commits.get(at)?.parents[0] ?? at
  return at
}

/** Put the folder, and the branch it is on, at another commit. */
export function moveHead(h: History, repo: PreviewRepo, id: string): void {
  const more = repo.head ? between(h, repo.head, id).length : 0
  repo.head = id
  if (!repo.branch) return
  h.refs.set(`refs/heads/${repo.branch}`, id)
  if (repo.upstream) repo.ahead += more
}

/** Leave the branch the folder is on, for another one or none. */
export function goTo(h: History, repo: PreviewRepo, branch: string | null, id: string): void {
  if (repo.branch) {
    h.refs.set(`refs/heads/${repo.branch}`, repo.head!)
    if (repo.upstream) h.tracks.set(repo.branch, { gone: h.tracks.get(repo.branch)?.gone ?? false, ahead: repo.ahead, behind: repo.behind })
  }
  const track = branch === null ? undefined : h.tracks.get(branch)
  Object.assign(repo, { branch, head: id, upstream: track !== undefined, ahead: track?.ahead ?? 0, behind: track?.behind ?? 0 })
}

previewGit('symbolic-ref', (repo, args) => (repo.branch ? `${args.includes('--short') ? '' : 'refs/heads/'}${repo.branch}\n` : previewFailed('')))
previewGit('rev-parse', (repo, args) => {
  const short = args.includes('--short') && args.at(-1) === 'HEAD'
  if (!short && args.at(-1) !== 'HEAD^{commit}') return null
  historyOf(repo)
  return repo.empty ? previewFailed('') : `${repo.head!.slice(0, short ? 7 : 40)}\n`
})

/* ---------- what is committed ---------- */

const STATUS = { modified: 'M', added: 'A', untracked: 'A', deleted: 'D', renamed: 'R', conflicted: 'M' } as const
/** A change of the folder as a commit keeps it. */
export const committed = (c: GitChange): HistoryFile =>
  ({ path: c.path, ...(c.kind === 'renamed' && c.from ? { from: c.from } : {}), status: c.kind === 'renamed' && !c.from ? 'M' : STATUS[c.kind], added: c.additions, deleted: c.deletions })

/** What a merge of `target` brings to `head`: the files of its commits, each once. */
export function broughtIn(h: History, head: string, target: string): HistoryFile[] {
  const files = new Map<string, HistoryFile>()
  for (const c of between(h, head, target).reverse()) {
    for (const f of c.files) {
      const had = files.get(f.path)
      files.set(f.path, had ? { ...had, added: (had.added ?? 0) + (f.added ?? 0), deleted: (had.deleted ?? 0) + (f.deleted ?? 0) } : f)
    }
  }
  return [...files.values()]
}

/** A merge or a rebase that stopped, and what goes back when it is aborted. */
export interface Stop {
  op: StoppedOperation
  /** What came in is this commit once it is done. */
  target: string
  before: { branch: string | null; head: string; changes: GitChange[]; diffs: Record<string, string> }
  /** Files the coming steps of a rebase stop on. */
  later: string[][]
}
export const stops = new WeakMap<PreviewRepo, Stop>()

/* ---------- a shop's past ---------- */

const MAINLINE = 210
const AUTHORS = ['Mara Lindqvist', 'Tomás Oliveira', 'Priya Raman', 'Jonas Weber', 'Aleksandra Wiśniewska-Montgomery']
export const [MARA, TOMAS, PRIYA, JONAS] = AUTHORS as [string, string, string, string]
const TOPICS = ['orders', 'checkout', 'search', 'invoices', 'stock-alerts', 'customer-accounts', 'returns-and-refunds']
const SUBJECTS = [
  'fix(checkout): keep the basket when the session ends', 'feat(orders): show the parcel\'s way to the customer', 'test: cover empty baskets',
  'refactor(search): read filters from the address', 'fix(stock): count reserved items once', 'docs: explain the import of old orders',
  'feat(invoices): send a PDF when an order is paid', 'chore(deps): update the payment client', 'perf(search): ask for prices in one go',
  'fix: round tax the way the ledger does, per line and not per order, so that an invoice with many small items adds up to what the customer paid',
  'style: one spacing for every form', 'feat(accounts): sign in with a link', 'fix(returns): refund shipping only when everything comes back',
  'ci: run the browser tests on every branch',
]
const PATHS = [
  'src/orders/checkout.ts', 'src/orders/basket.ts', 'src/orders/parcel.vue', 'src/search/filters.ts', 'src/search/index.ts', 'src/stock/reserve.ts',
  'src/invoices/pdf.ts', 'src/accounts/link.ts', 'tests/checkout.test.ts', 'docs/import.md', 'package.json', '.github/workflows/browser-tests.yml',
]

/** Numbers that look random and are the same every time. */
function numbers(seed: number) {
  let n = seed
  return (below: number) => {
    n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff
    return Math.floor((n / 0x80000000) * below)
  }
}

function hashOf(n: number): string {
  let out = ''
  for (let i = 0, x = n + 1; out.length < 40; i++) {
    x = (Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + i * 0x9e3779b9) >>> 0
    out += x.toString(16).padStart(8, '0')
  }
  return out.slice(0, 40)
}

/**
 * A few months of a shop's work, always the same, its last commit `ago` ms old (and called `tip`): branches that were
 * merged and ones still open, and tags. Resolves to the mainline, the oldest first, and the tips of the open branches.
 */
export function writePast(h: History, ago: number, tip?: string): { main: string[]; open: string[] } {
  const pick = numbers(7)
  const commits: NewCommit[] = []
  const main: string[] = []
  const tags = new Map<string, string>()
  const branches: Array<{ name: string; tip: string; left: number }> = []
  let time = 0

  const files = (n: number): HistoryFile[] => {
    if (n === 1) return PATHS.slice(0, 6).map(path => ({ path, status: 'A' as const, added: 8, deleted: 0 }))
    if (n % 23 === 5) return [{ path: 'assets/photos/warehouse-front.jpg', status: 'M', added: null, deleted: null }, { path: PATHS[9]!, status: 'M', added: 2, deleted: 1 }]
    if (n % 23 === 9) return [{ path: 'src/orders/delivery/parcel tracking.vue', from: 'src/orders/parcel.vue', status: 'R', added: 1, deleted: 1 }, { path: PATHS[0]!, status: 'M', added: 3, deleted: 2 }]
    if (n % 23 === 14) return [{ path: 'src/orders/legacy-basket.ts', status: 'D', added: 0, deleted: 6 }]
    const first = pick(PATHS.length)
    return Array.from({ length: 1 + pick(4) }, (_, i) => ({ path: PATHS[(first + i) % PATHS.length]!, status: 'M' as const, added: 1 + pick(9), deleted: pick(5) }))
  }
  const add = (parents: string[], subject: string, own?: HistoryFile[], body = '') => {
    const n = commits.length + 1
    time += (1 + pick(14)) * HOUR
    const hash = hashOf(n)
    commits.push({ hash, parents, author: AUTHORS[pick(12) % AUTHORS.length]!, time, subject, body, files: own ?? files(n) })
    return hash
  }

  main.push(add([], 'Start the shop'))
  while (main.length < MAINLINE) {
    const near = main.length > MAINLINE - 12
    const branch = branches.length ? branches[pick(branches.length)] : undefined
    const what = pick(10)
    if (!near && branches.length < 3 && what < 2) {
      const n = pick(1000)
      branches.push({ name: `feat/${TOPICS[n % TOPICS.length]}`, tip: main.at(-1)!, left: 2 + pick(5) })
    } else if (branch && what < 7) {
      if (branch.left > 0) {
        branch.tip = add([branch.tip], SUBJECTS[pick(SUBJECTS.length)]!)
        branch.left--
      } else if (!near) {
        main.push(add([main.at(-1)!, branch.tip], `Merge branch '${branch.name}'`, main.length % 3 ? undefined : []))
        branches.splice(branches.indexOf(branch), 1)
      }
    } else {
      const long = main.length % 6 === 0
      main.push(add([main.at(-1)!], SUBJECTS[pick(SUBJECTS.length)]!, undefined, long
        ? 'The old way asked the server once for every line of the order.\n\n- one question for all of them\n- the answer is kept for as long as the page is open\n\nCloses #142'
        : ''))
    }
    if (main.length % 40 === 0) tags.set(`v1.${main.length / 40}.0`, main.at(-1)!)
  }
  const last = main.at(-1)!
  const named = (id: string) => (tip && id === last ? tip : id)
  const shift = Date.now() - ago - time
  for (const c of commits) addCommit(h, { ...c, hash: named(c.hash!), parents: c.parents.map(named), time: c.time! + shift })
  for (const [name, id] of tags) h.refs.set(`refs/tags/${name}`, named(id))
  return { main: main.map(named), open: branches.map(b => b.tip).filter(id => id !== last) }
}

/** A project without a story of its own: the shop's past, ending at the commit the folder is on. */
function seedShop(h: History, repo: PreviewRepo): void {
  const { main, open } = writePast(h, 20 * 60_000, HEAD)
  repo.head ??= HEAD
  if (repo.branch) h.refs.set(`refs/heads/${repo.branch}`, HEAD)
  repo.branches.filter(b => b !== repo.branch).forEach((b, i) => h.refs.set(`refs/heads/${b}`, b === 'main' ? main.at(-9)! : open[i] ?? main.at(-14 - i * 5)!))
  if (repo.branch !== 'main') {
    h.refs.set(remoteOf('main'), main.at(-9)!)
    h.tracks.set('main', { gone: false, ahead: 0, behind: 0 })
  }
  open.forEach((id, i) => h.refs.set(remoteOf(['fix/rounding-of-tax-on-long-invoices', 'feat/returns', 'chore/node-24'][i] ?? `feat/open-${i}`), id))
}
