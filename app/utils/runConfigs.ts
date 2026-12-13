/**
 * Run configurations found in a project's files (`run_manifests`): npm-style scripts, deno tasks, cargo,
 * go, Python, Make and just targets, Procfile entries, compose, Gradle, Maven, dotnet, Ruby and composer
 * scripts, in the project folder and its sub-projects (`frontend/`, `backend/`). Plus the small helpers the
 * picker and its dialog use: ports in a command line or in a process's output, the ports field, ids,
 * configurations with several commands, what the picker shows first and how the dialog groups them.
 *
 * Plain functions with type-only imports, so `tests/` can run them in Node. Manifests are untrusted text
 * that may be missing (null) or malformed: nothing here throws on them.
 */
import type { RunEnvVar, RunManifest } from '~/types/ipc'
import type { RunCommand, RunConfig, RunKind } from '~/types/run'

/* ---------- small helpers ---------- */

const dirOf = (path: string) => {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i)
}
const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const at = (dir: string, name: string) => (dir ? `${dir}/${name}` : name)

/** The folder and every folder above it, up to the project folder (''). */
function ancestors(dir: string): string[] {
  const out = [dir]
  let d = dir
  while (d) {
    d = dirOf(d)
    out.push(d)
  }
  return out
}

const validPort = (n: number) => Number.isInteger(n) && n >= 1 && n <= 65535

function uniq<T>(items: T[]): T[] {
  return [...new Set(items)]
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** JSON.parse that answers null instead of throwing. */
function parseJson(text: string | null | undefined): Record<string, unknown> | null {
  if (!text) return null
  try {
    const v: unknown = JSON.parse(text)
    return isRecord(v) ? v : null
  } catch {
    return null
  }
}

/** JSONC to JSON: drops comments and trailing commas outside strings. */
function stripJsonc(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]!
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end < 0 ? text.length : end + 2
    } else if (c === '}' || c === ']') {
      out = out.replace(/,\s*$/, '')
      out += c
      i++
    } else {
      out += c
      i++
    }
  }
  return out
}

/** Quotes a word for the shell when it holds anything but `[\w:.@/-]`. */
function shellWord(word: string): string {
  return /^[\w:.@/-]+$/.test(word) ? word : `"${word.replace(/(["\\$`])/g, '\\$1')}"`
}

interface TomlTable {
  /** `package`, `project.scripts`; `bin` for `[[bin]]`. */
  name: string
  /** `[[…]]`, an array of tables. */
  array: boolean
  entries: [string, string][]
}

/** TOML, just enough of it: tables and their one-line `key = value` entries (values raw). */
function tomlTables(text: string): TomlTable[] {
  const tables: TomlTable[] = [{ name: '', array: false, entries: [] }]
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const head = /^(\[\[?)\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(line)
    if (head) {
      tables.push({ name: head[2]!.replace(/["']/g, ''), array: head[1] === '[[', entries: [] })
      continue
    }
    const kv = /^("[^"]*"|'[^']*'|[\w.-]+)\s*=\s*(.*)$/.exec(line)
    if (kv) tables[tables.length - 1]!.entries.push([kv[1]!.replace(/^["']|["']$/g, ''), kv[2]!])
  }
  return tables
}

/** A TOML value's string, or null when it is not a one-line string. */
function tomlString(raw: string): string | null {
  const m = /^"((?:[^"\\]|\\.)*)"|^'([^']*)'/.exec(raw.trim())
  return m ? (m[1] ?? m[2] ?? null) : null
}

/* ---------- ports in a command line ---------- */

interface ToolRule {
  /** The program, as a regex source. */
  tool: string
  /** Its port when no sub-command says otherwise; leave out to need a known sub-command. */
  port?: number
  /** Sub-commands ('' for none, two words like `pages dev` allowed): their port, or null for none. */
  sub?: Record<string, number | null>
}

/** Development servers and their default ports. `tauri dev` is left out: its frontend decides. */
const TOOLS: ToolRule[] = [
  { tool: 'next', port: 3000, sub: { build: null, lint: null, export: null, telemetry: null, info: null } },
  { tool: 'nuxi|nuxt', port: 3000, sub: { build: null, generate: null, prepare: null, typecheck: null, analyze: null, cleanup: null, module: null, init: null, add: null, upgrade: null, info: null, test: null } },
  { tool: 'remix', sub: { dev: 3000, 'vite:dev': 5173 } },
  { tool: 'remix-serve', port: 3000 },
  { tool: 'react-scripts', sub: { start: 3000 } },
  { tool: 'rails', sub: { server: 3000, s: 3000 } },
  { tool: 'vite', port: 5173, sub: { build: null, optimize: null, preview: 4173 } },
  { tool: 'vitepress', sub: { '': 5173, dev: 5173, preview: 4173 } },
  { tool: 'astro', port: 4321, sub: { build: null, check: null, sync: null, add: null, telemetry: null, info: null, preferences: null, db: null } },
  { tool: 'ng', sub: { serve: 4200, s: 4200, dev: 4200 } },
  { tool: 'ember', sub: { serve: 4200, server: 4200, s: 4200 } },
  { tool: 'gatsby', sub: { develop: 8000, serve: 9000 } },
  { tool: 'storybook', sub: { dev: 6006, start: 6006 } },
  { tool: 'start-storybook', port: 6006 },
  { tool: 'expo', sub: { '': 8081, start: 8081, 'run:ios': 8081, 'run:android': 8081 } },
  { tool: 'react-native', sub: { start: 8081, 'run-ios': 8081, 'run-android': 8081 } },
  { tool: 'webpack-dev-server', port: 8080 },
  { tool: 'webpack|webpack-cli', sub: { serve: 8080 } },
  { tool: 'vue-cli-service', sub: { serve: 8080 } },
  { tool: 'wrangler', sub: { dev: 8787, 'pages dev': 8788 } },
  { tool: 'docusaurus', sub: { start: 3000, serve: 3000 } },
  { tool: 'vercel', sub: { dev: 3000 } },
  { tool: 'netlify', sub: { dev: 8888 } },
  { tool: 'parcel', port: 1234, sub: { build: null, watch: null } },
  { tool: 'http-server|live-server', port: 8080 },
  { tool: 'hugo', sub: { server: 1313, serve: 1313 } },
  { tool: 'jekyll', sub: { serve: 4000, server: 4000, s: 4000 } },
  { tool: 'deno', sub: { serve: 8000 } },
  { tool: 'flask', sub: { run: 5000 } },
  { tool: 'fastapi', sub: { dev: 8000, run: 8000 } },
  { tool: 'uvicorn|gunicorn|hypercorn', port: 8000 },
  { tool: 'manage\\.py', sub: { runserver: 8000 } },
  { tool: 'streamlit', sub: { run: 8501 } },
  { tool: 'jupyter', sub: { notebook: 8888, lab: 8888 } },
  { tool: 'mkdocs', sub: { serve: 8000 } },
  { tool: 'rackup', port: 9292 },
  { tool: 'artisan', sub: { serve: 8000 } },
  { tool: 'bootRun|spring-boot:run', port: 8080 },
]

const TOOL_RES = TOOLS.map(rule => ({
  rule,
  re: new RegExp(`(?<![\\w.@-])(?:${rule.tool})(?![\\w.@/-])(?:[ \\t]+([A-Za-z][\\w:-]*)(?:[ \\t]+([A-Za-z][\\w:-]*))?)?`, 'g'),
}))

/** `--port 4000`, `--port=4000`, `-p 4000`, `PORT=4000`, `php -S host:8000`, `--bind 0.0.0.0:9000`. */
const EXPLICIT = [
  /(?<![\w-])--port(?:\s+|=)["']?(\d{1,5})(?![\w.])/g,
  /(?<![\w-])-p(?:\s+|=)?["']?(\d{1,5})(?![\w.])/g,
  /(?<![\w$])PORT\s*=\s*["']?(\d{1,5})(?![\w.])/g,
  /(?<![\w-])-S\s+[^\s:]*:(\d{1,5})(?![\w.])/g,
  /(?<![\w-])(?:--bind|-b)(?:\s+|=)["']?[^\s:"']*:(\d{1,5})(?![\w.])/g,
]

/** Positions and numbers of every match, sorted by where they are. */
function matchesInOrder(text: string, res: RegExp[]): number[] {
  const found: [number, number][] = []
  for (const re of res) {
    re.lastIndex = 0
    for (const m of text.matchAll(re)) {
      const n = Number(m[1])
      if (validPort(n)) found.push([m.index, n])
    }
  }
  return uniq(found.sort((a, b) => a[0] - b[0]).map(f => f[1]))
}

/**
 * The ports a command line (a script's body or the user's own) will likely serve on: the ones it names
 * (`--port 4000`, `-p 4000`, `PORT=4000`), else the defaults of the dev servers it starts (`next dev` 3000,
 * `vite` 5173, `vite preview` 4173, …). Building, testing and the like give none.
 */
export function guessPorts(text: string): number[] {
  if (!text) return []
  const explicit = matchesInOrder(text, EXPLICIT)
  if (explicit.length) return explicit
  const found: [number, number][] = []
  for (const { rule, re } of TOOL_RES) {
    re.lastIndex = 0
    for (const m of text.matchAll(re)) {
      const one = m[1] ?? ''
      const two = m[2] ? `${one} ${m[2]}` : null
      let port: number | null | undefined
      if (two && rule.sub && Object.hasOwn(rule.sub, two)) port = rule.sub[two]
      else if (rule.sub && Object.hasOwn(rule.sub, one)) port = rule.sub[one]
      else port = rule.port
      if (port) found.push([m.index, port])
    }
  }
  return uniq(found.sort((a, b) => a[0] - b[0]).map(f => f[1]))
}

/* ---------- ports in a process's output ---------- */

// OSC (OSC 8 links included) up to BEL or ST, then CSI, then the other two-byte escapes.
const ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[@-Z\\-_]/g

const OUTPUT = [
  // http://localhost:5173/, https://my-box.local:8443, http://[::1]:3000
  /\bhttps?:\/\/(?:\[[0-9A-Fa-f:.]*\]|[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?):(\d{1,5})(?!\d)/g,
  // localhost:3000, 0.0.0.0:8080, [::]:8080, *:8080
  /(?<![\w.:-])(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|\*):(\d{1,5})(?!\d)/g,
  // listening on port 8080, Listening on :8080, running on port 3000, started at port 4000
  /\b(?:listen(?:ing)?|running|serving|started|bound|available|ready|live)\b[^\r\n]{0,30}?\b(?:on|at)\s+(?:port\s*:?\s*)?:?(\d{2,5})(?![\w]|[.:]\d)/gi,
]

/**
 * The ports a process announces in its output (`➜ Local: http://localhost:5173/`, `Listening on :8080`),
 * terminal colours and links stripped, in order and once each. Ports below 1024 are left out.
 */
export function portsInOutput(text: string): number[] {
  if (!text) return []
  const plain = text.replace(ANSI, '')
  return matchesInOrder(plain, OUTPUT).filter(p => p >= 1024)
}

/* ---------- the dialog's fields ---------- */

/** The ports field: numbers 1–65535 split by commas or spaces, once each. '' is none; anything else wrong is null. */
export function parsePorts(input: string): number[] | null {
  const text = input.trim()
  if (!text) return []
  const out: number[] = []
  for (const part of text.split(/[\s,]+/)) {
    if (!part) continue
    if (!/^\d{1,5}$/.test(part)) return null
    const n = Number(part)
    if (!validPort(n)) return null
    if (!out.includes(n)) out.push(n)
  }
  return out
}

/**
 * The ports a command's fields name: each field a port, or several typed at once (commas or spaces),
 * once each. Empty fields are none; `null` when one says something else.
 */
export function portsFromFields(fields: string[]): number[] | null {
  const out: number[] = []
  for (const field of fields) {
    const parsed = parsePorts(field)
    if (parsed === null) return null
    for (const p of parsed) if (!out.includes(p)) out.push(p)
  }
  return out
}

/** An environment variable's name as shells take it. */
export const validEnvName = (name: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)

/** A new id for the user's own configuration. */
export const newConfigId = () => `cfg-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** The user's own copy of a configuration (a detected one, usually): a new id and name, nothing shared. */
export function copyOf(config: RunConfig, name: string): RunConfig {
  const copy: RunConfig = withCommands({ ...config, id: newConfigId(), name, env: config.env.map(v => ({ ...v })) }, commandsOf(config))
  delete copy.detected
  return copy
}

/* ---------- several commands ---------- */

/** A configuration's commands, its first one first. */
export function commandsOf(c: RunConfig): RunCommand[] {
  return [{ command: c.command, dir: c.dir, ports: c.ports }, ...(Array.isArray(c.also) ? c.also : [])]
}

/** Does it start more than one command? */
export const isCompound = (c: RunConfig) => (c.also?.length ?? 0) > 0

/** The configuration with these commands (at least one): the first becomes its own, the rest `also`. Copies them. */
export function withCommands(c: RunConfig, list: RunCommand[]): RunConfig {
  const [first, ...rest] = list
  const out: RunConfig = { ...c, command: first?.command ?? '', dir: first?.dir ?? '', ports: [...(first?.ports ?? [])] }
  if (rest.length) out.also = rest.map(x => ({ command: x.command, dir: x.dir, ports: [...x.ports] }))
  else delete out.also
  return out
}

/** Do two configurations say the same (whatever their fields' order, and whether found or the user's)? */
export function sameConfig(a: RunConfig, b: RunConfig): boolean {
  const view = (c: RunConfig) => JSON.stringify([
    c.id, c.name, c.kind, c.autoPorts !== false,
    c.env.map(e => [e.name, e.value]),
    commandsOf(c).map(x => [x.command, x.dir, x.ports]),
  ])
  return view(a) === view(b)
}

/**
 * The configurations a working copy offers: the project's saved ones first (in their order), then the ones
 * detected in that folder, leaving out those a saved one shadows and those hidden.
 */
export function visibleConfigs(saved: RunConfig[], detected: RunConfig[], hidden: Iterable<string> = []): RunConfig[] {
  const savedIds = new Set(saved.map(c => c.id))
  const hiddenIds = new Set(hidden)
  return [...saved, ...detected.filter(c => !savedIds.has(c.id) && !hiddenIds.has(c.id))]
}

/** The folder a configuration is listed under: its command's, or the project's for one with several. */
export const groupDir = (c: RunConfig) => (isCompound(c) ? '' : c.dir)

/** The first words of a command line, to tell it apart: `pnpm run dev`, `./gradlew bootRun`. */
const headOf = (command: string) => command.trim().split(/\s+/).slice(0, 3).join(' ')

/**
 * The title of the tab one command of a configuration runs in: the configuration's name, and for one with
 * several commands, which one (its folder, or its first words where two share a folder).
 */
export function partTitle(c: RunConfig, part: number): string {
  if (!isCompound(c)) return c.name
  const all = commandsOf(c)
  const cmd = all[part]
  if (!cmd) return c.name
  const shared = all.some((x, i) => i !== part && x.dir === cmd.dir)
  const what = (!shared && cmd.dir) || headOf(cmd.command) || String(part + 1)
  return `${c.name} · ${what}`
}

/* ---------- a port that is taken ---------- */

/** Variables a process reads its port from. One of them set by the user: their choice stands. */
const PORT_VARS = new Set(['PORT', 'NUXT_PORT', 'NITRO_PORT', 'SERVER_PORT', 'QUARKUS_HTTP_PORT', 'FLASK_RUN_PORT', 'HTTP_PORT'])

/**
 * The variables that give a command another port when its own is taken: `PORT` (Nuxt, Next, Remix,
 * Express, Rails and most others read it), and `SERVER_PORT` too for Spring Boot. None when the command line
 * names its port itself (`--port 3000`) or the configuration's variables set one: a variable cannot move it then.
 */
export function portVars(command: string, env: RunEnvVar[]): string[] {
  if (env.some(e => PORT_VARS.has(e.name.trim()))) return []
  if (matchesInOrder(command, EXPLICIT).length) return []
  const vars = ['PORT']
  if (/(?<![\w-])(?:bootRun|spring-boot:run)(?![\w-])/.test(command)) vars.push('SERVER_PORT')
  return vars
}

/* ---------- the picker ---------- */

/** How many configurations the picker shows before its "more" row, without recent ones to show. */
export const PICKER_SUGGESTED = 4
/** How many recently run configurations it shows at most. */
export const PICKER_RECENT = 5
/** How many recently run configurations are remembered per project. */
const RECENT_KEPT = 10

/** A project's recent list after running `id`: it comes first, once. */
export const remember = (recent: string[], id: string): string[] => [id, ...recent.filter(x => x !== id)].slice(0, RECENT_KEPT)

/** Names of configurations that start something that keeps running (a server, a watcher). */
const SERVING = /^(?:dev|start|serve|watch|preview|run|bootRun|runserver|rackup|compose up)(?![\w-])/

/**
 * What the picker shows first, and what it folds under "more": the configurations run last (newest first),
 * else a few to start with (the user's own, then ones that serve something, in the list's order). The
 * chosen one is always among the first. `recent` says which of the two the first ones are.
 */
export function pickerSections<T extends RunConfig>(configs: T[], recent: string[], selected: string | null): { top: T[]; rest: T[]; recent: boolean } {
  const byId = new Map(configs.map(c => [c.id, c]))
  let top = recent.map(id => byId.get(id)).filter((c): c is T => !!c).slice(0, PICKER_RECENT)
  const isRecent = top.length > 0
  if (!isRecent) {
    const rank = (c: T) => (!c.detected ? 0 : isCompound(c) || c.ports.length > 0 || SERVING.test(c.name) ? 1 : 2)
    top = configs.map((c, i) => [c, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).slice(0, PICKER_SUGGESTED).map(x => x[0])
  }
  const chosen = selected ? byId.get(selected) : undefined
  if (chosen && !top.includes(chosen)) top.push(chosen)
  const shown = new Set<T>(top)
  return { top, rest: configs.filter(c => !shown.has(c)), recent: isRecent }
}

/* ---------- the dialog's tree ---------- */

/** What the dialog groups configurations by: their kind, and one group for those with several commands. */
export type RunGroupKind = RunKind | 'compound'

export interface RunTreeGroup<T> {
  kind: RunGroupKind
  /** Its configurations by folder ('' the project's own first, then by path), in the list's order within one. */
  folders: { dir: string; items: T[] }[]
  count: number
}

/**
 * The dialog's list as a tree, the way an IDE lists run configurations: a group per kind (the ones with
 * several commands first, then the kinds by `label`), the folders in it, the configurations in those.
 */
export function configTree<T extends RunConfig>(configs: T[], label: (kind: RunGroupKind) => string): RunTreeGroup<T>[] {
  const groups = new Map<RunGroupKind, RunTreeGroup<T>>()
  for (const c of configs) {
    const kind: RunGroupKind = isCompound(c) ? 'compound' : c.kind
    let g = groups.get(kind)
    if (!g) groups.set(kind, g = { kind, folders: [], count: 0 })
    const dir = groupDir(c)
    let f = g.folders.find(x => x.dir === dir)
    if (!f) g.folders.push(f = { dir, items: [] })
    f.items.push(c)
    g.count++
  }
  const out = [...groups.values()]
  for (const g of out) g.folders.sort((a, b) => (a.dir === b.dir ? 0 : a.dir === '' ? -1 : b.dir === '' ? 1 : a.dir < b.dir ? -1 : 1))
  return out.sort((a, b) => (a.kind === 'compound' ? -1 : b.kind === 'compound' ? 1 : label(a.kind).localeCompare(label(b.kind))))
}

/** What the picker shows for a sub-project: its folder ('' is the project's own, shown by its name). */
export const subprojectLabel = (dir: string) => dir

/* ---------- detection ---------- */

/** One configuration found in a folder, before ids and name clashes are settled. */
interface Found {
  kind: RunKind
  /** The script or target. */
  name: string
  command: string
  ports: number[]
  /** Put in front of the name when another kind in the folder has the same one (`cargo` → `cargo run`). */
  tool: string
}

interface Ctx {
  has: (path: string) => boolean
  get: (path: string) => string | null
  /** The file names in a folder. */
  names: (dir: string) => string[]
  wrapper: (name: string) => string
}

/**
 * Script order: dev, start, serve, watch, preview first; then the rest as the file has them; then build,
 * test, lint, typecheck/check, format last. A script counts by its first part (`build:web` is a build).
 */
const FIRST = ['dev', 'start', 'serve', 'watch', 'preview']
const LAST = [['build'], ['test', 'e2e'], ['lint'], ['typecheck', 'type-check', 'check', 'tsc'], ['format', 'fmt']]

function scriptRank(name: string): number {
  const head = name.split(':')[0]!.toLowerCase()
  const first = FIRST.indexOf(head)
  if (first >= 0) return first
  const last = LAST.findIndex(group => group.includes(head))
  return last >= 0 ? FIRST.length + 1 + last : FIRST.length
}

/** Scripts that build, test, lint or format: they serve nothing, so no ports. */
const serves = (name: string) => scriptRank(name) <= FIRST.length

/** Sorts script names by `scriptRank`, keeping the file's order within a rank. */
function ordered(names: string[]): string[] {
  return names.map((n, i) => [n, i] as const).sort((a, b) => scriptRank(a[0]) - scriptRank(b[0]) || a[1] - b[1]).map(x => x[0])
}

/** npm's lifecycle scripts: run by the package manager itself, not by hand. */
const LIFECYCLE = new Set([
  'install', 'preinstall', 'postinstall', 'prepare', 'prepublish', 'prepublishOnly', 'publish', 'postpublish',
  'prepack', 'postpack', 'preversion', 'version', 'postversion', 'preuninstall', 'uninstall', 'postuninstall', 'dependencies',
])

/** The package manager a folder's package uses. */
function packageManager(ctx: Ctx, dir: string, pkg: Record<string, unknown> | null): string {
  for (const d of ancestors(dir)) {
    if (ctx.has(at(d, 'pnpm-lock.yaml'))) return 'pnpm'
    if (ctx.has(at(d, 'yarn.lock'))) return 'yarn'
    if (ctx.has(at(d, 'bun.lockb')) || ctx.has(at(d, 'bun.lock'))) return 'bun'
    if (ctx.has(at(d, 'package-lock.json'))) return 'npm'
  }
  if (ctx.has('pnpm-workspace.yaml')) return 'pnpm'
  for (const p of [pkg, dir ? parseJson(ctx.get('package.json')) : null]) {
    const field = p?.packageManager
    const m = typeof field === 'string' ? /^(pnpm|yarn|bun|npm)@/.exec(field) : null
    if (m) return m[1]!
  }
  return 'npm'
}

function npmScripts(ctx: Ctx, dir: string): Found[] {
  const pkg = parseJson(ctx.get(at(dir, 'package.json')))
  const scripts = pkg && isRecord(pkg.scripts) ? pkg.scripts : null
  if (!scripts) return []
  const pm = packageManager(ctx, dir, pkg)
  const names = Object.keys(scripts).filter(name => {
    if (typeof scripts[name] !== 'string' || LIFECYCLE.has(name)) return false
    const hook = /^(?:pre|post)(.+)$/.exec(name)
    return !(hook && Object.hasOwn(scripts, hook[1]!))
  })
  return ordered(names).map(name => ({
    kind: 'npm',
    name,
    command: `${pm} run ${shellWord(name)}`,
    ports: serves(name) ? guessPorts(scripts[name] as string) : [],
    tool: pm,
  }))
}

function denoTasks(ctx: Ctx, dir: string): Found[] {
  const text = ctx.get(at(dir, 'deno.json')) ?? ctx.get(at(dir, 'deno.jsonc'))
  const json = text == null ? null : parseJson(stripJsonc(text))
  const tasks = json && isRecord(json.tasks) ? json.tasks : null
  if (!tasks) return []
  const body = (v: unknown) => (typeof v === 'string' ? v : isRecord(v) && typeof v.command === 'string' ? v.command : null)
  return ordered(Object.keys(tasks).filter(t => body(tasks[t]) != null)).map(name => ({
    kind: 'deno',
    name,
    command: `deno task ${shellWord(name)}`,
    ports: serves(name) ? guessPorts(body(tasks[name])!) : [],
    tool: 'deno',
  }))
}

function cargo(ctx: Ctx, dir: string): Found[] {
  const path = at(dir, 'Cargo.toml')
  if (!ctx.has(path)) return []
  const text = ctx.get(path)
  const tables = text == null ? [] : tomlTables(text)
  const hasMain = ctx.has(at(dir, 'src/main.rs'))
  const pkgTable = tables.find(t => t.name === 'package' && !t.array)
  const workspace = tables.some(t => t.name === 'workspace' && !t.array)
  // Unread (too large): a src/main.rs is the sign of a package.
  const isPackage = text == null ? hasMain : !!pkgTable
  const out: Found[] = []
  if (isPackage) {
    const nameOf = (t: TomlTable | undefined) => {
      const raw = t?.entries.find(e => e[0] === 'name')?.[1]
      return raw == null ? null : tomlString(raw)
    }
    const bins = tables.filter(t => t.name === 'bin' && t.array)
    const names = bins.map(nameOf).filter((n): n is string => !!n && /^[\w-]+$/.test(n))
    const mainIsBin = bins.some(t => tomlString(t.entries.find(e => e[0] === 'path')?.[1] ?? '') === 'src/main.rs')
    const pkgName = nameOf(pkgTable)
    if (hasMain && !mainIsBin && pkgName && /^[\w-]+$/.test(pkgName) && names.length) names.unshift(pkgName)
    const all = uniq(names)
    if (all.length > 1) {
      for (const bin of all) out.push({ kind: 'cargo', name: `run ${bin}`, command: `cargo run --bin ${bin}`, ports: [], tool: 'cargo' })
    } else if (hasMain || all.length === 1) {
      out.push({ kind: 'cargo', name: 'run', command: 'cargo run', ports: [], tool: 'cargo' })
    }
  }
  if (isPackage || workspace) {
    out.push({ kind: 'cargo', name: 'test', command: workspace ? 'cargo test --workspace' : 'cargo test', ports: [], tool: 'cargo' })
  }
  return out
}

function goModule(ctx: Ctx, dir: string, all: string[]): Found[] {
  if (!ctx.has(at(dir, 'go.mod'))) return []
  const out: Found[] = []
  if (ctx.has(at(dir, 'main.go'))) out.push({ kind: 'go', name: 'run', command: 'go run .', ports: [], tool: 'go' })
  const prefix = at(dir, 'cmd/')
  for (const path of all) {
    if (!path.startsWith(prefix)) continue
    const m = /^([\w.-]+)\/main\.go$/.exec(path.slice(prefix.length))
    if (m) out.push({ kind: 'go', name: `run ${m[1]}`, command: `go run ./cmd/${m[1]}`, ports: [], tool: 'go' })
  }
  out.push({ kind: 'go', name: 'test', command: 'go test ./...', ports: [], tool: 'go' })
  return out
}

function python(ctx: Ctx, dir: string): Found[] {
  const pyproject = ctx.get(at(dir, 'pyproject.toml'))
  const pipfile = ctx.get(at(dir, 'Pipfile'))
  const hasManage = ctx.has(at(dir, 'manage.py'))
  const mains = ['main.py', 'app.py'].filter(f => ctx.has(at(dir, f)))
  if (!hasManage && !mains.length && pyproject == null && !ctx.has(at(dir, 'Pipfile'))) return []
  const lockIn = (name: string) => ctx.has(at(dir, name)) || ctx.has(name)
  // How commands reach the project's environment: uv, poetry, pipenv, or the python on PATH.
  const runner = lockIn('uv.lock') ? 'uv run ' : lockIn('poetry.lock') ? 'poetry run ' : ctx.has(at(dir, 'Pipfile')) ? 'pipenv run ' : ''
  const py = runner === 'uv run ' ? 'uv run python' : `${runner}python`
  const deps = `${pyproject ?? ''}\n${pipfile ?? ''}`.toLowerCase()
  const out: Found[] = []
  if (hasManage) {
    out.push({ kind: 'python', name: 'runserver', command: `${py} manage.py runserver`, ports: [8000], tool: 'python' })
    out.push({ kind: 'python', name: 'test', command: `${py} manage.py test`, ports: [], tool: 'python' })
  }
  if (pyproject) {
    for (const table of tomlTables(pyproject)) {
      if (table.name !== 'project.scripts' && table.name !== 'tool.poetry.scripts') continue
      for (const [name] of table.entries) {
        if (!/^[\w.-]+$/.test(name)) continue
        out.push({ kind: 'python', name, command: runner ? `${runner}${name}` : name, ports: [], tool: 'python' })
      }
    }
  }
  // A loose guess at the server a main.py starts: FastAPI through uvicorn on 8000, Flask on 5000.
  const mainPorts = /\b(?:fastapi|uvicorn)\b/.test(deps) ? [8000] : /\bflask\b/.test(deps) ? [5000] : []
  for (const file of mains) {
    out.push({ kind: 'python', name: file, command: runner === 'uv run ' ? `uv run ${file}` : `${py} ${file}`, ports: [...mainPorts], tool: 'python' })
  }
  if (!hasManage && /\bpytest\b/.test(deps)) out.push({ kind: 'python', name: 'pytest', command: `${runner}pytest`, ports: [], tool: 'python' })
  return out
}

/** Lines of a file, with `\`-continued lines joined. */
function logicalLines(text: string): string[] {
  return text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)
}

const MAX_TARGETS = 20

function makeTargets(ctx: Ctx, dir: string): Found[] {
  const file = ['GNUmakefile', 'makefile', 'Makefile'].find(f => ctx.has(at(dir, f)))
  const text = file ? ctx.get(at(dir, file)) : null
  if (!text) return []
  const out: Found[] = []
  let current: Found | null = null
  let recipe = ''
  const finish = () => {
    if (current) current.ports = guessPorts(recipe)
  }
  for (const line of logicalLines(text)) {
    if (line.startsWith('\t')) {
      recipe += `${line}\n`
      continue
    }
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    finish()
    current = null
    recipe = ''
    const m = /^([A-Za-z0-9][\w.-]*)\s*:(?!:?=)/.exec(line)
    if (!m || line.includes('%') || /^(?:export|override|define|include|-include|sinclude|ifeq|ifneq|ifdef|ifndef|else|endif|endef|undefine|vpath)\b/.test(line)) continue
    const name = m[1]!
    if (out.some(f => f.name === name)) continue
    if (out.length >= MAX_TARGETS) break
    // Recipes may also follow the target after a ';'.
    const inline = /;(.*)$/.exec(line.slice(m[0].length))
    if (inline) recipe = inline[1]!
    current = { kind: 'make', name, command: `make ${name}`, ports: [], tool: 'make' }
    out.push(current)
  }
  finish()
  return out
}

function justRecipes(ctx: Ctx, dir: string): Found[] {
  const file = ['justfile', 'Justfile', '.justfile'].find(f => ctx.has(at(dir, f)))
  const text = file ? ctx.get(at(dir, file)) : null
  if (!text) return []
  const out: Found[] = []
  let current: Found | null = null
  let recipe = ''
  let hidden = false
  const finish = () => {
    if (current) current.ports = guessPorts(recipe)
  }
  for (const line of logicalLines(text)) {
    if (/^[ \t]/.test(line)) {
      if (line.trim()) recipe += `${line}\n`
      continue
    }
    if (!line.trim() || line.startsWith('#')) continue
    finish()
    current = null
    recipe = ''
    if (line.startsWith('[')) {
      // Attributes: `[private]` hides the recipe under it.
      if (/\bprivate\b/.test(line)) hidden = true
      continue
    }
    const skip = hidden
    hidden = false
    if (/^(?:set|alias|import|export|mod)\b/.test(line)) continue
    if (/^@?[A-Za-z_][\w-]*\s*:?=/.test(line)) continue
    const m = /^@?([A-Za-z_][\w-]*)(?:\s+[^:]*)?:(?!=)/.exec(line)
    if (!m || skip || m[1]!.startsWith('_')) continue
    const name = m[1]!
    if (out.some(f => f.name === name)) continue
    if (out.length >= MAX_TARGETS) break
    current = { kind: 'just', name, command: `just ${name}`, ports: [], tool: 'just' }
    out.push(current)
  }
  finish()
  return out
}

function procfile(ctx: Ctx, dir: string): Found[] {
  const text = ctx.get(at(dir, 'Procfile'))
  if (!text) return []
  const out: Found[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(\S.*)$/.exec(line.trim())
    if (!m || out.some(f => f.name === m[1])) continue
    // `web` usually listens on $PORT, which nothing sets here: only ports it names count.
    out.push({ kind: 'shell', name: m[1]!, command: m[2]!.trim(), ports: guessPorts(m[2]!), tool: 'procfile' })
  }
  return out
}

/** The host side of a compose `ports:` entry: `3000:3000`, `127.0.0.1:5432:5432`, `8000-8001:8000-8001/tcp`. */
function composePort(entry: string): number[] {
  let s = entry.trim().replace(/^["']|["']$/g, '').replace(/\$\{[A-Za-z_]\w*:?-(\d+)\}/g, '$1').replace(/\/\w+$/, '')
  s = s.replace(/^\[[^\]]*\]:/, '')
  const parts = s.split(':')
  if (parts.length < 2) return [] // Only a container port: Docker picks the host's.
  const host = parts[parts.length - 2]!
  const range = /^(\d+)(?:-(\d+))?$/.exec(host)
  if (!range) return []
  const from = Number(range[1])
  const to = range[2] ? Number(range[2]) : from
  if (to < from || to - from > 20) return validPort(from) ? [from] : []
  const out: number[] = []
  for (let p = from; p <= to; p++) if (validPort(p)) out.push(p)
  return out
}

/** The ports a compose file publishes on its host (best effort, line by line). */
function composePorts(text: string): number[] {
  const out: number[] = []
  let keyIndent = -1
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue
    const indent = raw.length - raw.trimStart().length
    const line = raw.trim()
    const key = /^ports\s*:\s*(.*)$/.exec(line)
    if (key) {
      keyIndent = indent
      const flow = /^\[(.*)\]/.exec(key[1]!)
      if (flow) {
        for (const item of flow[1]!.split(',')) out.push(...composePort(item))
        keyIndent = -1
      }
      continue
    }
    if (keyIndent < 0) continue
    const item = line.startsWith('-')
    if (indent < keyIndent || (indent === keyIndent && !item)) {
      keyIndent = -1
      continue
    }
    const published = /^-?\s*published\s*:\s*["']?(\d+)/.exec(line)
    if (published) {
      const n = Number(published[1])
      if (validPort(n)) out.push(n)
    } else if (item && !/^-\s*\w+\s*:\s/.test(line)) {
      out.push(...composePort(line.slice(1).replace(/\s+#.*$/, '')))
    }
  }
  return uniq(out)
}

function compose(ctx: Ctx, dir: string): Found[] {
  const file = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'].find(f => ctx.has(at(dir, f)))
  if (!file) return []
  const text = ctx.get(at(dir, file))
  return [{ kind: 'compose', name: 'compose up', command: 'docker compose up', ports: text ? composePorts(text) : [], tool: 'docker' }]
}

function gradle(ctx: Ctx, dir: string): Found[] {
  const file = ['build.gradle.kts', 'build.gradle'].find(f => ctx.has(at(dir, f)))
  if (!file) return []
  const text = ctx.get(at(dir, file)) ?? ''
  const up = ancestors(dir).findIndex(d => ctx.has(at(d, 'gradlew')))
  const g = up < 0 ? 'gradle' : ctx.wrapper(`${'../'.repeat(up)}gradlew`)
  const out: Found[] = []
  if (/org\.springframework\.boot/.test(text)) {
    out.push({ kind: 'gradle', name: 'bootRun', command: `${g} bootRun`, ports: [8080], tool: 'gradle' })
  } else if (/\bapplication\b/.test(text) && !/com\.android/.test(text)) {
    out.push({ kind: 'gradle', name: 'run', command: `${g} run`, ports: [], tool: 'gradle' })
  }
  out.push({ kind: 'gradle', name: 'build', command: `${g} build`, ports: [], tool: 'gradle' })
  out.push({ kind: 'gradle', name: 'test', command: `${g} test`, ports: [], tool: 'gradle' })
  return out
}

function maven(ctx: Ctx, dir: string): Found[] {
  if (!ctx.has(at(dir, 'pom.xml'))) return []
  const mvn = ctx.has(at(dir, 'mvnw')) ? ctx.wrapper('mvnw') : 'mvn'
  return [
    { kind: 'maven', name: 'package', command: `${mvn} package`, ports: [], tool: 'mvn' },
    { kind: 'maven', name: 'test', command: `${mvn} test`, ports: [], tool: 'mvn' },
  ]
}

/**
 * .NET projects: `dotnet run` for programs, `dotnet test` for test projects. No port for web projects:
 * launchSettings.json picks one per project, and the process names it (`Now listening on: …`) for autoPorts.
 */
function dotnet(ctx: Ctx, dir: string): Found[] {
  const files = ctx.names(dir).filter(n => n.endsWith('.csproj'))
  const several = files.length > 1
  const out: Found[] = []
  for (const file of files) {
    const text = ctx.get(at(dir, file))
    const project = file.slice(0, -'.csproj'.length)
    const suffix = several ? ` ${project}` : ''
    if (/test/i.test(project) || (text != null && /Microsoft\.NET\.Test\.Sdk/.test(text))) {
      out.push({ kind: 'dotnet', name: `test${suffix}`, command: `dotnet test ${shellWord(file)}`, ports: [], tool: 'dotnet' })
    } else if (text == null || /<OutputType>\s*(?:Win)?Exe\s*</i.test(text) || /Microsoft\.NET\.Sdk\.(?:Web|Worker|BlazorWebAssembly)/.test(text)) {
      out.push({ kind: 'dotnet', name: `run${suffix}`, command: `dotnet run --project ${shellWord(file)}`, ports: [], tool: 'dotnet' })
    }
  }
  return out
}

function ruby(ctx: Ctx, dir: string): Found[] {
  if (!ctx.has(at(dir, 'config.ru'))) return []
  const command = ctx.has(at(dir, 'Gemfile')) ? 'bundle exec rackup' : 'rackup'
  return [{ kind: 'ruby', name: 'rackup', command, ports: [9292], tool: 'ruby' }]
}

function composer(ctx: Ctx, dir: string): Found[] {
  const json = parseJson(ctx.get(at(dir, 'composer.json')))
  const scripts = json && isRecord(json.scripts) ? json.scripts : null
  if (!scripts) return []
  const body = (v: unknown) =>
    typeof v === 'string' ? v : Array.isArray(v) ? v.filter(x => typeof x === 'string').join(' && ') : null
  // Composer's own events (post-install-cmd, pre-autoload-dump, …) run by themselves.
  const names = Object.keys(scripts).filter(n => body(scripts[n]) != null && !/^(?:pre|post)-[a-z-]+$/.test(n))
  return ordered(names).map(name => ({
    kind: 'php',
    name,
    command: `composer run ${shellWord(name)}`,
    ports: serves(name) ? guessPorts(body(scripts[name])!) : [],
    tool: 'composer',
  }))
}

export interface DetectOptions {
  /** The commands run through cmd.exe: wrappers are `gradlew`, `..\gradlew` rather than `./gradlew`. */
  windows?: boolean
}

/**
 * Every run configuration the project's manifests describe: the project folder first, then its
 * sub-projects by path; in a folder, package scripts and deno tasks first, then cargo, go, Python and the
 * other builds, then Make, just, compose and Procfile entries. Names are the script or target, with the
 * tool in front (`cargo test`, `pnpm test`) only where two kinds in a folder share one.
 */
export function detectRunConfigs(manifests: RunManifest[], options: DetectOptions = {}): RunConfig[] {
  const files = new Map<string, string | null>()
  const byDir = new Map<string, string[]>()
  for (const m of Array.isArray(manifests) ? manifests : []) {
    if (!m || typeof m.path !== 'string' || !m.path) continue
    const path = m.path.replace(/\\/g, '/').replace(/^\.\//, '')
    if (files.has(path)) continue
    files.set(path, typeof m.content === 'string' ? m.content : null)
    const dir = dirOf(path)
    const list = byDir.get(dir) ?? []
    list.push(baseOf(path))
    byDir.set(dir, list)
  }
  const paths = [...files.keys()]
  const ctx: Ctx = {
    has: p => files.has(p),
    get: p => files.get(p) ?? null,
    names: d => byDir.get(d) ?? [],
    wrapper: p => (options.windows ? p.replace(/\//g, '\\') : p.startsWith('.') ? p : `./${p}`),
  }
  const detectors: ((dir: string) => Found[])[] = [
    d => npmScripts(ctx, d),
    d => denoTasks(ctx, d),
    d => cargo(ctx, d),
    d => goModule(ctx, d, paths),
    d => python(ctx, d),
    d => ruby(ctx, d),
    d => composer(ctx, d),
    d => dotnet(ctx, d),
    d => gradle(ctx, d),
    d => maven(ctx, d),
    d => makeTargets(ctx, d),
    d => justRecipes(ctx, d),
    d => compose(ctx, d),
    d => procfile(ctx, d),
  ]
  const dirs = [...byDir.keys()].sort((a, b) => (a === b ? 0 : a === '' ? -1 : b === '' ? 1 : a < b ? -1 : 1))
  const out: RunConfig[] = []
  for (const dir of dirs) {
    const found: Found[] = []
    const seen = new Set<string>()
    for (const detect of detectors) {
      let list: Found[] = []
      try {
        list = detect(dir)
      } catch {
        // A manifest this module did not expect: skip what it would have given.
      }
      for (const f of list) {
        const key = `${f.kind}:${f.name}`
        if (seen.has(key)) continue
        seen.add(key)
        found.push(f)
      }
    }
    const kindsByName = new Map<string, Set<RunKind>>()
    for (const f of found) {
      const kinds = kindsByName.get(f.name) ?? new Set<RunKind>()
      kinds.add(f.kind)
      kindsByName.set(f.name, kinds)
    }
    for (const f of found) {
      const clash = (kindsByName.get(f.name)?.size ?? 0) > 1
      out.push({
        id: `auto:${dir}:${f.kind}:${f.name}`,
        name: clash ? `${f.tool} ${f.name}` : f.name,
        kind: f.kind,
        command: f.command,
        dir,
        env: [],
        ports: f.ports,
        autoPorts: true,
        detected: true,
      })
    }
  }
  return out
}
