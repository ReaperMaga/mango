/**
 * Takes a current picture of every screen of the web preview, and says what looks wrong in it:
 *
 *   CI=1 npx expo start --web --port 8099        a running preview, in its own terminal
 *   pnpm screens --url http://localhost:8099     every screen, dark and light, in English
 *   pnpm screens --check                         only: has every route of src/app an entry? (a test asks the same)
 *   pnpm screens --list                          the names there are
 *
 *   --only <part>[,<part>]   screens whose `<screen>-<state>` contains one of the parts
 *   --scheme dark,light      which of the two (both)
 *   --locale en,de,ru        which languages (en)
 *   --text large             with the largest text of Settings > Appearance
 *   --size 320x568          another phone's size than 390x844
 *   --out <folder>           where to, outside the repository (a new temporary folder)
 *   --jobs <n>               pages open at once (6)
 *
 * Pictures are 390x844 at a phone's scale: `<screen>-<state>-<scheme>[-<locale>][-large].png`. A state that is longer
 * than the screen may ask for more of it: `<state>-2`, `<state>-3`. `report.json` has an entry per picture:
 *
 *   errors        what the page wrote to the console as an error, and what it threw
 *   wide          elements that stick out of the screen's sides, where nothing scrolls sideways
 *   clipped       text cut off by its box without an ellipsis
 *   shortened     text that ends in an ellipsis (often meant: a long title in one line)
 *   small         what can be tapped and is under 44 by 44 points, its `hitSlop` counted
 *   untranslated  German and Russian: Mango's text that reads as in English. Sample data and messages that are the
 *                 same in both languages are left out, so what is listed is a candidate, not a proof
 *
 * A step that fails (a button that is not there) is reported with what the screen offers instead, its picture is taken
 * as it is, and the others go on; the command then ends with exit code 1.
 *
 * It needs Chromium and playwright-core, which the global `@playwright/mcp` brings. Elsewhere name them:
 * MANGO_PLAYWRIGHT=<folder of playwright-core> MANGO_CHROMIUM=<program>.
 *
 * To add a screen, add it to `SCREENS`: its route, its address, and the taps that lead to the state. Buttons are named
 * by their message (`'settings.title'`), so the same steps work in every language; sample data by its words (`{ text }`).
 * Plain TypeScript for Node, no dependencies of its own.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire, registerHooks } from 'node:module'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Key } from '../src/i18n/translate.ts'

const MOBILE = fileURLToPath(new URL('..', import.meta.url))
const REPO = dirname(MOBILE.replace(/[\\/]$/, ''))
/** A phone's size in points; `--size` takes another. */
let WIDTH = 390
let HEIGHT = 844
/** Its news was read: Home does not announce it. */
const VERSION = (JSON.parse(readFileSync(join(MOBILE, 'app.json'), 'utf8')) as { expo: { version: string } }).expo.version

/* ---------- the screens ---------- */

type Locale = 'en' | 'de' | 'ru'
type Scheme = 'dark' | 'light'
type Params = Record<string, string>

/** What a step looks for: a message by its key, one with values, or words of the sample data (a part is enough). */
type Name = Key | readonly [key: Key, params: Record<string, string | number>, count?: number] | { text: string }

type Step =
  | { tap: Name; nth?: number }
  | { hold: Name }
  /** Into the field of that name, or the last one there is. */
  | { type: string; into?: Name }
  /** Until this is on the screen. */
  | { see: Name }
  | { wait: number }
  /** To the end of what scrolls. */
  | { scroll: 'end' }

interface Shot {
  state: string
  /** The address: the route's own when left out. */
  at?: string
  params?: Params
  steps?: Step[]
  /** Saved settings the page starts with, by their storage key. */
  saved?: Record<string, unknown>
  /** Nothing can be saved once the page is there, as on a phone without room. */
  full?: true
  /** Take the picture this long after the first content, without waiting for the page to rest: what loading looks like. */
  after?: number
  /** Further pictures, one screen further down each. */
  more?: number
}

interface Screen { screen: string; route: string; shots: Shot[] }

const API = 'env://mock-forge/dev/home/agent/work/shop-api'
const MANGO = 'env://mock-forge/dev/home/agent/work/mango'
const LONG = 'env://mock-forge/dev/home/agent/work/customer-notifications-and-webhook-delivery-service'
const LAB = 'env://mock-forge/sandbox/home/agent/work/scratch'
const SHOP = 'env://mock-shared/shop/home/agent/work/shop'
/** A server that is not in the list. */
const GONE = 'env://gone/dev/home/agent/work/shop-api'

const chat = (name: string) => `/chat/demo-mock-forge-dev-${name}`

/** The usual three beside a screen's own: reading, nothing there, out of reach. */
const states = (params: Params = {}, at?: string): Shot[] => [
  { state: 'slow', at, params: { ...params, mock: 'slow' }, after: 1200 },
  { state: 'empty', at, params: { ...params, mock: 'empty' } },
  { state: 'fail', at, params: { ...params, mock: 'fail' } },
]

const RUNS = ['plan', 'approval', 'work', 'review', 'question', 'signoff', 'paused', 'failed', 'notmet', 'done', 'elsewhere', 'legacy'] as const
const run = (name: typeof RUNS[number]): Params => ({ path: API, id: `o-mock-${name}`, runs: name })
/** Runs of slices, as `src/remote/mockSlices.ts` has them. */
const SLICES = ['planning', 'trying', 'plan', 'questions', 'replanned', 'changing', 'building', 'talking', 'aside', 'checks', 'limit', 'signin', 'look', 'failed', 'folder', 'paused', 'done', 'branch', 'large', 'stuck', 'end', 'rule', 'over', 'empty', 'provider', 'provider-over'] as const
const slices = (name: typeof SLICES[number]): Params => ({ path: API, id: `o-slices-${name}`, slices: name })

/** Written into the field at the foot of the screen, and sent. */
const send = (words: string): Step[] => [{ type: words }, { tap: 'chat.composer.send' }]
const MISSION = { 'mango.prefs': { plugins: ['mission-control'] } }
const RULES = [
  { id: 'r1', kind: 'command', pattern: 'pnpm test', action: 'allow' },
  { id: 'r2', kind: 'command', pattern: 'git push --force-with-lease origin feat/customer-notifications', action: 'allow' },
  { id: 'r3', kind: 'command', pattern: 'rm', action: 'deny' },
]
/** The commit `mango` stands on (`HEAD` of `src/remote/gitBatch/preview.ts`). */
const HEAD = '1f0c9a4be2d7536880a1c3e5f7092b4d6e8fa0b1'
const link = (name: string, item: string): Params => ({ chat: `demo-mock-forge-dev-shop-api-${name}`, key: `github.com/acme/${item}` })
const job = (id: number, name: string): Params => ({ path: API, url: `https://github.com/acme/shop-api/actions/runs/18024410/job/${id}`, name, workflow: 'CI' })

/** What follows `mango://join/` in a share link; its key and host are made up. `ends` in seconds, 0 for never. */
function shareLink(ends: number): string {
  const wire = (part: Buffer) => Buffer.concat([Buffer.from([0, 0, 0, part.length]), part])
  const hostKey = Buffer.concat([wire(Buffer.from('ssh-ed25519')), wire(Buffer.alloc(32, 7))]).toString('base64')
  return Buffer.from(JSON.stringify({
    v: 1, id: 'preview-share', n: 'dev', f: 'forge/dev', h: '203.0.113.24', p: 22001, u: 'agent', k: Buffer.alloc(32, 9).toString('base64url'), hk: hostKey, e: ends,
  })).toString('base64url')
}

export const SCREENS: Screen[] = [
  {
    screen: 'home', route: 'index.tsx', shots: [
      { state: 'normal', params: { runs: 'work,question' }, more: 2 },
      { state: 'status', saved: { 'mango.prefs': { homeView: 'status' } }, more: 1 },
      { state: 'search', steps: [{ type: 'export', into: 'm.home.search' }] },
      { state: 'no-match', steps: [{ type: 'zebra', into: 'm.home.search' }] },
      { state: 'needs-you', params: { runs: 'question,approval,signoff' }, steps: [{ tap: ['shell.activity.needs', {}, 3] }] },
      { state: 'project-menu', steps: [{ hold: { text: 'shop-api' } }] },
      { state: 'project-closed', steps: [{ hold: { text: 'scratch' } }, { tap: ['shell.titlebar.closeProject', { name: 'scratch' }] }] },
      { state: 'all-closed', saved: { 'mango.prefs': { closedProjects: Object.fromEntries([API, MANGO, LONG, LAB, SHOP, `${SHOP}-admin`].map(p => [p, 4e12])) } } },
      { state: 'chat-menu', steps: [{ hold: { text: 'Checkout test fails' } }] },
      { state: 'chat-delete', steps: [{ hold: { text: 'Checkout test fails' } }, { tap: 'shell.chat.delete' }] },
      { state: 'whats-new', saved: { 'mango.prefs': { seenVersion: '0.1.0' } } },
      { state: 'mission-control', saved: { 'mango.prefs': { plugins: ['mission-control'] } } },
      { state: 'first-start', params: { mock: 'none' } },
      ...states(),
    ],
  },
  {
    screen: 'new-chat', route: 'index.tsx', shots: [
      { state: 'project', steps: [{ tap: 'shell.chat.new' }] },
      { state: 'options', at: '/project', params: { path: API }, steps: [{ tap: 'shell.chat.new' }], more: 1 },
      { state: 'permissions', at: '/project', params: { path: API }, steps: [{ tap: 'shell.chat.new' }, { tap: 'chat.run.permissions' }] },
      { state: 'folder', steps: [{ tap: 'shell.chat.new' }, { tap: 'm.tools.pickFolder' }] },
      { state: 'long', at: '/project', params: { path: LONG }, steps: [{ tap: 'shell.chat.new' }] },
      { state: 'empty', params: { mock: 'empty' }, steps: [{ tap: 'shell.chat.new' }] },
      { state: 'fail', at: '/project', params: { path: API, mock: 'fail' }, steps: [{ tap: 'shell.chat.new' }] },
    ],
  },
  {
    screen: 'project', route: 'project.tsx', shots: [
      { state: 'normal', params: { path: API, runs: 'work' }, more: 1 },
      { state: 'long', params: { path: LONG }, more: 1 },
      { state: 'gitlab', params: { path: LAB }, more: 1 },
      { state: 'permissions', params: { path: API }, steps: [{ tap: 'settings.projects.permissions' }] },
      { state: 'gone', params: { path: GONE } },
      ...states({ path: API }),
    ],
  },
  {
    screen: 'chat', route: 'chat/[id].tsx', shots: [
      { state: 'normal', at: chat('shop-api-refunds'), more: 1 },
      { state: 'tools', at: chat('mango-1'), more: 1 },
      { state: 'long-title', at: chat('shop-api-long-title') },
      { state: 'failed', at: chat('shop-api-flaky-ci') },
      { state: 'picture', at: '/chat/demo-mock-shared-shop-shop-reviews', steps: [{ wait: 600 }] },
      { state: 'archived', at: chat('shop-api-mongo-spike') },
      { state: 'works', at: chat('shop-api-pagination'), steps: [...send('Add a test'), { wait: 700 }] },
      { state: 'approval', at: chat('shop-api-pagination'), steps: [...send('Add a test'), { see: 'chat.approval.allow' }] },
      { state: 'question', at: chat('shop-api-pagination'), steps: [...send('Ask me a question'), { see: 'chat.question.dismiss' }] },
      { state: 'yes-or-no', at: chat('mango-0'), steps: [...send('Answer yes or no')] },
      { state: 'queue', at: chat('shop-api-pagination'), steps: [...send('Add a test'), { type: 'And one for the empty list' }, { tap: 'chat.composer.queue' }] },
      { state: 'menu', at: chat('shop-api-refunds'), steps: [{ tap: 'm.composer.chatActions' }] },
      { state: 'rename', at: chat('shop-api-refunds'), steps: [{ tap: 'm.composer.chatActions' }, { tap: 'common.actions.rename' }] },
      { state: 'find', at: chat('shop-api-refunds'), steps: [{ tap: 'm.composer.chatActions' }, { tap: 'shell.shortcuts.labels.find-chat' }, { type: 'key', into: 'chat.pane.find' }] },
      { state: 'message-menu', at: chat('shop-api-refunds'), steps: [{ tap: 'm.chat.actions' }] },
      { state: 'attach', at: chat('shop-api-refunds'), steps: [{ tap: 'm.composer.attachFiles' }] },
      { state: 'model', at: chat('shop-api-refunds'), steps: [{ tap: { text: 'Claude Code: ' } }] },
      { state: 'steps', at: chat('shop-api-refunds'), steps: [{ tap: ['chat.steps.read', {}, 1] }, { tap: { text: '+24 −2' } }], more: 1 },
      { state: 'background', at: chat('shop-api-pagination'), steps: [...send('Run the tests in the background'), { see: ['chat.tasks.inBackground', { n: 2 }] }, { see: 'chat.approval.allow' }] },
      { state: 'tasks', at: chat('shop-api-pagination'), steps: [...send('Run the tests in the background'), { see: ['chat.tasks.inBackground', { n: 2 }] }, { tap: ['chat.tasks.inBackground', { n: 2 }] }] },
      { state: 'context', at: chat('shop-api-pagination'), steps: [...send('Add a long answer'), { wait: 4000 }, { tap: { text: 'Claude Code: ' } }, { tap: 'chat.context.name' }] },
      { state: 'ask', at: chat('shop-api-refunds'), steps: [{ tap: { text: 'Claude Code: ' } }, { tap: 'chat.run.ask' }] },
      { state: 'permissions', at: chat('shop-api-refunds'), steps: [{ tap: ['chat.composer.permissions', { mode: '' }] }] },
      { state: 'links', at: chat('shop-api-refunds'), steps: [{ tap: 'm.composer.chatActions' }, { tap: 'links.panel.label.github' }, { wait: 900 }] },
      { state: 'elsewhere', at: '/chat/o-mock-elsewhere-lead', params: { runs: 'elsewhere' } },
      { state: 'commands', at: chat('shop-api-refunds'), steps: [{ type: '/' }] },
      { state: 'gone', at: '/chat/none' },
      ...states({}, chat('shop-api-refunds')),
    ],
  },
  {
    screen: 'changes', route: 'changes.tsx', shots: [
      { state: 'normal', params: { path: MANGO } },
      { state: 'clean', params: { path: API } },
      { state: 'merge', params: { path: API, git: 'merge' }, more: 1 },
      { state: 'rebase', params: { path: API, git: 'rebase' } },
      { state: 'conflict', params: { path: API, git: 'merge' }, steps: [{ tap: { text: 'discounts.ts' } }] },
      { state: 'conflict-picture', params: { path: API, git: 'merge' }, steps: [{ tap: { text: 'price-list.png' } }] },
      { state: 'abort', params: { path: API, git: 'merge' }, steps: [{ tap: 'git.merge.abortDo.merge' }] },
      { state: 'menu', params: { path: MANGO }, steps: [{ tap: 'm.gitChanges.menu' }] },
      { state: 'discard-all', params: { path: MANGO }, steps: [{ tap: 'm.gitChanges.menu' }, { tap: 'git.panel.discardAllItem' }] },
      { state: 'file-menu', params: { path: MANGO }, steps: [{ hold: { text: 'checkout.ts' } }] },
      { state: 'commit-menu', params: { path: MANGO }, steps: [{ type: 'feat: refunds' }, { tap: 'git.panel.moreCommit' }] },
      ...states({ path: MANGO }),
    ],
  },
  {
    screen: 'diff', route: 'diff.tsx', shots: [
      { state: 'normal', params: { path: MANGO, file: 'src/orders/checkout.ts', staged: '0' } },
      { state: 'menu', params: { path: MANGO, file: 'src/orders/checkout.ts', staged: '0' }, steps: [{ tap: 'git.diff.actions' }] },
      { state: 'none', params: { path: API, file: 'src/main.ts' } },
      ...states({ path: MANGO, file: 'src/orders/checkout.ts', staged: '0' }).filter(s => s.state !== 'empty'),
    ],
  },
  {
    screen: 'history', route: 'history.tsx', shots: [
      { state: 'normal', params: { path: API } },
      { state: 'past', params: { path: MANGO }, more: 1 },
      { state: 'search', params: { path: MANGO }, steps: [{ type: 'invoice', into: 'git.log.searchLabel' }, { wait: 500 }] },
      { state: 'no-match', params: { path: MANGO }, steps: [{ type: 'zebra', into: 'git.log.searchLabel' }, { wait: 500 }] },
      { state: 'branches', params: { path: API }, steps: [{ tap: 'git.log.allBranches' }] },
      { state: 'commit-menu', params: { path: MANGO }, steps: [{ hold: { text: 'fix' } }] },
      { state: 'new-branch', params: { path: MANGO }, steps: [{ hold: { text: 'fix' } }, { tap: 'git.log.newBranchHere' }] },
      ...states({ path: API }),
    ],
  },
  {
    screen: 'commit', route: 'commit.tsx', shots: [
      { state: 'normal', params: { path: MANGO, hash: HEAD }, more: 1 },
      { state: 'menu', params: { path: MANGO, hash: HEAD }, steps: [{ tap: ['git.log.moreActionsFor', { commit: HEAD.slice(0, 7) }] }] },
      { state: 'unknown', params: { path: MANGO, hash: 'f'.repeat(40) } },
      ...states({ path: MANGO, hash: HEAD }).filter(s => s.state !== 'empty'),
    ],
  },
  {
    screen: 'commit-diff', route: 'commit-diff.tsx', shots: [
      { state: 'normal', at: '/commit', params: { path: MANGO, hash: HEAD }, steps: [{ tap: { text: '.ts' } }] },
      ...states({ path: MANGO, hash: HEAD, file: 'src/orders/checkout.ts' }).filter(s => s.state !== 'empty'),
    ],
  },
  {
    screen: 'git', route: 'workspace.tsx', shots: [
      { state: 'normal', params: { path: API, tool: 'git' }, more: 1 },
      { state: 'merge', params: { path: API, tool: 'git', git: 'merge' } },
      { state: 'long', params: { path: LONG, tool: 'git' } },
      { state: 'branch', params: { path: API, tool: 'git' }, steps: [{ tap: { text: 'feat/pricing' } }] },
      { state: 'rename', params: { path: API, tool: 'git' }, steps: [{ tap: { text: 'feat/pricing' } }, { tap: 'common.actions.rename' }] },
      { state: 'delete', params: { path: API, tool: 'git' }, steps: [{ tap: { text: 'feat/pricing' } }, { tap: 'git.branches.deleteItem' }] },
      { state: 'worktree', params: { path: API, tool: 'git' }, steps: [{ tap: 'worktrees.end.action' }] },
      ...states({ path: API, tool: 'git' }),
    ],
  },
  {
    screen: 'files', route: 'workspace.tsx', shots: [
      { state: 'normal', params: { path: API, tool: 'files' } },
      { state: 'folder', params: { path: API, tool: 'files', folder: 'src/orders' } },
      { state: 'empty-folder', params: { path: API, tool: 'files', folder: 'logs' } },
      { state: 'file', params: { path: API, tool: 'files', file: 'src/orders/checkout.ts' } },
      { state: 'picture', params: { path: API, tool: 'files', file: 'product-page.png' } },
      { state: 'missing', params: { path: API, tool: 'files', file: 'src/none.ts' } },
      ...states({ path: API, tool: 'files' }),
    ],
  },
  {
    screen: 'terminal', route: 'workspace.tsx', shots: [
      { state: 'normal', params: { path: API, tool: 'terminal' }, steps: [{ type: 'pnpm test' }, { tap: 'chat.composer.send' }] },
      { state: 'saved', params: { path: API, tool: 'terminal' }, steps: [{ type: 'pnpm test --watch' }, { tap: 'm.tools.savedCommands' }] },
      ...states({ path: API, tool: 'terminal' }).filter(s => s.state !== 'empty'),
    ],
  },
  {
    screen: 'browser', route: 'workspace.tsx', shots: [
      { state: 'normal', params: { path: API, tool: 'browser' } },
      { state: 'open', params: { path: API, tool: 'browser', port: '3000', ports: '3000,5173' } },
      { state: 'wrong-port', params: { path: API, tool: 'browser' }, steps: [{ type: '70000', into: 'm.tools.port' }, { tap: 'm.tools.openPreview' }] },
      { state: 'slow', params: { path: API, tool: 'browser', port: '3000', mock: 'slow' }, steps: [{ tap: 'm.tools.openPreview' }] },
      { state: 'fail', params: { path: API, tool: 'browser', port: '3000', mock: 'fail' }, steps: [{ tap: 'm.tools.openPreview' }, { see: 'm.tools.previewEnded' }] },
    ],
  },
  {
    screen: 'actions', route: 'workspace.tsx', shots: [
      { state: 'normal', params: { path: API, tool: 'actions' }, more: 1 },
      { state: 'gitlab', params: { path: LAB, tool: 'actions' } },
      ...states({ path: API, tool: 'actions' }),
    ],
  },
  {
    screen: 'pull', route: 'pull.tsx', shots: [
      { state: 'normal', params: link('refunds', 'shop-api#128'), more: 2 },
      { state: 'failing', params: link('flaky-ci', 'shop-api#134'), more: 1 },
      { state: 'issue', params: link('refunds', 'shop-api#97'), more: 1 },
      { state: 'gitlab', params: { chat: 'demo-mock-forge-sandbox-scratch-bun-store', key: 'gitlab.com/acme/labs/scratch!12' }, more: 1 },
      { state: 'menu', params: link('refunds', 'shop-api#128'), steps: [{ tap: 'common.actions.more' }] },
      { state: 'unlink', params: link('refunds', 'shop-api#128'), steps: [{ tap: 'common.actions.more' }, { tap: 'links.panel.unlink' }] },
      { state: 'unlinked', params: link('refunds', 'shop-api#1') },
      ...states(link('refunds', 'shop-api#128')).filter(s => s.state !== 'empty'),
    ],
  },
  {
    screen: 'check', route: 'check.tsx', shots: [
      { state: 'failed', params: job(51007002, 'Test (node 24)'), more: 1 },
      { state: 'passed', params: job(51007001, 'Lint') },
      { state: 'running', params: job(51007003, 'Test (node 22)') },
      { state: 'no-log', params: { path: API, url: 'https://coverage.example.com/acme/shop-api/134', name: 'ci/coverage' } },
      ...states(job(51007002, 'Test (node 24)')).filter(s => s.state !== 'empty'),
    ],
  },
  {
    screen: 'releases', route: 'releases.tsx', shots: [
      { state: 'normal', params: { path: API }, more: 1 },
      { state: 'gitlab', params: { path: LAB } },
      { state: 'no-match', params: { path: API }, steps: [{ type: 'zebra', into: 'releases.find' }] },
      ...states({ path: API }),
    ],
  },
  {
    screen: 'release', route: 'release.tsx', shots: [
      { state: 'normal', params: { path: API, key: 'tag:v0.1.28' }, more: 1 },
      { state: 'building', params: { path: API, key: 'tag:v0.1.29' }, more: 1 },
      { state: 'gone', params: { path: API, key: 'tag:v9.9.9' } },
      ...states({ path: API, key: 'tag:v0.1.28' }).filter(s => s.state !== 'empty'),
    ],
  },
  {
    screen: 'join', route: 'join/index.tsx', shots: [
      { state: 'normal' },
      { state: 'bad-link', steps: [{ type: 'mango://join/broken', into: 'm.envs.orPaste' }] },
    ],
  },
  {
    screen: 'join-link', route: 'join/[payload].tsx', shots: [
      { state: 'normal', at: `/join/${shareLink(0)}` },
      { state: 'expired', at: `/join/${shareLink(1_760_000_000)}` },
      { state: 'broken', at: '/join/broken' },
    ],
  },
  {
    screen: 'add-server', route: 'add-server.tsx', shots: [
      { state: 'normal' },
      { state: 'filled', steps: [{ type: 'ops@build-server.a-long-company-name.example.net', into: 'envs.host.ssh' }] },
      { state: 'trust', steps: [{ type: 'ops@build.example.net', into: 'envs.host.ssh' }, { tap: 'm.tools.continue' }, { wait: 600 }] },
      { state: 'wrong', steps: [{ type: 'build server', into: 'envs.host.ssh' }, { type: '70000', into: 'envs.host.port' }, { tap: 'm.tools.continue' }] },
      { state: 'slow', params: { mock: 'slow' }, steps: [{ type: 'ops@build.example.net', into: 'envs.host.ssh' }, { tap: 'm.tools.continue' }] },
      { state: 'fail', params: { mock: 'fail' }, steps: [{ type: 'ops@build.example.net', into: 'envs.host.ssh' }, { tap: 'm.tools.continue' }, { wait: 300 }, { scroll: 'end' }] },
      { state: 'other-key', steps: [{ type: 'ops@rsa.example.net', into: 'envs.host.ssh' }, { tap: 'm.tools.continue' }, { wait: 300 }, { scroll: 'end' }] },
      { state: 'trust-fail', full: true, steps: [{ type: 'ops@build.example.net', into: 'envs.host.ssh' }, { tap: 'm.tools.continue' }, { wait: 600 }, { tap: 'm.envs.trust' }, { wait: 300 }, { scroll: 'end' }] },
    ],
  },
  {
    screen: 'env', route: 'env/[id]/index.tsx', shots: [
      { state: 'normal', at: '/env/mock-forge' },
      { state: 'shared', at: '/env/mock-shared' },
      { state: 'lore', at: '/env/mock-shared', params: { server: 'admin' }, steps: [{ tap: 'm.server.loreSignIn' }, { wait: 400 }] },
      { state: 'lore-page', at: '/env/mock-shared', steps: [{ tap: 'm.server.loreSignIn' }, { wait: 400 }, { type: 'lore.example.com', into: 'm.server.lore' }, { tap: 'common.actions.signIn' }, { wait: 500 }] },
      { state: 'menu', at: '/env/mock-forge', steps: [{ tap: 'envs.instance.moreActions' }] },
      { state: 'key', at: '/env/mock-forge', steps: [{ tap: 'envs.instance.moreActions' }, { tap: 'm.envs.key' }] },
      { state: 'remove', at: '/env/mock-forge', steps: [{ tap: 'envs.instance.moreActions' }, { tap: 'envs.server.removeMore' }] },
      { state: 'instance-menu', at: '/env/mock-forge', steps: [{ tap: ['m.envs.menuOf', { name: 'dev' }] }] },
      { state: 'gone', at: '/env/none' },
      ...states({}, '/env/mock-forge'),
    ],
  },
  {
    screen: 'instance', route: 'env/[id]/[instance].tsx', shots: [
      { state: 'normal', at: '/env/mock-forge/dev', more: 1 },
      { state: 'stopped', at: '/env/mock-forge/build-vm' },
      { state: 'menu', at: '/env/mock-forge/dev', steps: [{ tap: ['m.envs.menuOf', { name: 'dev' }] }] },
      { state: 'stop', at: '/env/mock-forge/dev', steps: [{ tap: ['m.envs.menuOf', { name: 'dev' }] }, { tap: 'envs.common.stop' }] },
      { state: 'tools', at: '/env/mock-forge/dev', steps: [{ tap: 'm.envs.tools' }] },
      ...states({}, '/env/mock-forge/dev'),
    ],
  },
  { screen: 'settings', route: 'settings/index.tsx', shots: [{ state: 'normal' }] },
  {
    screen: 'settings-general', route: 'settings/general.tsx', shots: [
      { state: 'normal' }, { state: 'language', steps: [{ tap: 'general.language.label' }] },
    ],
  },
  {
    screen: 'settings-appearance', route: 'settings/appearance.tsx', shots: [
      { state: 'normal', more: 1 }, { state: 'font', steps: [{ tap: 'appearance.fontUi.label' }] },
    ],
  },
  {
    screen: 'settings-notifications', route: 'settings/notifications.tsx', shots: [
      { state: 'normal' }, { state: 'on', saved: { 'mango.prefs': { notify: { enabled: true } } } },
    ],
  },
  {
    screen: 'settings-voice', route: 'settings/voice.tsx', shots: [
      { state: 'normal' }, { state: 'language', steps: [{ tap: 'agents.voice.language' }] },
    ],
  },
  { screen: 'settings-agents', route: 'settings/agents.tsx', shots: [{ state: 'normal' }, ...states()] },
  {
    screen: 'settings-agent', route: 'settings/agent.tsx', shots: [
      { state: 'claude', params: { agent: 'claude' }, more: 1 },
      { state: 'codex', params: { agent: 'codex' } },
      { state: 'opencode', params: { agent: 'opencode' } },
      ...states({ agent: 'claude' }),
    ],
  },
  {
    screen: 'settings-chats', route: 'settings/chats.tsx', shots: [
      { state: 'normal' }, { state: 'permissions', steps: [{ tap: 'behavior.permissions.label' }] },
    ],
  },
  {
    screen: 'settings-rules', route: 'settings/rules.tsx', shots: [
      { state: 'none', params: { path: API } },
      { state: 'normal', params: { path: LONG }, saved: { 'mango.prefs': { projectRules: { [LONG]: RULES } } } },
      { state: 'add', params: { path: API }, steps: [{ tap: 'rules.addMore' }] },
    ],
  },
  {
    screen: 'settings-environments', route: 'settings/environments.tsx', shots: [
      { state: 'normal' }, { state: 'empty', params: { mock: 'none' } }, ...states().filter(s => s.state !== 'empty'),
    ],
  },
  {
    screen: 'settings-server', route: 'settings/server.tsx', shots: [
      { state: 'normal' },
      { state: 'wrong', steps: [{ type: 'http://mango.example.com', into: 'm.server.address' }, { tap: 'm.server.connect' }] },
      { state: 'down', steps: [{ type: 'down.example.com', into: 'm.server.address' }, { tap: 'm.server.connect' }, { wait: 700 }] },
      { state: 'waiting', params: { server: 'waiting' } },
      { state: 'denied', steps: [{ type: 'denied.example.com', into: 'm.server.address' }, { tap: 'm.server.connect' }, { see: 'm.server.denied' }] },
      { state: 'expired', steps: [{ type: 'expired.example.com', into: 'm.server.address' }, { tap: 'm.server.connect' }, { see: 'm.server.expired' }] },
      { state: 'admin', params: { server: 'admin' }, more: 1 },
      { state: 'added', params: { server: 'admin' }, steps: [{ tap: ['m.server.addNamed', { name: 'studio' }] }, { wait: 1300 }] },
      { state: 'no-host-key', params: { server: 'admin' }, steps: [{ tap: ['m.server.addNamed', { name: 'lab' }] }, { wait: 1300 }] },
      { state: 'member', params: { server: 'member' } },
      { state: 'signed-out', params: { server: 'out' } },
      { state: 'disconnect', params: { server: 'admin' }, steps: [{ tap: ['m.server.addNamed', { name: 'studio' }] }, { wait: 1300 }, { tap: 'm.server.disconnect' }, { wait: 400 }] },
      { state: 'disconnected', params: { server: 'admin' }, steps: [{ tap: 'm.server.disconnect' }, { wait: 400 }, { tap: 'm.server.disconnectNow' }, { wait: 900 }] },
      { state: 'disconnect-fail', params: { server: 'admin', mock: 'fail' }, steps: [{ tap: 'm.server.disconnect' }, { wait: 400 }, { tap: 'm.server.disconnectNow' }, { wait: 900 }] },
      ...states({ server: 'admin' }),
    ],
  },
  {
    screen: 'settings-plugins', route: 'settings/plugins.tsx', shots: [
      { state: 'normal' }, { state: 'on', saved: MISSION },
    ],
  },
  { screen: 'settings-archive', route: 'settings/archive.tsx', shots: [{ state: 'normal' }, ...states()] },
  { screen: 'settings-about', route: 'settings/about.tsx', shots: [{ state: 'normal', more: 1 }] },
  {
    screen: 'mission-control', route: 'plugins/mission-control.tsx', shots: [
      { state: 'normal', saved: MISSION, params: { runs: 'work,question' }, more: 1 },
      ...states().map(s => ({ ...s, saved: MISSION })),
    ],
  },
  {
    screen: 'runs', route: 'team.tsx', shots: [
      { state: 'normal', params: { path: API, runs: 'all' }, more: 1 },
      { state: 'none', params: { path: API } },
      ...states({ path: API }).filter(s => s.state !== 'empty'),
    ],
  },
  {
    screen: 'run', route: 'team.tsx', shots: [
      ...RUNS.map((name): Shot => ({ state: name, params: run(name), more: name === 'work' || name === 'done' ? 1 : 0 })),
      { state: 'timeline', params: run('work'), steps: [{ tap: 'teamUI.look.time' }], more: 1 },
      { state: 'results', params: run('done'), steps: [{ tap: 'teamUI.look.made' }], more: 1 },
      { state: 'results-none', params: run('work'), steps: [{ tap: 'teamUI.look.made' }] },
      { state: 'find', params: run('work'), steps: [{ tap: 'teamUI.find' }, { type: 'search', into: 'teamUI.find' }] },
      { state: 'menu', params: run('work'), steps: [{ tap: 'teamUI.more' }] },
      { state: 'menu-paused', params: run('paused'), steps: [{ tap: 'teamUI.more' }] },
      { state: 'goal', params: run('paused'), steps: [{ tap: 'teamUI.menu.goal' }] },
      { state: 'message', params: run('work'), steps: [{ type: 'Keep the old endpoint working' }] },
      { state: 'gone', params: { path: API, id: 'o-none' } },
      { state: 'slow', params: { ...run('work'), mock: 'slow' }, after: 1200 },
      { state: 'fail', params: { ...run('work'), mock: 'fail' } },
    ],
  },
  {
    screen: 'slices', route: 'team.tsx', shots: [
      ...SLICES.map((name): Shot => ({ state: name, params: slices(name), more: name === 'large' ? 1 : 0 })),
      { state: 'picked', params: slices('questions'), steps: [{ wait: 800 }, { tap: { text: 'Adyen' } }] },
      { state: 'replan', params: slices('questions'), steps: [{ wait: 800 }, { tap: { text: 'Adyen' } }, { wait: 800 }, { tap: { text: 'Up to five' } }] },
      { state: 'typing', params: slices('building'), steps: [{ type: 'Leave the old endpoint as it is, the shop still calls it from the till.' }] },
      { state: 'next', params: slices('aside'), steps: [{ tap: ['slices.q.count', { at: 1, n: 2 }] }] },
      { state: 'wrong', at: '/team-step', params: { ...slices('done'), step: 'check:vat' }, steps: [{ tap: 'slices.button.wrong' }] },
      { state: 'menu', params: slices('building'), steps: [{ tap: 'slices.more' }] },
      { state: 'menu-over', params: slices('branch'), steps: [{ tap: 'slices.more' }] },
      { state: 'switch', params: slices('branch'), steps: [{ tap: 'slices.more' }, { tap: 'slices.pull' }, { wait: 800 }] },
      { state: 'rules', params: slices('building'), steps: [{ tap: 'slices.more' }, { tap: 'slices.rules.open' }, { wait: 600 }] },
      { state: 'happened', params: slices('done'), steps: [{ tap: 'slices.more' }, { tap: 'slices.menu.happened' }] },
      { state: 'list', params: { path: API, slices: 'building,done,branch' } },
      { state: 'home', at: '/', params: { slices: 'aside' } },
      { state: 'project', at: '/project', params: { path: API, slices: 'building' } },
      { state: 'status', at: '/', params: { slices: 'aside' }, saved: { 'mango.prefs': { homeView: 'status' } } },
      { state: 'mission', at: '/plugins/mission-control', params: { slices: 'aside,done' }, saved: MISSION },
      { state: 'chat', at: '/team-step', params: { ...slices('building'), step: 'charge' }, steps: [{ tap: 'slices.side.chats' }, { tap: 'slices.side.builder' }] },
      { state: 'live', params: { path: API, id: 'o-slices-live', slices: 'live' } },
      { state: 'fail', params: { ...slices('plan'), mock: 'fail' } },
    ],
  },
  {
    screen: 'slice', route: 'team-step.tsx', shots: [
      { state: 'plan', params: { ...slices('plan'), step: 'save-card' } },
      { state: 'plan-more', params: { ...slices('plan'), step: 'save-card' }, steps: [{ tap: 'slices.more' }] },
      { state: 'remove', params: { ...slices('plan'), step: 'save-card' }, steps: [{ tap: 'slices.more' }, { tap: 'slices.edit.remove' }] },
      { state: 'building', params: { ...slices('building'), step: 'charge' }, more: 1 },
      { state: 'stuck', params: { ...slices('stuck'), step: 'charge' }, more: 1 },
      { state: 'problem', params: { ...slices('stuck'), step: 'charge' }, steps: [{ tap: { text: 'A slow network charges twice' } }] },
      { state: 'landed', params: { ...slices('done'), step: 'charge' }, more: 1 },
      { state: 'files', params: { ...slices('stuck'), step: 'charge' }, steps: [{ tap: 'slices.side.files' }, { scroll: 'end' }] },
      { state: 'details', params: { ...slices('stuck'), step: 'charge' }, steps: [{ tap: 'slices.side.details' }, { tap: 'slices.side.did' }, { scroll: 'end' }] },
      { state: 'check', params: { ...slices('done'), step: 'check:double' } },
      { state: 'look', params: { ...slices('look'), step: 'check:vat' } },
      { state: 'run', params: { ...slices('done'), step: 'run' }, more: 2 },
      { state: 'gone', params: { ...slices('done'), step: 'none' } },
    ],
  },
  {
    screen: 'step', route: 'team-step.tsx', shots: [
      { state: 'report', at: '/team', params: run('done'), steps: [{ tap: { text: 'Refund model' } }, { tap: { text: 'Refunds table' } }], more: 1 },
      { state: 'review', at: '/team', params: run('review'), steps: [{ tap: { text: 'API reviewer' } }], more: 1 },
      { state: 'phase', at: '/team', params: run('done'), steps: [{ tap: { text: 'Refund model' } }, { tap: { text: 'Store refunds with their order' } }], more: 1 },
      { state: 'gone', params: { ...run('work'), step: 'none' } },
      { state: 'fail', params: { ...run('work'), step: 'none', mock: 'fail' } },
    ],
  },
  {
    screen: 'team', route: 'team-people.tsx', shots: [
      { state: 'normal', params: run('review'), more: 1 },
      { state: 'settings', params: { ...run('paused'), show: 'settings' }, more: 1 },
      { state: 'settings-running', params: { ...run('work'), show: 'settings' } },
      { state: 'member', params: { ...run('paused'), member: 'lead' }, more: 1 },
      { state: 'slow', params: { ...run('review'), mock: 'slow' }, after: 1200 },
      { state: 'fail', params: { ...run('review'), mock: 'fail' } },
    ],
  },
  {
    screen: 'team-setup', route: 'team-setup.tsx', shots: [
      { state: 'normal', params: { path: API }, more: 1 },
      { state: 'filled', params: { path: LONG }, steps: [{ type: 'Move the nightly invoice export into this API, with its retries, so the old server can be switched off.' }], more: 1 },
      { state: 'builder', params: { path: API }, steps: [{ tap: 'slices.setup.builder' }] },
      { state: 'branch', params: { path: API }, steps: [{ tap: 'slices.setup.intoLabel' }, { tap: 'slices.setup.newBranch' }] },
      { state: 'rules', params: { path: API }, steps: [{ tap: 'slices.rules.title' }, { wait: 600 }] },
      { state: 'open', params: { path: API, slices: 'building' }, more: 1 },
      ...states({ path: API }),
    ],
  },
  {
    screen: 'gallery', route: 'dev/gallery.tsx', shots: [
      { state: 'lists', params: { part: 'lists' }, more: 6 },
      { state: 'controls', params: { part: 'controls' }, more: 6 },
      { state: 'messages', params: { part: 'messages' }, more: 6 },
      { state: 'chat', params: { part: 'chat' }, more: 12 },
      ...['sheet', 'select', 'form', 'confirm'].map(sheet => ({ state: `sheet-${sheet}`, params: { part: 'controls', sheet } })),
    ],
  },
]

/** Files of `src/app` that draw no screen. */
const NO_SCREEN = ['+native-intent.tsx', '_layout.tsx']

/** The routes of `src/app` without an entry, and entries whose route is gone. */
export function routeGaps(): string[] {
  const routes = files(join(MOBILE, 'src/app')).map(f => relative(join(MOBILE, 'src/app'), f).split(sep).join('/')).filter(f => !NO_SCREEN.includes(f))
  const known = new Set(SCREENS.map(s => s.route))
  return [
    ...routes.filter(r => !known.has(r)).map(r => `src/app/${r} has no entry in SCREENS (scripts/screens.ts)`),
    ...[...known].filter(r => !routes.includes(r)).map(r => `src/app/${r} is in SCREENS (scripts/screens.ts), but there is no such route`),
  ]
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : /\.tsx$/.test(name) ? [path] : []
  })
}

/* ---------- the browser ---------- */

/** The few parts of Playwright used here: it is no dependency, so its own types are not there. */
interface Page {
  goto(url: string, o?: object): Promise<unknown>
  emulateMedia(o: { colorScheme: Scheme }): Promise<void>
  evaluate<R>(script: string): Promise<R>
  screenshot(o: { path: string }): Promise<unknown>
  waitForTimeout(ms: number): Promise<void>
  touchscreen: { tap(x: number, y: number): Promise<void> }
  mouse: { move(x: number, y: number): Promise<void>; down(): Promise<void>; up(): Promise<void> }
  keyboard: { insertText(text: string): Promise<void> }
  on(event: string, heard: (e: { type(): string; text(): string; message: string }) => void): void
}
interface Context { pages(): Page[]; close(): Promise<void> }
/** One tab with a profile of its own, in one language. What the page says as an error goes to `heard`. */
interface Tab { page: Page; locale: Locale; heard: string[]; close(): Promise<void> }

/** How to open a tab. Throws when the browser is not there. */
function browser(): (locale: Locale) => Promise<Tab> {
  const core = process.env.MANGO_PLAYWRIGHT ?? '/usr/lib/node_modules/@playwright/mcp/node_modules/playwright-core'
  const program = process.env.MANGO_CHROMIUM ?? '/usr/local/bin/chromium'
  if (!existsSync(core)) throw new Error(`playwright-core is not at ${core}. Install it (npm i -g @playwright/mcp) or set MANGO_PLAYWRIGHT to its folder.`)
  if (!existsSync(program)) throw new Error(`Chromium is not at ${program}. Install it or set MANGO_CHROMIUM to the program.`)
  const { chromium } = createRequire(import.meta.url)(core) as { chromium: { launchPersistentContext(dir: string, o: object): Promise<Context> } }
  return async (locale) => {
    // A profile on disk: only there Chromium keeps the compiled bundle, which is most of what a page load costs.
    const profile = mkdtempSync(join(tmpdir(), 'mango-screens-profile-'))
    const context = await chromium.launchPersistentContext(profile, {
      executablePath: program, headless: true, viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      reducedMotion: 'reduce', locale: REGION[locale],
    })
    const page = context.pages()[0]!
    const tab: Tab = {
      page, locale, heard: [],
      async close() {
        await context.close().catch(() => {})
        rmSync(profile, { recursive: true, force: true })
      },
    }
    // Metro's live reload is not passed on, and says so.
    page.on('console', (e) => { if (e.type() === 'error' && !e.text().startsWith('WebSocket connection to')) tab.heard.push(e.text().slice(0, 400)) })
    page.on('pageerror', e => tab.heard.push(`Uncaught: ${e.message}`.slice(0, 400)))
    return tab
  }
}

/** An empty page of the app's own address, to set its storage up from. */
const BLANK = '/__screens'

/**
 * Passes the preview on, and keeps its scripts and fonts for as long as the command runs. Metro forbids a browser to
 * keep them; a page then loads in three seconds instead of one, and the run would see an edit half way through.
 */
async function serve(preview: string): Promise<{ url: string; close(): void }> {
  interface Answer { status: number; type: string; body: Buffer }
  const kept = new Map<string, Promise<Answer>>()
  const read = async (path: string): Promise<Answer> => {
    const res = await fetch(preview + path)
    return { status: res.status, type: res.headers.get('content-type') ?? 'application/octet-stream', body: Buffer.from(await res.arrayBuffer()) }
  }
  const server = createServer((req, res) => {
    const path = req.url ?? '/'
    if (path === BLANK) return void res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html>')
    const keep = /\.bundle\?|^\/assets\//.test(path)
    const answer = kept.get(path) ?? read(path)
    if (keep) kept.set(path, answer)
    answer.then(
      ({ status, type, body }) => {
        if (status !== 200) kept.delete(path)
        res.writeHead(status, { 'content-type': type, 'cache-control': keep && status === 200 ? 'max-age=86400' : 'no-store' }).end(body)
      },
      (e: unknown) => { kept.delete(path); res.writeHead(502).end(String(e)) },
    )
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  return { url: `http://localhost:${(server.address() as AddressInfo).port}`, close: () => { server.close(); server.closeAllConnections() } }
}

/* ---------- what runs in the page ---------- */

interface Found { x: number; y: number }
interface Look { errors: string[]; wide: string[]; clipped: string[]; shortened: string[]; small: string[]; texts: string[] }

/**
 * Put into every page as `window.__screens`. A string, because it is the browser's code: what a person sees and can
 * press, with React Native's `hitSlop`, which the web preview keeps in the component and does not draw.
 */
const IN_PAGE = String.raw`(() => {
  const W = ${WIDTH}, H = ${HEIGHT}
  const PRESSED = '[role=button],[role=combobox],[role=link],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=menuitem],a[href],button,input,textarea'
  const clean = s => (s || '').replace(/[\u200b\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim()
  const visible = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[inert]')
  // A sheet covers the page: only what lies in the last open dialog counts.
  const dialogs = () => [...document.querySelectorAll('[role=dialog],[aria-modal=true]')].filter(visible)
  const root = () => dialogs().at(-1) || document.body
  const nameOf = el => clean(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent)
  const cut = s => s.length > 90 ? s.slice(0, 89) + '…' : s
  const onScreen = r => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W
  function what(el) {
    const own = nameOf(el) || nameOf(el.parentElement || el)
    return (el.getAttribute('role') || el.tagName.toLowerCase()) + ' "' + cut(own) + '"'
  }
  function slop(el) {
    const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'))
    let f = key && el[key]
    // The host element's own component, not one that holds it.
    for (let i = 0; f && i < 6; i++, f = f.return) {
      const h = f.memoizedProps && f.memoizedProps.hitSlop
      if (h != null) return typeof h === 'number' ? { top: h, bottom: h, left: h, right: h } : { top: 0, bottom: 0, left: 0, right: 0, ...h }
      if (i && typeof f.type === 'string') break
    }
    return { top: 0, bottom: 0, left: 0, right: 0 }
  }
  /** Scrolls sideways: what sticks out of it is meant to. */
  function sideways(el) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true
    }
    return false
  }
  const holdsText = el => [...el.childNodes].some(n => n.nodeType === 3 && clean(n.textContent))
  const all = sel => [...root().querySelectorAll(sel)].filter(visible)

  function middle(el) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const r = el.getBoundingClientRect()
    return { x: Math.min(W - 2, Math.max(2, r.left + r.width / 2)), y: r.top + r.height / 2 }
  }
  function find(want, sel, nth) {
    const named = all(sel).filter(el => !(el.getAttribute('aria-disabled') === 'true')).map(el => ({ el, name: nameOf(el) }))
    const by = [n => n === want, n => n.startsWith(want), n => n.includes(want)]
    for (const test of by) {
      const hits = named.filter(x => test(x.name))
      if (!hits.length) continue
      const el = (hits[nth || 0] || hits[0]).el
      return middle(el)
    }
    return null
  }
  const words = () => {
    const out = new Set()
    const walk = document.createTreeWalker(root(), NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const p = walk.currentNode.parentElement
      const s = clean(walk.currentNode.textContent)
      if (s && p && !p.closest('script,style') && visible(p)) out.add(s)
    }
    for (const el of all('[aria-label],[placeholder]')) for (const a of ['aria-label', 'placeholder']) { const s = clean(el.getAttribute(a)); if (s) out.add(s) }
    return [...out]
  }
  window.__screens = {
    press: (want, nth, field) => find(want, field ? 'input,textarea' : PRESSED, nth),
    field: () => { const f = all('input,textarea').at(-1); return f ? middle(f) : null },
    sees: want => words().some(w => w.includes(want)),
    offers: () => [...new Set(all(PRESSED).map(nameOf).filter(Boolean).map(cut))].slice(0, 40),
    /** What has to stand still before a picture: the words, their places, and nothing that says it is loading. */
    rest: () => ({
      ready: document.fonts.status === 'loaded' && words().length > 0,
      busy: all('[role=progressbar][aria-busy=true],[role=progressbar]:not([aria-valuenow])').length > 0,
      mark: words().join('|') + root().querySelectorAll('*').length,
    }),
    scroll: (by) => {
      const boxes = all('*').filter(el => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 4).sort((a, b) => b.clientHeight - a.clientHeight)
      const box = boxes[0]
      if (!box) return false
      const was = box.scrollTop
      box.scrollTop = by === 'end' ? box.scrollHeight : was + box.clientHeight - 60
      return box.scrollTop > was + 1
    },
    look: () => {
      const wide = [], clipped = [], shortened = [], small = []
      for (const el of all('*')) {
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height || el.closest('svg') && el.tagName !== 'svg') continue
        const text = holdsText(el)
        if ((r.right > W + 1 || r.left < -1) && (text || el.matches(PRESSED)) && onScreen(r) && !sideways(el)) wide.push(what(el) + ' ' + Math.round(r.left) + '…' + Math.round(r.right))
        if (text) {
          const c = getComputedStyle(el)
          const hides = c.overflowX !== 'visible' || c.overflowY !== 'visible'
          const over = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 3
          if (hides && over && !/auto|scroll/.test(c.overflowX + c.overflowY)) {
            const dots = c.textOverflow === 'ellipsis' || (c.webkitLineClamp && c.webkitLineClamp !== 'none')
            ;(dots ? shortened : clipped).push(cut(clean(el.textContent)))
          } else if (!hides) {
            // A parent of a fixed size cuts it.
            for (let p = el.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
              const o = getComputedStyle(p)
              if (/auto|scroll/.test(o.overflowX + o.overflowY)) break
              if (o.overflowX === 'hidden' || o.overflowY === 'hidden') {
                const b = p.getBoundingClientRect()
                if (b.height && (r.right > b.right + 2 || r.bottom > b.bottom + 3)) clipped.push(cut(clean(el.textContent)))
                break
              }
            }
          }
        }
        // A link inside a sentence is as high as its line.
        if (el.matches(PRESSED) && !(el.matches('a,[role=link]') && getComputedStyle(el).display === 'inline')) {
          // The browser's own field inside a box of ours is pressed by the box.
          if (el.matches('input,textarea')) continue
          const h = slop(el)
          const w = r.width + h.left + h.right, t = r.height + h.top + h.bottom
          if (w < 43.5 || t < 43.5) small.push(what(el) + ' ' + Math.round(w) + 'x' + Math.round(t))
        }
      }
      const once = list => [...new Set(list)]
      return { wide: once(wide), clipped: once(clipped), shortened: once(shortened), small: once(small), texts: words() }
    },
  }
})()`

/* ---------- words ---------- */

type Say = (locale: Locale, name: Name) => string
interface Words {
  say: Say
  /** Whether a text that reads the same as in English is right to: sample data, a name, a message that is equal in both. */
  same: (locale: Locale, text: string) => boolean
}

/** Where the preview's made-up content is written: a text found there is no text of Mango's. */
const SAMPLES = [
  'src/remote', 'src/dev', 'src/agents/simulated.ts', 'src/ssh/mock.ts', '../app/utils/demoThreads.ts', '../app/composables/mockGithub.ts',
  '../app/composables/mockReleases.ts', 'src/theme/look.ts', '../app/types/chat.ts', '../app/utils/modelLists.ts',
]

async function readWords(): Promise<Words> {
  // The messages are the app's own modules: resolve its aliases and endings as Metro does.
  registerHooks({
    resolve(spec, context, next) {
      const path = spec.startsWith('~/') ? join(REPO, 'app', spec.slice(2))
        : spec.startsWith('@/') ? join(MOBILE, 'src', spec.slice(2))
          : /^\.\.?\//.test(spec) && context.parentURL?.startsWith('file:') ? resolve(dirname(fileURLToPath(context.parentURL)), spec) : null
      const file = path && [path, `${path}.ts`, join(path, 'index.ts')].find(p => existsSync(p) && statSync(p).isFile())
      return file ? next(pathToFileURL(file).href, context) : next(spec, context)
    },
  })
  const { messagesOf, translate } = await import('../src/i18n/translate.ts')
  const { formsOf } = await import('../src/i18n/format.ts')

  const source = SAMPLES.flatMap((at) => {
    const path = join(MOBILE, at)
    if (!existsSync(path)) return []
    const list = statSync(path).isDirectory()
      ? readdirSync(path, { recursive: true, encoding: 'utf8' }).filter(f => /(mock|preview|gallery|screenshot)[^/\\]*\.tsx?$/i.test(f) && !/\.test\./.test(f)).map(f => join(path, f))
      : [path]
    return list.map(f => readFileSync(f, 'utf8'))
  }).join('\n').replace(/\\(['"`])/g, '$1').replace(/\s+/g, ' ')

  /** Messages that are the same in English and `locale`, as patterns: `{name}` stands for anything. */
  const equal = (locale: Locale) => {
    const [en, own] = [messagesOf('en'), messagesOf(locale)]
    const patterns = [...own].filter(([key, value]) => en.get(key) === value).flatMap(([, value]) => formsOf(value))
      .filter(form => /\p{L}/u.test(form.replace(/\{[^}]*\}/g, '')))
      .map(form => form.trim().split(/\{[^}]*\}/).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*'))
    return new RegExp(`^(?:${[...new Set(patterns)].join('|')})$`, 'u')
  }
  const kept: Partial<Record<Locale, RegExp>> = {}
  return {
    say: (locale, name) => (typeof name === 'string' ? translate(locale, name) : 'text' in name ? name.text : translate(locale, name[0], name[1], name[2])),
    same(locale, text) {
      const word = text.replace(/…$/, '')
      if (!/\p{L}{2}/u.test(word) || source.includes(word)) return true
      // An address, a path, a branch, a file or a hash is nobody's word.
      if (!/\s/.test(word) && /[\d/@._\\-]/.test(word)) return true
      kept[locale] ??= equal(locale)
      // A line put together from parts ("Codex · main") is as good as its parts.
      return word.split(/ · |, |: /).every(part => !/\p{L}{2}/u.test(part) || source.includes(part) || kept[locale]!.test(part))
    },
  }
}

/* ---------- a picture ---------- */

interface Options { url: string; only: string[]; schemes: Scheme[]; locales: Locale[]; large: boolean; out: string; jobs: number }
interface Picture {
  file: string; screen: string; state: string; scheme: Scheme; locale: Locale; address: string
  /** The step that failed, and what the screen offers instead. */
  failed?: string
  errors: string[]; wide: string[]; clipped: string[]; shortened: string[]; small: string[]; untranslated?: string[]
}
/** One visit of a page: both schemes are taken from it. */
interface Visit { screen: Screen; shot: Shot; locale: Locale; pictures: boolean }

const REGION: Record<Locale, string> = { en: 'en-US', de: 'de-DE', ru: 'ru-RU' }
const addressOf = ({ screen, shot }: Pick<Visit, 'screen' | 'shot'>) => {
  const path = shot.at ?? `/${screen.route.replace(/\.tsx$/, '').replace(/(^|\/)index$/, '')}`
  const query = new URLSearchParams(shot.params).toString()
  return query ? `${path}?${query}` : path
}

/** Waits until the page has something to show and has stopped changing. */
async function settle(page: Page, most = 7000) {
  let last = ''
  let still = 0
  for (const start = Date.now(); Date.now() - start < most;) {
    const now = await page.evaluate<{ ready: boolean; busy: boolean; mark: string }>('window.__screens.rest()')
    still = now.ready && !now.busy && now.mark === last ? still + 1 : 0
    // The preview answers within 900 ms, and says it is reading for most of what takes that long.
    if (still >= 5) return
    last = now.mark
    await page.waitForTimeout(110)
  }
}

async function until<T>(page: Page, look: () => Promise<T | null | false>, most: number): Promise<T | null> {
  for (const start = Date.now(); ;) {
    const found = await look()
    if (found) return found
    if (Date.now() - start > most) return null
    await page.waitForTimeout(100)
  }
}

async function take(page: Page, step: Step, say: (name: Name) => string) {
  if ('wait' in step) return page.waitForTimeout(step.wait)
  if ('scroll' in step) {
    await page.evaluate("window.__screens.scroll('end')")
    return page.waitForTimeout(200)
  }
  const name = 'see' in step ? step.see : 'tap' in step ? step.tap : 'hold' in step ? step.hold : step.into
  const want = name ? say(name) : ''
  if ('see' in step) {
    if (!await until(page, () => page.evaluate<boolean>(`window.__screens.sees(${JSON.stringify(want)})`), 30_000)) throw new Error(`never saw "${want}"`)
    return
  }
  const nth = 'tap' in step ? step.nth ?? 0 : 0
  const look = () => page.evaluate<Found | null>(name ? `window.__screens.press(${JSON.stringify(want)}, ${nth}, ${'type' in step})` : 'window.__screens.field()')
  if (!await until(page, look, 6000)) throw new Error(name ? `nothing to press is named "${want}"` : 'there is no field to type in')
  // Once more where it stands: a sheet slides in.
  await page.waitForTimeout(120)
  const at = await look()
  if (!at) throw new Error(`"${want}" went away`)
  if ('hold' in step) {
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.waitForTimeout(650)
    await page.mouse.up()
  } else await page.touchscreen.tap(at.x, at.y)
  if ('type' in step) await page.keyboard.insertText(step.type)
  await settle(page, 2500)
}

async function visit({ page, heard }: Tab, v: Visit, o: Options, words: Words, texts: Map<string, Set<string>>): Promise<Picture[]> {
  const { screen, shot, locale } = v
  const address = addressOf(v)
  const name = `${screen.screen}-${shot.state}`
  const say = (n: Name) => words.say(locale, n)
  const out: Picture[] = []
  try {
    // Nothing saved from the last picture, only what this one starts with.
    await page.goto(o.url + BLANK, { waitUntil: 'load' })
    heard.length = 0
    const { 'mango.prefs': prefs, ...saved } = { ...(o.large ? { 'mango.look': { look: 2, textSize: 'xlarge' } } : {}), ...shot.saved } as Record<string, unknown>
    await page.evaluate(`localStorage.clear(); for (const [key, value] of Object.entries(${JSON.stringify({ ...saved, 'mango.prefs': { seenVersion: VERSION, ...prefs as object } })})) localStorage.setItem(key, JSON.stringify(value))`)
    await page.emulateMedia({ colorScheme: o.schemes[0]! })
    let failed: string | undefined
    try {
      await page.goto(o.url + address, { waitUntil: 'load', timeout: 60_000 })
      await page.evaluate(IN_PAGE)
      await until(page, () => page.evaluate<boolean>('window.__screens.rest().ready'), 20_000)
      if (shot.after !== undefined) await page.waitForTimeout(shot.after)
      else await settle(page)
      if (shot.full) await page.evaluate("Storage.prototype.setItem = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') }")
      for (const step of shot.steps ?? []) await take(page, step, say)
    } catch (e) {
      const offers = await page.evaluate<string[]>('window.__screens?.offers() ?? []').catch(() => [])
      failed = `${e instanceof Error ? e.message.split('\n')[0] : String(e)}. On the screen: ${offers.join(' | ') || 'nothing'}`
    }
    for (let part = 1; part <= 1 + (shot.more ?? 0); part++) {
      if (part > 1) {
        if (!await page.evaluate<boolean>('window.__screens.scroll()')) break
        await page.waitForTimeout(150)
      }
      const look = await page.evaluate<Look>('window.__screens.look()')
      const state = part > 1 ? `${shot.state}-${part}` : shot.state
      const id = `${screen.screen}-${state}`
      if (locale === 'en') texts.set(id, new Set(look.texts))
      if (!v.pictures) continue
      const { texts: said, ...marks } = look
      for (const scheme of o.schemes) {
        await page.emulateMedia({ colorScheme: scheme })
        await page.waitForTimeout(120)
        const file = `${id}-${scheme}${locale === 'en' ? '' : `-${locale}`}${o.large ? '-large' : ''}.png`
        await page.screenshot({ path: join(o.out, file) })
        out.push({ file, screen: screen.screen, state, scheme, locale, address, ...(failed ? { failed } : {}), ...marks, errors: [...new Set(heard)] })
      }
      if (locale !== 'en') for (const p of out.filter(x => x.state === state)) p.untranslated = said
    }
  } catch (e) {
    // The page itself is gone or never came: said, and the next one goes on.
    out.push({ file: '', screen: screen.screen, state: shot.state, scheme: o.schemes[0]!, locale, address, failed: `${name}: ${e instanceof Error ? e.message.split('\n')[0] : e}`, errors: heard, wide: [], clipped: [], shortened: [], small: [] })
  }
  return out
}

/* ---------- the command ---------- */

function options(args: string[]): Options & { check: boolean; list: boolean } {
  const known = ['--url', '--only', '--scheme', '--locale', '--text', '--size', '--out', '--jobs']
  const given = new Map<string, string>()
  let check = false
  let list = false
  for (let i = 0; i < args.length; i++) {
    const [flag, joined] = args[i]!.split(/=(.*)/s) as [string, string | undefined]
    if (flag === '--check') check = true
    else if (flag === '--list') list = true
    else if (known.includes(flag)) {
      const value = joined ?? args[++i]
      if (!value) throw new Error(`${flag} needs a value.`)
      given.set(flag, value)
    } else if (flag !== '--') throw new Error(`${flag} is not an option. There are ${[...known, '--check', '--list'].join(', ')}.`)
  }
  const some = <T extends string>(flag: string, all: readonly T[], usual: T[]): T[] => {
    const picked = given.get(flag)?.split(',').filter(Boolean)
    const wrong = picked?.find(p => !(all as readonly string[]).includes(p))
    if (wrong) throw new Error(`${flag} takes ${all.join(', ')}, not ${wrong}.`)
    return picked?.length ? all.filter(a => picked.includes(a)) : usual
  }
  const out = given.has('--out') ? resolve(given.get('--out')!) : ''
  if (out && !relative(realpathSync(REPO), out).startsWith('..')) throw new Error('--out must be a folder outside the repository.')
  const size = given.get('--size')
  if (size !== undefined) {
    const at = /^(\d{3,4})x(\d{3,4})$/.exec(size)
    if (!at) throw new Error('--size takes a width and a height, like 320x568.')
    WIDTH = Number(at[1])
    HEIGHT = Number(at[2])
  }
  const jobs = Number(given.get('--jobs') ?? 6)
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 16) throw new Error('--jobs takes a number from 1 to 16.')
  return {
    check, list, out, jobs,
    url: (given.get('--url') ?? 'http://localhost:8081').replace(/\/+$/, ''),
    only: given.get('--only')?.split(',').filter(Boolean) ?? [],
    schemes: some<Scheme>('--scheme', ['dark', 'light'], ['dark', 'light']),
    locales: some<Locale>('--locale', ['en', 'de', 'ru'], ['en']),
    large: some('--text', ['default', 'large'], ['default'])[0] === 'large',
  }
}

async function main() {
  const o = options(process.argv.slice(2))
  const gaps = routeGaps()
  if (gaps.length) {
    console.error(gaps.join('\n'))
    process.exitCode = 1
  }
  if (o.check) return gaps.length ? undefined : console.log(`Every route of src/app has an entry: ${SCREENS.reduce((n, s) => n + s.shots.length, 0)} states of ${SCREENS.length} screens.`)
  const wanted = SCREENS.flatMap(screen => screen.shots.map(shot => ({ screen, shot })))
    .filter(({ screen, shot }) => !o.only.length || o.only.some(p => `${screen.screen}-${shot.state}`.includes(p)))
  if (!wanted.length) throw new Error(`No screen has ${o.only.join(' or ')} in its name. See --list.`)
  if (o.list) return console.log(wanted.map(({ screen, shot }) => `${screen.screen}-${shot.state}  ${addressOf({ screen, shot })}`).join('\n'))

  await fetch(o.url).catch(() => { throw new Error(`No preview answers at ${o.url}. Start one: CI=1 npx expo start --web --port 8099`) })
  if (o.out) mkdirSync(o.out, { recursive: true })
  else o.out = mkdtempSync(join(tmpdir(), 'mango-screens-'))
  const open = browser()
  const words = await readWords()
  // Other languages are compared with English, so that is looked at too, first and without pictures.
  const visits = (locales: Locale[], pictures: boolean): Visit[] => locales.flatMap(locale => wanted.map(w => ({ ...w, locale, pictures })))
  const queue = [...visits(['en'], o.locales.includes('en')), ...visits(o.locales.filter(l => l !== 'en'), true)]
    .filter(v => v.pictures || o.locales.some(l => l !== 'en'))

  const started = Date.now()
  const served = await serve(o.url)
  const tabs = new Set<Tab>()
  const pictures: Picture[] = []
  const texts = new Map<string, Set<string>>()
  try {
    let next = 0
    await Promise.all(Array.from({ length: Math.min(o.jobs, queue.length) }, async () => {
      // A tab has its own storage, so pages side by side do not write into each other's.
      let tab: Tab | undefined
      for (let v = queue[next++]; v; v = queue[next++]) {
        if (tab?.locale !== v.locale) {
          await tab?.close()
          tab = await open(v.locale)
          tabs.add(tab)
        }
        const made = await visit(tab, v, { ...o, url: served.url }, words, texts)
        pictures.push(...made)
        const failed = made.find(p => p.failed)?.failed
        if (failed) console.error(`✗ ${v.screen.screen}-${v.shot.state} (${v.locale}): ${failed}`)
      }
    }))
  } finally {
    await Promise.all([...tabs].map(tab => tab.close()))
    served.close()
  }
  for (const p of pictures) {
    if (!p.untranslated) continue
    const english = texts.get(`${p.screen}-${p.state}`) ?? new Set()
    p.untranslated = p.untranslated.filter(text => english.has(text) && !words.same(p.locale, text))
  }
  pictures.sort((a, b) => a.file.localeCompare(b.file))
  writeFileSync(join(o.out, 'report.json'), `${JSON.stringify({ taken: new Date().toISOString(), url: o.url, gaps, pictures }, null, 2)}\n`)

  const count = (key: 'errors' | 'wide' | 'clipped' | 'small' | 'untranslated') => pictures.filter(p => p[key]?.length).length
  const failed = pictures.filter(p => p.failed).length
  console.log(`${pictures.filter(p => p.file).length} pictures in ${Math.round((Date.now() - started) / 1000)} s: ${o.out}`)
  console.log(`report.json: ${failed} with a failed step, ${count('errors')} with errors, ${count('wide')} too wide, ${count('clipped')} with clipped text, ${count('small')} with small targets, ${count('untranslated')} with untranslated text`)
  if (failed) process.exitCode = 1
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exitCode = 1
  })
}
