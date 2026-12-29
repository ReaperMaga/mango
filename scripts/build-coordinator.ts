/**
 * Builds the coordinator (`app/coordinator/main.ts`, the program that drives a remote project's Orchestrator run inside
 * its environment) into one self-contained ES module that needs nothing but Node 20 or newer:
 * `src-tauri/resources/coordinator.mjs`, which the backend embeds and uploads into the environment.
 *
 *   node scripts/build-coordinator.ts          (pnpm coordinator:build)
 *   node scripts/build-coordinator.ts <file>   (somewhere else, to try it)
 *
 * The output depends on the source alone. Its first line carries a hash of every source file in it, and its second
 * line names those files, so `tests/coordinatorBuild.test.ts` can tell, without building, whether it is out of date.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
export const OUT = join(ROOT, 'src-tauri', 'resources', 'coordinator.mjs')
const ENTRY = join(ROOT, 'app', 'coordinator', 'main.ts')
const BANNER = 'Built from app/ by `pnpm coordinator:build`. Do not edit.'
const toLf = (text: string) => text.replaceAll('\r\n', '\n')

/** Of `files` (paths relative to the repository), by name, with line endings as LF. */
export function sourceHash(files: string[]): string {
  const hash = createHash('sha256')
  for (const f of [...files].sort()) hash.update(`${f}\n`).update(toLf(readFileSync(join(ROOT, f), 'utf8'))).update('\0')
  return hash.digest('hex').slice(0, 32)
}

/** The hash and the source files the built file names; null when it carries none. */
export function builtSources(out = OUT): { hash: string; files: string[] } | null {
  if (!existsSync(out)) return null
  const [first = '', second = ''] = readFileSync(out, 'utf8').split(/\r?\n/, 2)
  const hash = /([0-9a-f]{32})$/.exec(first)?.[1]
  const files = second.startsWith('// Sources: ') ? second.slice('// Sources: '.length).split(' ').filter(Boolean) : []
  return hash && files.length ? { hash, files } : null
}

/** One of the programs that run inside environments, as one file (`build-chat-runner.ts` makes the other). */
export async function buildCoordinator(entry = ENTRY, banner = BANNER): Promise<string> {
  const { build } = await import('vite')
  const result = await build({
    configFile: false,
    root: ROOT,
    logLevel: 'warn',
    resolve: { alias: { '~': join(ROOT, 'app') } },
    build: {
      write: false,
      minify: false,
      target: 'node20',
      ssr: entry,
      rolldownOptions: {
        external: [...builtinModules, ...builtinModules.map(m => `node:${m}`)],
        output: { format: 'es', sourcemap: false, codeSplitting: false },
      },
    },
    ssr: { noExternal: true, target: 'node' },
  })
  const output = (Array.isArray(result) ? result : [result]).flatMap(r => ('output' in r ? r.output : []))
  const chunk = output.find(o => o.type === 'chunk')
  if (chunk?.type !== 'chunk') throw new Error('The coordinator: nothing was built')
  // Vite names modules with forward slashes, on Windows too.
  const root = ROOT.replaceAll('\\', '/')
  const files = chunk.moduleIds
    .filter(id => id.replaceAll('\\', '/').startsWith(root) &&!id.includes('node_modules') && !id.includes('\0'))
    .map(id => relative(ROOT, id.split('?')[0]!).replaceAll('\\', '/'))
    .filter((f, i, a) => a.indexOf(f) === i)
    .sort()
  const outside = chunk.moduleIds.filter(id => id.includes('node_modules'))
  if (outside.length) throw new Error(`The coordinator must not bundle packages: ${outside.join(', ')}`)
  return `// ${banner} ${sourceHash(files)}\n// Sources: ${files.join(' ')}\n${toLf(chunk.code).trim()}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const js = await buildCoordinator()
  const out = process.argv[2] ? resolve(process.argv[2]) : OUT
  mkdirSync(dirname(out), { recursive: true })
  if (!existsSync(out) || readFileSync(out, 'utf8') !== js) writeFileSync(out, js)
  console.log(`${relative(ROOT, out)}: ${(js.length / 1024).toFixed(0)} KB`)
}
