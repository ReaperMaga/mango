/**
 * Builds the official plugins that have a source folder (`plugins/<id>/src/main.ts`) into the files that are
 * committed and installed: `main.js`, `styles.css` and those below.
 *
 *   node scripts/build-plugin.ts [id...] [--watch]
 *
 * A plugin's module cannot import anything, so everything is bundled but Vue, which is Mango's own
 * (`mango.vue`) and only there once the plugin is activated: the bundle runs inside `activate`. `main.ts`
 * exports `activate(mango)` and may export `deactivate()`.
 *
 * What is heavy and seldom needed goes into files of its own beside it:
 *   `src/<name>.module.ts` -> `<name>.js`: an ES module with its exports, for `mango.assets.module`.
 *   `src/<name>.worker.ts` -> `<name>.worker.js`: a classic worker's script.
 * Each has all it needs in it, and no Vue.
 *
 * The output depends on the source alone (line endings do not matter, nor where the repository is). Its first
 * line carries a hash of the source, which `tests/plannerBuild.test.ts` compares.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGINS = fileURLToPath(new URL('../plugins/', import.meta.url))
const BANNER = 'Built from src/ by `pnpm plugins:build`. Do not edit.'
const toLf = (text: string) => text.replaceAll('\r\n', '\n')

/** Plugins that are built from source. */
export function builtPlugins(): string[] {
  return readdirSync(PLUGINS, { withFileTypes: true })
    .filter(e => e.isDirectory() && existsSync(join(PLUGINS, e.name, 'src', 'main.ts')))
    .map(e => e.name)
    .sort()
}

/** Of every file in `src/`, by name, with line endings as LF. */
export function sourceHash(id: string): string {
  const src = join(PLUGINS, id, 'src')
  const files = readdirSync(src, { recursive: true, withFileTypes: true })
    .filter(e => e.isFile())
    .map(e => join(e.parentPath, e.name).slice(src.length + 1).replaceAll('\\', '/'))
    .sort()
  const hash = createHash('sha256')
  for (const f of files) hash.update(`${f}\n`).update(toLf(readFileSync(join(src, f), 'utf8'))).update('\0')
  return hash.digest('hex').slice(0, 32)
}

interface Part { source: string; file: string; format: 'es' | 'iife' }
/** The modules and workers a plugin has beside its `main.ts`. */
function partsOf(id: string): Part[] {
  return readdirSync(join(PLUGINS, id, 'src')).sort().flatMap((source): Part[] => {
    const m = /^([\w-]+)\.(module|worker)\.ts$/.exec(source)
    if (!m) return []
    const part: Part = m[2] === 'module' ? { source, file: `${m[1]}.js`, format: 'es' } : { source, file: `${m[1]}.worker.js`, format: 'iife' }
    if (part.file === 'main.js') throw new Error(`${id}: src/${source} would be built into main.js`)
    return [part]
  })
}

/** The files a plugin is built into. */
export const builtFiles = (id: string): string[] => ['main.js', 'styles.css', ...partsOf(id).map(p => p.file)]

/** The hash a built file carries, or null: also when it is not there. */
export function builtHash(id: string, file: string): string | null {
  const path = join(PLUGINS, id, file)
  if (!existsSync(path)) return null
  const first = readFileSync(path, 'utf8').split(/\r?\n/, 1)[0]!
  return first.startsWith(`/* ${BANNER} `) ? /([0-9a-f]{32}) \*\/$/.exec(first)?.[1] ?? null : null
}

/** Line endings as LF before anything else sees the source. */
const lf = {
  name: 'lf',
  enforce: 'pre' as const,
  transform: (code: string) => (code.includes('\r\n') ? { code: toLf(code), map: null } : null),
}

/**
 * A package's address of a file beside itself (three's decoders) leads nowhere in a plugin, and Vite would put the whole file in
 * its place. The plugin brings such files in its folder and says where they are. Mango Cloud's dashboard builds with it too.
 */
export const noFilesBeside = {
  name: 'no-files-beside',
  enforce: 'pre' as const,
  transform: (code: string, id: string) => {
    if (!/[\/]node_modules[\/]/.test(id) || !code.includes('import.meta.url')) return null
    return { code: code.replace(/new URL\(\s*(['"])[^'"]+\1,\s*import\.meta\.url\s*\)(?:\.toString\(\)|\.href)/g, `''`), map: null }
  },
}

/**
 * What a plugin is built with is there only to run; its own source stays readable. `whole`: names and syntax too, for the
 * large packages of a module.
 */
async function smallPackages(whole: boolean) {
  const { minifySync } = await import('vite')
  return {
    name: 'small-packages',
    transform: {
      order: 'post' as const,
      handler: (code: string, id: string) => {
        if (!/[\/]node_modules[\/][^?]*\.m?js$/.test(id)) return null
        const out = minifySync('package.mjs', code, { module: true, ...(whole ? { compress: true, mangle: true } : {}), codegen: { removeWhitespace: true, legalComments: 'none' } })
        if (out.errors.length) throw new Error(`${id}: ${out.errors[0]!.message}`)
        return { code: out.code, map: null }
      },
    },
  }
}

/** One module or worker, with everything it needs in it. */
export async function buildPart(id: string, part: Part): Promise<string> {
  const { build } = await import('vite')
  const result = await build({
    configFile: false,
    root: join(PLUGINS, id),
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [lf, noFilesBeside, await smallPackages(true)],
    build: {
      write: false,
      minify: false,
      target: 'es2023',
      lib: { entry: join(PLUGINS, id, 'src', part.source), formats: [part.format], name: '__worker' },
      // Vue is Mango's own and out of reach here: left an import, so the check below names it.
      rolldownOptions: { external: ['vue'], output: { sourcemap: false, codeSplitting: false } },
    },
  })
  const output = (Array.isArray(result) ? result : [result]).flatMap(r => ('output' in r ? r.output : []))
  const [chunk, ...more] = output
  if (chunk?.type !== 'chunk' || more.length) throw new Error(`${id}: src/${part.source} was built into ${output.map(o => o.fileName).join(', ') || 'nothing'} and not one script`)
  // What it imports later is in it already, and then it names itself.
  const imports = [...chunk.imports, ...chunk.dynamicImports].filter(name => name !== chunk.fileName)
  if (imports.length) throw new Error(`${id}: src/${part.source} imports ${imports.join(', ')}, which it cannot when it runs`)
  return `${toLf(chunk.code).trim()}\n`
}

export async function buildPlugin(id: string): Promise<Record<string, string>> {
  // Only here: the test reads the hashes without loading Vite.
  const [{ build }, { default: vue }] = await Promise.all([import('vite'), import('@vitejs/plugin-vue')])
  const hash = sourceHash(id)
  const result = await build({
    configFile: false,
    root: join(PLUGINS, id),
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      lf,
      await smallPackages(false),
      vue({ isProduction: true, features: { componentIdGenerator: 'filepath' } }),
    ],
    build: {
      write: false,
      minify: false,
      cssMinify: false,
      target: 'es2023',
      lib: { entry: join(PLUGINS, id, 'src', 'main.ts'), formats: ['iife'], name: '__plugin', cssFileName: 'styles' },
      rolldownOptions: { external: ['vue'], output: { globals: { vue: '__vue' }, sourcemap: false } },
    },
  })
  const output = (Array.isArray(result) ? result : [result]).flatMap(r => ('output' in r ? r.output : []))
  const chunk = output.find(o => o.type === 'chunk')
  if (chunk?.type !== 'chunk') throw new Error(`${id}: nothing was built`)
  const css = output.map(o => (o.type === 'asset' && o.fileName.endsWith('.css') ? String(o.source) : '')).join('').replace(/\/\*\$vite\$:\d+\*\//g, '')

  const banner = `/* ${BANNER} ${hash} */\n`
  const js = `${banner}
let active = null

/** The bundle, with Vue from Mango. */
function load(__vue) {
${toLf(chunk.code).trim()}
return __plugin
}

export function activate(mango) {
  active = load(mango.vue)
  return active.activate(mango)
}

export function deactivate() {
  return active?.deactivate?.()
}
`
  const files: Record<string, string> = { 'main.js': js, 'styles.css': `${banner}${toLf(css).trim()}\n` }
  for (const part of partsOf(id)) files[part.file] = banner + await buildPart(id, part)
  return files
}

async function run(ids: string[]) {
  for (const id of ids) {
    const files = await buildPlugin(id)
    for (const [name, text] of Object.entries(files)) {
      const path = join(PLUGINS, id, name)
      if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeFileSync(path, text)
    }
    console.log(`plugins/${id}: ${Object.entries(files).map(([name, text]) => `${name} ${(text.length / 1024).toFixed(0)} KB`).join(', ')}`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const named = args.filter(a => !a.startsWith('--'))
  const ids = named.length ? named : builtPlugins()
  const watching = args.includes('--watch')
  const report = (e: unknown) => console.error(e instanceof Error ? e.message : e)
  if (watching) await run(ids).catch(report)
  else await run(ids)
  if (watching) {
    for (const id of ids) {
      let timer: NodeJS.Timeout | undefined
      let job = Promise.resolve()
      watch(join(PLUGINS, id, 'src'), { recursive: true }, () => {
        clearTimeout(timer)
        timer = setTimeout(() => { job = job.then(() => run([id])).catch(report) }, 150)
      })
    }
    console.log('Watching for changes.')
  }
}
