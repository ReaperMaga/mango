import type { AgentId, Thread } from '~/types/chat'
import type { SpawnFn } from '~/agents/types'
import type { AgentAuth } from './auth'
import { LONG_NAMED_PROJECT, mockChats } from './mockChats'
import {
  ghDetailArgv, ghMergeArgv, ghPrCreateArgv, parseJobUrl, parseReference, targetOf, targetOfRef,
} from './github'
import { createMockGithub, mockRepoOf } from './mockGithub'
import { MOCK_GITLAB, createMockGitlab } from './mockGitlab'
import { NO_FORGE } from './gitlab'
import { glMergeArgv, glTargetOfRef, isGlJobUrl, parseGlJobUrl, route } from './gitlabItems'
import { runActionArgv as glRunActionArgv } from './gitlabReleases'
import { providerOf } from '~/utils/forge'
import type { GhRepoLink } from '~/types/ipc'
import { mockGhJob } from '~/composables/mockGithub'
import { mockGhReleases, mockGhRun, mockGhRunAction, mockGhTagRun } from '~/composables/mockReleases'
import { NO_GITHUB, checkRunId, checkTag, runActionArgv, type Release } from './releases'
import { RULES_FILE } from '~/slices/contract'
import { envPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
import { simulatedSpawn } from '@/agents/simulated'
import { toShared } from './chatSyncCore'
import { checkedPicturePath } from './images'
import { MOCK_SHOT_PATH, MOCK_SHOT_PNG } from './mockPictures'
import { components } from './components'
import { checkBatch } from './gitBatch/check'
import { historyOf } from './gitBatch/previewHistory'
import { pagePreviewGit, previewOperation, seedBranches, type PreviewGitState } from './gitBatch/branchesPreview'
import { runPreview, type PreviewRepo } from './gitBatch/preview'
import { createMockRuns, pageMockRuns, type MockRun } from './mockRuns'
import { createMockSlices, pageMockSlices, type MockSlices } from './mockSlices'
import { pageMockState, withMockState, type MockState } from './mockStates'
import { parseProjectPath } from './sshBackend'
import { isOwner, validInstance, validInstanceDir } from './shell'
import { safeRef, worktreeFolder } from './git'
import type {
  Env, EnvRemote, GitChange, GitState, GitWorktree, Instance, InstanceState, RemoteBackend, RemoteChatEntry, RemoteProject, RemotePut,
} from './types'

/**
 * An in-memory `RemoteBackend` for the web preview and a simulator without a server: two
 * environments' worth of instances and projects, chats kept "in the environment" with the same
 * revision rules as the real scripts, a small git repository per project, and agent runs from
 * the simulation (their replies are labelled "Simulated"). Answers come after a short delay,
 * so loading states show.
 */

const wait = (min = 120, max = 380) => new Promise<void>(r => setTimeout(r, min + Math.random() * (max - min)))

/** A well-formed `ssh-ed25519` host key blob (its 32 bytes are made up). */
const FAKE_HOST_KEY = 'AAAAC3NzaC1lZDI1NTE5AAAAIAUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUF'

/** The environments the preview starts with (the envs store seeds itself with these). */
export const MOCK_ENVS: Env[] = [
  {
    id: 'mock-forge',
    name: 'forge',
    endpoint: { host: 'forge.example.net', port: 22, user: 'ops', keyId: 'mock-forge', hostKey: FAKE_HOST_KEY },
    server: { incusRemote: null },
    addedAt: Date.UTC(2026, 9, 2),
  },
  {
    id: 'mock-shared',
    name: 'shop (shared)',
    endpoint: { host: '203.0.113.24', port: 22001, user: 'agent', keyId: 'mock-shared', hostKey: FAKE_HOST_KEY },
    joined: { instance: 'shop', sharedFrom: 'ana/shop', shareId: 'mock-share', expiresAt: null },
    addedAt: Date.UTC(2026, 10, 9),
  },
]

const INSTANCES: Record<string, Instance[]> = {
  'mock-forge': [
    { name: 'dev', state: 'running', kind: 'container' },
    { name: 'sandbox', state: 'running', kind: 'container' },
    { name: 'build-vm', state: 'stopped', kind: 'virtual-machine' },
  ],
  'mock-shared': [{ name: 'shop', state: 'running', kind: null }],
}

/** The project whose branches have a story (`gitBatch/branchesPreview.ts`). */
const SHOP_API = '/home/agent/work/shop-api'

/** Project folders per `<envId>/<instance>`, with their branch. */
const PROJECTS: Record<string, [dir: string, branch: string | null][]> = {
  'mock-forge/dev': [['/home/agent/work/mango', 'main'], [SHOP_API, 'feat/orders'], [`/home/agent/work/${LONG_NAMED_PROJECT}`, 'main']],
  'mock-forge/sandbox': [['/home/agent/work/scratch', 'main']],
  'mock-shared/shop': [['/home/agent/work/shop', 'main'], ['/home/agent/work/shop-admin', null]],
}

/* ---------- files ---------- */

/** What every project's folder holds: its files by path, and its folders (one of them empty). */
const LONG_FILE = 'a-file-with-a-name-that-is-much-longer-than-a-phone-is-wide-and-has-to-be-cut-somewhere.test.ts'
const FOLDERS = ['logs', 'src', 'src/orders']
const FILES: Record<string, string> = {
  'README.md': '# Mango\n\nSimulated project.',
  '.env': 'PORT=3000',
  'src/main.ts': 'export const ready = true',
  'src/orders/checkout.ts': 'export const checkout = () => \'simulated\'\n',
  [`src/orders/${LONG_FILE}`]: '// Simulated.\n',
}
/** The review rules of the projects that have some, by folder. */
const RULES: Record<string, string> = {
  'shop-api': '# Review rules\n\n- A payment is never charged twice, whatever the network does\n- Settings saved by older versions still work\n- Do not report code style or naming\n',
}
/** A picture in every project: read as text it is refused, `chatImage` shows it. */
const PICTURE = 'product-page.png'

/* ---------- git ---------- */

const SAMPLE_CHANGES: GitChange[] = [
  { path: 'src/orders/checkout.ts', kind: 'modified', staged: false, additions: 14, deletions: 3 },
  { path: 'src/orders/refunds.ts', kind: 'added', staged: true, additions: 22, deletions: 0 },
  { path: 'src/legacy/cart.ts', kind: 'deleted', staged: false, additions: 0, deletions: 9 },
  { path: 'docs/orders.md', kind: 'renamed', from: 'docs/checkout.md', staged: true, additions: 2, deletions: 1 },
  { path: 'notes/todo.txt', kind: 'untracked', staged: false, additions: null, deletions: null },
]

const SAMPLE_DIFFS: Record<string, string> = {
  'src/orders/checkout.ts': `diff --git a/src/orders/checkout.ts b/src/orders/checkout.ts
index 3f1c2a9..8b0e4d1 100644
--- a/src/orders/checkout.ts
+++ b/src/orders/checkout.ts
@@ -12,9 +12,20 @@ export async function checkout(cart: Cart, customer: Customer) {
   const total = priceOf(cart)
-  if (total <= 0) throw new Error('Empty cart')
-  const payment = await charge(customer, total)
-  return createOrder(cart, payment)
+  if (total <= 0) throw new CheckoutError('empty-cart')
+  const reserved = await reserveStock(cart)
+  try {
+    const payment = await charge(customer, total, { idempotencyKey: cart.id })
+    return await createOrder(cart, payment)
+  } catch (err) {
+    await releaseStock(reserved)
+    throw err
+  }
 }
+
+export class CheckoutError extends Error {
+  constructor(readonly reason: 'empty-cart' | 'out-of-stock') { super(reason) }
+}
`,
  'src/orders/refunds.ts': `diff --git a/src/orders/refunds.ts b/src/orders/refunds.ts
new file mode 100644
index 0000000..5c7d1e2
--- /dev/null
+++ b/src/orders/refunds.ts
@@ -0,0 +1,22 @@
+import { db } from '../db'
+import type { Order } from './types'
+
+/** Refund an order in full, once. */
+export async function refund(order: Order) {
+  if (order.refundedAt) return order
+  const payment = await db.payments.get(order.paymentId)
+  await payment.provider.refund(payment.id, payment.amount)
+  return db.orders.update(order.id, { refundedAt: Date.now() })
+}
`,
  'src/legacy/cart.ts': `diff --git a/src/legacy/cart.ts b/src/legacy/cart.ts
deleted file mode 100644
index 9a2b3c4..0000000
--- a/src/legacy/cart.ts
+++ /dev/null
@@ -1,9 +0,0 @@
-// Old cart, kept for the v1 API.
-export function legacyTotal(items: { price: number; qty: number }[]) {
-  let total = 0
-  for (const i of items) {
-    total += i.price * i.qty
-  }
-  return total
-}
-
`,
  'docs/orders.md': `diff --git a/docs/checkout.md b/docs/orders.md
similarity index 80%
rename from docs/checkout.md
rename to docs/orders.md
index 1111111..2222222 100644
--- a/docs/checkout.md
+++ b/docs/orders.md
@@ -1,4 +1,5 @@
-# Checkout
+# Orders

 Checkout reserves stock before charging, and releases it if the charge fails.
+Refunds are full and happen once per order.
`,
  'notes/todo.txt': `diff --git a/notes/todo.txt b/notes/todo.txt
new file mode 100644
index 0000000..e69de29
--- /dev/null
+++ b/notes/todo.txt
@@ -0,0 +1,3 @@
+- partial refunds
+- email receipt after refund
+- admin view for failed charges
`,
}

/** A release's notes, as Markdown (the phone reads the source, not GitHub's HTML). */
const mockNotes = (tag: string) => `Installers for Windows, macOS and Linux are attached below. [Install notes](https://mango.dev/guide/install)

## What's Changed

- feat(links): pick an open pull request or issue to link in #77
- feat(mobile): pull requests on the phone, as on the desktop in #75
- fix(git): keep the branch popup inside the window in #76

**Full Changelog**: \`v0.1.27...${tag}\`

_Simulated: the preview cannot ask GitHub. In the app this is read with the GitHub CLI inside the environment._`

/* ---------- the backend ---------- */

/**
 * `state`: what its reads answer with, `runs`: the Orchestrator runs it starts with, `git`: what `shop-api` is in the
 * middle of (`?mock=`, `?runs=` and `?git=` in the preview's address).
 */
export function createMockBackend(
  state: MockState | null = pageMockState, runs: readonly MockRun[] = pageMockRuns, git: PreviewGitState | null = pagePreviewGit,
  sliceRuns: readonly MockSlices[] = pageMockSlices, slicesPace?: number,
): RemoteBackend {
  let lookup: (hostId: string) => Env | null = id => MOCK_ENVS.find(e => e.id === id) ?? null
  const repos = new Map<string, PreviewRepo>()
  /** Files saved here, by the project's path and theirs. */
  const files = new Map<string, string>()
  /** Instances started or stopped here, by `<envId>/<instance>`. */
  const powered = new Map<string, InstanceState>()
  /** Linked worktrees added here, per repository key (`<envId>/<instance><dir>`): folder and branch. */
  const worktrees = new Map<string, { dir: string; branch: string }[]>(state === 'empty' ? [] : [
    [`mock-forge/dev${SHOP_API}`, [{ dir: worktreeFolder(SHOP_API, 'fix/rounding'), branch: 'fix/rounding' }]],
  ])
  /** Chats "in the environment", per `<hostId>/<instance>`: revision and shared JSON, or a tombstone. */
  const kept = new Map<string, Map<string, { rev: number; json: string } | { rev: null }>>()
  /** Its GitHub: a merge or a new pull request stays for this backend's life. */
  const github = createMockGithub()
  /** Its GitLab, for the one project on gitlab.com (`scratch`): the same. */
  const gitlab = createMockGitlab()

  const envOf = (hostId: string) => {
    const env = lookup(hostId)
    if (!env) throw new Error("That environment is no longer in Mango's list. Add it again.")
    return env
  }

  const instancesOf = (env: Env): Instance[] =>
    (INSTANCES[env.id] ?? (env.joined ? [{ name: env.joined.instance, state: 'running', kind: null }] : [{ name: 'dev', state: 'running', kind: 'container' }] as Instance[]))
      .map(i => ({ ...i, state: powered.get(`${env.id}/${i.name}`) ?? i.state }))

  const projectsOf = (env: Env, instance: string): [string, string | null][] =>
    PROJECTS[`${env.id}/${instance}`] ?? [[`/home/agent/work/${instance}`, 'main']]

  function running(env: Env, instance: string) {
    const inst = instancesOf(env).find(i => i.name === instance)
    if (!inst) throw new Error(`There is no environment named ${instance} on ${env.name}.`)
    if (inst.state !== 'running') throw new Error(`The environment ${instance} is not running. Start it on the computer that owns it, then try again.`)
  }

  function repoOf(projectPath: string): PreviewRepo | null {
    const loc = parseProjectPath(projectPath)
    const env = envOf(loc.hostId)
    running(env, loc.instance)
    // A linked worktree is a clean checkout of its own branch.
    for (const [key, list] of worktrees) {
      if (!key.startsWith(`${env.id}/${loc.instance}/`)) continue
      const wt = list.find(w => loc.dir === w.dir || loc.dir.startsWith(`${w.dir}/`))
      if (!wt) continue
      const k = `${env.id}/${loc.instance}${wt.dir}`
      let repo = repos.get(k)
      if (!repo) {
        const { branches } = repoOf(envPath({ ...loc, dir: key.slice(`${env.id}/${loc.instance}`.length) }))!
        repos.set(k, repo = { branch: wt.branch, branches, ahead: 0, behind: 0, upstream: false, changes: [], diffs: {}, empty: state === 'empty', dir: wt.dir, trees: () => treesOf(key) })
        historyOf(repo)
      }
      return repo
    }
    const project = projectsOf(env, loc.instance).find(([dir]) => loc.dir === dir || loc.dir.startsWith(`${dir}/`))
    if (!project) return null
    const key = `${env.id}/${loc.instance}${project[0]}`
    let repo = repos.get(key)
    if (!repo) {
      // The first project of each instance has work in progress; the others are clean.
      const busy = state !== 'empty' && projectsOf(env, loc.instance)[0]?.[0] === project[0]
      repo = {
        branch: project[1],
        branches: [...new Set([...(project[1] ? [project[1]] : []), 'main'])],
        ahead: busy ? 2 : 0,
        behind: 0,
        upstream: project[1] !== null && state !== 'empty',
        changes: busy ? SAMPLE_CHANGES.map(c => ({ ...c })) : [],
        diffs: busy ? { ...SAMPLE_DIFFS } : {},
        empty: state === 'empty',
        dir: project[0],
        trees: () => treesOf(key),
      }
      repos.set(key, repo)
      if (project[0] === SHOP_API && state !== 'empty') seedBranches(repo, git)
      historyOf(repo)
    }
    return repo
  }

  /** The working trees of the repository `key`, as they are now, the main one first. */
  function treesOf(key: string): { dir: string; repo: PreviewRepo }[] {
    const [hostId, instance, ...dir] = key.split('/')
    return [`/${dir.join('/')}`, ...(worktrees.get(key) ?? []).map(w => w.dir)]
      .map(d => ({ dir: d, repo: repoOf(envPath({ hostId: hostId!, instance: instance!, dir: d }))! }))
  }

  /** The `scratch` project lives on gitlab.com (in a nested group), every other one on github.com/acme. */
  function onGitlab(projectPath: string): boolean {
    try { return mainOf(projectPath).dir.split('/').pop() === MOCK_GITLAB.repo } catch { return false }
  }

  /** What the real backend reads from a project's remotes. */
  function forgeOfMock(projectPath: string): GhRepoLink | null {
    if (!repoOf(projectPath)) return null
    if (onGitlab(projectPath)) return { ...MOCK_GITLAB }
    const r = mockRepoOf(mainOf(projectPath).dir.split('/').pop() ?? parseProjectPath(projectPath).dir)
    return { provider: 'github', host: 'github.com', ...r }
  }

  /** The main working tree of the repository `projectPath` is in (a worktree's too); throws outside one. */
  function mainOf(projectPath: string) {
    const loc = parseProjectPath(projectPath)
    const env = envOf(loc.hostId)
    running(env, loc.instance)
    const inside = (root: string) => loc.dir === root || loc.dir.startsWith(`${root}/`)
    for (const [key, list] of worktrees) {
      if (key.startsWith(`${env.id}/${loc.instance}/`) && list.some(w => inside(w.dir))) {
        return { key, loc, dir: key.slice(`${env.id}/${loc.instance}`.length) }
      }
    }
    const project = projectsOf(env, loc.instance).find(([dir]) => inside(dir))
    if (!project) throw new Error(`${loc.dir} in ${loc.instance} is not inside a git repository`)
    return { key: `${env.id}/${loc.instance}${project[0]}`, loc, dir: project[0] }
  }

  /** The chats kept in an instance, seeded on first use with a few chats about each of its projects. */
  function store(at: EnvRemote) {
    const key = `${at.hostId}/${at.instance}`
    let m = kept.get(key)
    if (!m) {
      m = new Map()
      const env = lookup(at.hostId)
      if (env && INSTANCES[at.hostId]) {
        for (const [dir] of projectsOf(env, at.instance)) {
          const projectPath = envPath({ hostId: at.hostId, instance: at.instance, dir })
          // Stable ids: the preview reseeds on every page load, and the phone keeps what it saw before.
          const prefix = `demo-${at.hostId}-${at.instance}-${dir.split('/').pop()}`
          for (const t of mockChats(projectPath, dir, prefix)) m.set(t.id, { rev: t.updatedAt, json: toShared(JSON.stringify(t), at) })
        }
      }
      kept.set(key, m)
    }
    return m
  }

  /** A run's chat, kept in its environment. */
  function keepChat(t: Thread, rev: number) {
    const at = parseProjectPath(t.projectPath)
    const m = store(at)
    const have = m.get(t.id)
    if (have?.rev === null) return
    m.set(t.id, { rev: Math.max(rev, (have?.rev ?? 0) + 1), json: toShared(JSON.stringify(t), at) })
  }
  const teams = createMockRuns(runs, {
    chat: keepChat,
    pull: (branch, base) => github.prCreate(mockRepoOf('shop-api'), branch, base, 'dev').number,
  })

  const slices = createMockSlices(sliceRuns, { chat: keepChat, pace: slicesPace })

  const backend: RemoteBackend = {
    real: false,

    setEnvLookup(fn) {
      lookup = id => fn(id) ?? MOCK_ENVS.find(e => e.id === id) ?? null
    },

    async check(env) {
      await wait()
      if (env.joined?.expiresAt != null && env.joined.expiresAt <= Date.now()) {
        throw new Error(`Your access to ${env.name} ended. Ask whoever shared it (${env.joined.sharedFrom}) for a new link.`)
      }
    },

    async installComponent(envId, instance, id) {
      const env = envOf(envId)
      if (!isOwner(env)) throw new Error('Only the server owner can install components.')
      if (!Object.hasOwn(components, id)) throw new Error('Unsupported component')
      running(env, instance)
      await wait(2000, 3000)
    },
    async power(env, instance, action) {
      if (env.joined || !env.server) throw new Error('Only the server owner can manage instances.')
      if (!instancesOf(env).some(i => i.name === instance)) throw new Error(`There is no environment named ${instance} on ${env.name}.`)
      await wait(800, 1400)
      powered.set(`${env.id}/${instance}`, action === 'start' ? 'running' : 'stopped')
    },
    async allRuns(path) { return { teams: await teams.list(path), slices: slices.list(path) } },
    async teamRuns(path) { return teams.list(path) },
    async coordinatorCheck(path) {
      await wait(200, 500)
      const at = parseProjectPath(path)
      running(envOf(at.hostId), at.instance)
      return { node: 'v22.11.0', nodeOk: true, clis: { claude: true, codex: true, opencode: true }, gh: 'ready' }
    },
    async teamAction(path, action) {
      await wait()
      await teams.act(path, action, () => Math.random().toString(36).slice(2, 10))
    },
    async sliceAction(path, action) {
      await wait()
      return slices.act(path, action, await this.allRuns(path), () => Math.random().toString(36).slice(2, 10))
    },

    async instances(env) {
      await wait()
      return instancesOf(env).map(i => ({ ...i }))
    },

    async projects(env, instance): Promise<RemoteProject[]> {
      await wait()
      validInstance(instance)
      running(env, instance)
      return projectsOf(env, instance).map(([dir, branch]) => ({
        path: envPath({ hostId: env.id, instance, dir }),
        name: dir.split('/').pop() ?? dir,
        branch: repos.get(`${env.id}/${instance}${dir}`)?.branch ?? branch,
      }))
    },

    async agentsInstalled(env, instance): Promise<AgentId[]> {
      await wait(60, 160)
      running(env, instance)
      return ['claude', 'codex', 'opencode']
    },

    async agentAuth(env, instance): Promise<AgentAuth[]> {
      await wait(200, 500)
      running(env, instance)
      const blank = { installed: true, version: null, loggedIn: false, account: null, plan: null, organization: null, method: null, detail: null }
      return [
        { ...blank, agent: 'claude', version: '2.1.3', loggedIn: true, account: 'you@example.com', plan: 'max', method: 'claude.ai' },
        { ...blank, agent: 'codex', version: '0.104.0', detail: 'Not logged in' },
        { ...blank, agent: 'opencode', version: '2.0.4', loggedIn: true, account: 'OpenCode Go', method: 'opencode', opencodeGo: true, detail: 'OpenCode Go' },
      ]
    },

    async chatsList(at): Promise<RemoteChatEntry[]> {
      await wait(80, 200)
      // The runs bring their team's chats.
      await teams.ready()
      return [...store(at)].map(([id, c]) => ({ id, rev: c.rev }))
    },

    async chatsFetch(at, ids) {
      await wait(80, 200)
      const m = store(at)
      return ids.flatMap((id) => {
        const c = m.get(id)
        return c && c.rev !== null ? [(c as { json: string }).json] : []
      })
    },

    async chatsPut(at, id, base, rev, data): Promise<RemotePut> {
      await wait(60, 160)
      if (base < 0 || rev <= base) throw new Error("A chat's revision must be newer than the one it replaces.")
      const m = store(at)
      const have = m.get(id)
      if (have && have.rev === null) return 'gone'
      if (have && have.rev > base) return 'stale'
      m.set(id, { rev, json: data })
      return 'ok'
    },

    async attachmentPut(at, id, name) {
      await wait(200, 600)
      return `/home/agent/.local/share/mango/attachments/${id}/${name}`
    },

    async chatsRemove(at, ids) {
      await wait(60, 160)
      const m = store(at)
      for (const id of ids) m.set(id, { rev: null })
    },

    async forward() { throw new Error('SSH preview requires the mobile app.') },
    async terminal(path, handlers, setup) {
      handlers.onLine('Simulated shell · commands are not executed\n')
      if (setup && 'lore' in setup) {
        setTimeout(() => handlers.onLine('Login at: https://lore.example.com/oidc/device\nCode: KTRW-MHXP\n'), 200)
        setTimeout(() => handlers.onExit?.(0), 6000)
      } else if (setup) setTimeout(() => handlers.onExit?.(0), 500)
      return { write: async data => { if (!setup) handlers.onLine('$ ' + data.trim() + '\n') }, kill: async () => handlers.onExit?.(0), closeStdin: async () => handlers.onExit?.(0) }
    },
    async projectFile(path, tool) {
      await wait(80, 220)
      const key = path + '/' + tool.file
      const missing = () => new Error(`No such file or directory: '${tool.file}'`)
      if (tool.kind === 'list') {
        if (tool.file && !FOLDERS.includes(tool.file)) throw missing()
        const inside = tool.file ? `${tool.file}/` : ''
        const here = (paths: string[], folder: boolean) => paths.flatMap((p) => {
          const name = p.startsWith(inside) ? p.slice(inside.length) : ''
          return name && !name.includes('/') ? [{ name, folder }] : []
        })
        // By code point, as the real one's Python sorts them.
        return { entries: [...here(FOLDERS, true), ...here([...Object.keys(FILES), PICTURE], false)].sort((a, b) => (a.name < b.name ? -1 : 1)) }
      }
      if (tool.kind === 'media') throw new Error('Unsupported media file')
      if (tool.file === PICTURE) throw new Error('Unsupported file')
      const current = files.get(key) ?? FILES[tool.file]
      if (current === undefined) throw missing()
      if (tool.kind === 'save') {
        if (tool.version !== current) throw new Error('File changed on disk.')
        files.set(key, tool.content)
      }
      const content = files.get(key) ?? current
      return { content, version: content }
    },
    async reviewRules(path, save) {
      await wait(80, 220)
      const key = `${path}/${RULES_FILE}`
      const content = files.get(key) ?? RULES[baseName(path)] ?? null
      if (!save) return { content, version: content }
      if (save.version !== content) return { content, version: content, changed: true }
      files.set(key, save.content)
      return { content: save.content, version: save.content }
    },
    async gitBatch(projectPath, commands, options) {
      checkBatch(commands, options) // the same validation as the real one, before anything waits
      await (options?.write ? wait(300, 700) : wait(100, 260))
      const repo = repoOf(projectPath)
      const { dir, instance } = parseProjectPath(projectPath)
      if (!repo) throw new Error(`${dir} in ${instance} is not inside a git repository`)
      return runPreview(repo, commands, options)
    },

    async gitOperation(projectPath) {
      await wait()
      const repo = repoOf(projectPath)
      return repo && previewOperation(repo)
    },

    async gitState(projectPath): Promise<GitState> {
      await wait()
      const repo = repoOf(projectPath)
      if (!repo) return { repo: false, branch: null, ahead: 0, behind: 0, upstream: false, changes: [] }
      return { repo: true, branch: repo.branch, ahead: repo.ahead, behind: repo.behind, upstream: repo.upstream, changes: repo.changes.map(c => ({ ...c })) }
    },

    async gitDiff(projectPath, file) {
      await wait(80, 220)
      const repo = repoOf(projectPath)
      if (!repo) throw new Error('This folder is not inside a git repository')
      return repo.diffs[file] ?? ''
    },

    async gitPush(projectPath) {
      await wait(500, 1100)
      const repo = repoOf(projectPath)
      if (!repo) throw new Error('This folder is not inside a git repository')
      if (!repo.branch) throw new Error('HEAD is detached, so there is no branch to push. Switch to a branch first.')
      if (!repo.upstream) {
        repo.upstream = true
        repo.ahead = 0
        return `Published ${repo.branch} to origin/${repo.branch}.`
      }
      const n = repo.ahead
      repo.ahead = 0
      return n === 0 ? `Nothing to push. origin/${repo.branch} already has every commit.` : `Pushed ${n} commit${n === 1 ? '' : 's'} to origin/${repo.branch}.`
    },

    async gitWorktrees(projectPath) {
      await wait(120, 300)
      const { key, loc, dir } = mainOf(projectPath)
      const repo = repoOf(envPath({ ...loc, dir }))!
      const path = (d: string) => envPath({ hostId: loc.hostId, instance: loc.instance, dir: d })
      return {
        worktrees: treesOf(key).map((t, i) => ({ path: path(t.dir), branch: t.repo.branch, isMain: i === 0 })),
        branches: [...new Set([...(repo.branch ? [repo.branch] : []), ...repo.branches])],
      }
    },

    async gitWorktreeAdd(projectPath, branch): Promise<GitWorktree> {
      const name = safeRef(branch)
      // Checking out a branch into a new folder takes a moment.
      await wait(700, 1400)
      const { key, loc, dir } = mainOf(projectPath)
      const repo = repoOf(envPath({ ...loc, dir }))!
      const added = worktrees.get(key) ?? []
      if (repo.branches.includes(name)) throw new Error(`A branch named "${name}" already exists`)
      const folder = worktreeFolder(dir, name)
      validInstanceDir(folder)
      const shown = envPath({ hostId: loc.hostId, instance: loc.instance, dir: folder })
      if (added.some(w => w.dir === folder)) throw new Error(`${shown} already exists; pick another branch name`)
      worktrees.set(key, [...added, { dir: folder, branch: name }])
      repo.branches.push(name)
      return { path: shown, branch: name, isMain: false }
    },

    async gitWorktreeRemove(projectPath, worktree) {
      await wait(300, 700)
      const repo = repoOf(projectPath)
      if (!repo) throw new Error('This folder is not inside a git repository')
      const { key } = mainOf(projectPath)
      const { dir } = parseProjectPath(worktree)
      const trees = treesOf(key)
      const at = trees.findIndex(t => t.dir === dir)
      if (at < 0) throw new Error(`${worktree} is not a worktree of this repository`)
      if (at === 0) throw new Error("The main worktree can't be removed; it is the repository itself")
      const tree = trees[at]!.repo
      if (tree === repo) throw new Error('Choose a linked worktree other than the current one.')
      if (tree.changes.length) throw new Error(`${tree.branch ?? 'This worktree'} has uncommitted changes; commit or discard them first`)
      worktrees.set(key, (worktrees.get(key) ?? []).filter(w => w.dir !== dir))
      repos.delete(key.slice(0, key.indexOf('/home')) + dir)
    },

    async chatImage(projectPath, path) {
      parseProjectPath(projectPath)
      checkedPicturePath(path)
      await wait(200, 500)
      if (path !== MOCK_SHOT_PATH && path !== PICTURE && !path.endsWith(`/${PICTURE}`)) throw new Error(`Could not read ${path}: it does not exist in the environment`)
      return { data: MOCK_SHOT_PNG, mime: 'image/png', size: Math.floor(MOCK_SHOT_PNG.length * 3 / 4) }
    },

    // The simulated CLIs start no MCP servers.
    hasScreen: async () => false,

    async ghDetail(projectPath, ref) {
      const { instance } = parseProjectPath(projectPath)
      if (providerOf(ref) === 'gitlab') {
        const t = glTargetOfRef(ref)
        await wait(300, 800)
        return gitlab.detail(t, instance)
      }
      const t = targetOfRef(ref)
      ghDetailArgv(t) // the same validation as the real one
      await wait(300, 800)
      return github.detail(t, instance)
    },

    async ghResolve(projectPath, reference) {
      const { instance, dir } = parseProjectPath(projectPath)
      const project = forgeOfMock(projectPath)
      const where = route(reference, [], project, instance)
      await wait(300, 800)
      if (where.to === 'gitlab') return gitlab.detail(where.target, instance)
      const parsed = parseReference(reference)
      let repo = { owner: '', repo: '' }
      if (parsed.kind === 'number') {
        // The real one reads the project's git remotes: every other mock project is on github.com/acme.
        if (!repoOf(projectPath)) throw new Error(`${NO_FORGE} (The project folder is not a git repository.)`)
        repo = mockRepoOf(mainOf(projectPath).dir.split('/').pop() ?? dir)
      }
      const t = targetOf(parsed, repo)
      ghDetailArgv(t)
      return github.detail(t, instance)
    },

    async ghOpenItems(projectPath) {
      await wait(300, 800)
      const repo = forgeOfMock(projectPath)
      if (!repo) throw new Error(`${NO_FORGE} (The project folder is not a git repository.)`)
      return repo.provider === 'gitlab' ? gitlab.open() : github.open({ owner: repo.owner, repo: repo.repo })
    },

    async ghRepo(projectPath) {
      await wait(100, 300)
      return forgeOfMock(projectPath)
    },

    async ghMerge(projectPath, ref, method, headSha) {
      const { instance } = parseProjectPath(projectPath)
      if (providerOf(ref) === 'gitlab') {
        const t = glTargetOfRef(ref)
        if (ref.kind !== 'pr') throw new Error('Only merge requests can be merged; that is an issue.')
        glMergeArgv(t, method, headSha) // the same validation as the real one
        await wait(700, 1400)
        gitlab.merge(t, method, headSha, instance)
        return
      }
      const t = targetOfRef(ref)
      if (ref.kind !== 'pr') throw new Error('Only a pull request can be merged.')
      ghMergeArgv(t, method, headSha) // the same validation as the real one
      await wait(700, 1400)
      github.merge(t, method, headSha, instance)
    },

    async ghJob(projectPath, url) {
      parseProjectPath(projectPath)
      if (isGlJobUrl(url)) {
        parseGlJobUrl(url)
        await wait(400, 900)
        return gitlab.job(url)
      }
      parseJobUrl(url)
      await wait(400, 900)
      try {
        return github.job(url)
      } catch (e) {
        // The release builds' jobs come from the desktop preview's story, which registered them.
        try { return mockGhJob(url) } catch { throw e }
      }
    },

    // The desktop preview's releases story (`~/composables/mockReleases`), the same for every GitHub repository.
    async ghRuns(path, branch, count) {
      return (await this.ghReleases(path, 10)).runs.filter(run => !branch || run.headBranch === branch).slice(0, count)
    },

    async ghReleases(projectPath, count) {
      await wait(400, 900)
      if (!repoOf(projectPath)) throw new Error(NO_GITHUB)
      if (onGitlab(projectPath)) return gitlab.releases(count)
      const data = mockGhReleases(mainOf(projectPath).dir, count)
      const releases = data.releases.map((r): Release => ({ ...r, bodyHtml: '', body: r.bodyHtml ? mockNotes(r.tag) : '' }))
      return { ...data, provider: 'github', releases }
    },

    async ghTagRun(projectPath, tag) {
      checkTag(tag)
      await wait(300, 700)
      if (!repoOf(projectPath)) throw new Error(NO_GITHUB)
      if (onGitlab(projectPath)) return gitlab.run({ tag })
      return mockGhTagRun(mainOf(projectPath).dir, tag)
    },

    async ghRun(projectPath, id) {
      checkRunId(id)
      await wait(300, 700)
      if (!repoOf(projectPath)) throw new Error(NO_GITHUB)
      if (onGitlab(projectPath)) {
        const d = gitlab.run({ id })
        if (!d) throw new Error(`There is no run ${id}.`)
        return d
      }
      return mockGhRun(mainOf(projectPath).dir, id)
    },

    async ghRunAction(projectPath, id, action) {
      if (onGitlab(projectPath)) {
        glRunActionArgv(MOCK_GITLAB, id, action, 'main') // the same validation as the real one
        await wait(500, 1000)
        gitlab.runAction(id, action)
        return
      }
      runActionArgv({ owner: 'acme', repo: 'app' }, id, action) // the same validation as the real one
      await wait(500, 1000)
      if (!repoOf(projectPath)) throw new Error(NO_GITHUB)
      mockGhRunAction(mainOf(projectPath).dir, id, action)
    },

    async ghPrCreate(projectPath, base) {
      ghPrCreateArgv(base) // the same validation as the real one
      await wait(900, 1600)
      const repo = repoOf(projectPath)
      const { instance } = parseProjectPath(projectPath)
      const gl = onGitlab(projectPath)
      const noun = gl ? 'merge request' : 'pull request'
      if (!repo) throw new Error(`The project folder in ${instance} is not a git repository.`)
      if (!repo.branch) throw new Error(`HEAD is detached, so there is no branch to open a ${noun} from. Switch to a branch first.`)
      if (!repo.upstream) throw new Error(`${repo.branch} is not on ${gl ? 'GitLab' : 'GitHub'} yet. Push it first, then open the ${noun}.`)
      if (gl) return gitlab.mrCreate(repo.branch, base === null ? null : base.trim())
      const name = mainOf(projectPath).dir.split('/').pop() ?? 'project'
      return github.prCreate(mockRepoOf(name), repo.branch, base === null ? null : base.trim(), instance)
    },

    spawnFor(agent, projectPath): SpawnFn {
      return simulatedSpawn(agent, projectPath)
    },

    async reset() {},

    // Simulated runs never lose a connection.
    reconnectNow() {},
    watchConnections() { return () => {} },
  }
  return withMockState(backend, state)
}
