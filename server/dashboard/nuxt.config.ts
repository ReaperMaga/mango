import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, posix } from 'node:path'
import { noFilesBeside } from '../../scripts/build-plugin'

/**
 * Mango Cloud's dashboard. It is the desktop's interface where the two do the same thing: `~` is the desktop's `app/`,
 * `@` this folder's. What differs on a server is replaced file by file: a file in `shims/` stands in for the one at the
 * same place in the desktop's `app/` (its backend bridge, its workspace store, what the place can do), for every import of it.
 */
const here = fileURLToPath(new URL('.', import.meta.url))
const repo = fileURLToPath(new URL('../../', import.meta.url))
const shared = join(repo, 'app')
const shims = join(here, 'shims')

/** The shims, as `~/…` names, so that the typecheck reads the same files the build does. */
const REPLACED = [
  'composables/useBackend.ts',
  'stores/workspace.ts',
  'stores/threads.ts',
  'stores/files.ts',
  'stores/browser.ts',
  'stores/git.ts',
  'stores/models.ts',
  'utils/surface.ts',
  'components/envs/EnvChatDefaults.vue',
  'components/envs/EnvDesktop.vue',
  'plugin-host/ui/PluginIcon.vue',
]
const named = Object.fromEntries(REPLACED.map(f => [`~/${f.replace(/\.ts$/, '')}`, join(shims, f)]))

/** As Vite writes paths, on Windows too. */
const slashed = (path: string) => path.replaceAll('\\', '/')

/** However the desktop's code names a replaced file (`~/…`, `./…`), it gets the shim. */
const replace = {
  name: 'mango-dashboard-shims',
  enforce: 'pre' as const,
  async resolveId(this: any, source: string, importer: string | undefined, options: any) {
    if (!/^[./~]/.test(source) && !slashed(source).startsWith(slashed(shared))) return null
    const found = await this.resolve(source, importer, { ...options, skipSelf: true })
    const file = found && slashed(found.id.split('?')[0])
    if (!file?.startsWith(`${slashed(shared)}/`)) return found
    const shim = slashed(join(shims, posix.relative(slashed(shared), file)))
    return existsSync(shim) ? { ...found, id: shim + found.id.slice(file.length) } : found
  },
}

/** The Asset Browser is a plugin of the desktop's, written to run here too: `app/assets-host/` is what it runs in. */
const assetBrowser = join(repo, 'plugins/asset-browser/src')

/** A real server to develop against, instead of the built-in simulation: MANGO_CLOUD=http://127.0.0.1:8080. */
const server = process.env.MANGO_CLOUD || ''
const version = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).version as string

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: false,
  devtools: { enabled: false },
  telemetry: false,
  modules: ['@pinia/nuxt'],
  imports: {
    presets: [
      { from: 'vue-i18n', imports: ['useI18n'] },
      { from: '~/composables/useBuildInfo', imports: ['useBuildInfo'] },
    ],
  },
  alias: { '~': `${shared}/`, '@asset-browser': assetBrowser, ...named },
  components: [{ path: join(shared, 'components/ui'), prefix: 'Ui' }, { path: '@/components', pathPrefix: false }],
  pinia: { storesDirs: [] },
  css: [
    '@fontsource-variable/geist',
    '@fontsource-variable/geist-mono',
    '@xterm/xterm/css/xterm.css',
    join(shared, 'assets/css/tokens.css'),
    join(shared, 'assets/css/base.css'),
    join(shared, 'assets/css/parts.css'),
    '@/assets/dashboard.css',
  ],
  app: {
    head: {
      title: 'Mango Cloud',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'color-scheme', content: 'dark light' },
        { name: 'robots', content: 'noindex' },
        { name: 'referrer', content: 'no-referrer' },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' }],
      // The theme before the first paint. A file of its own: the server allows no inline script.
      script: [{ src: '/theme.js', tagPosition: 'head' }],
    },
  },
  // `plugins/3.chunks.ts` answers for page code that does not arrive.
  // An inline import map would need an exception in the content security policy.
  experimental: { entryImportMap: false, appManifest: false, emitRouteChunkError: 'manual' },
  runtimeConfig: { public: { mock: !server, build: { version, commit: '', builtAt: '' } } },
  devServer: { host: '127.0.0.1', port: 1430 },
  nitro: {
    prerender: { routes: ['/'] },
    ...(server ? { devProxy: { '/api': { target: `${server}/api`, ws: true, changeOrigin: false } } } : {}),
  },
  hooks: {
    // The page would fetch ahead whatever its first code may load later. Not the Asset Browser: many never open it.
    'build:manifest': (manifest) => {
      const later = /assets-host|asset-browser|PluginLayers/
      for (const part of Object.values(manifest)) part.dynamicImports = part.dynamicImports?.filter(id => !later.test(id))
    },
    // One page for every address: the server answers with it.
    'prerender:routes': ({ routes }) => { routes.clear(); routes.add('/') },
    'nitro:init': (nitro) => {
      const files = new Map<string, string>()
      // Nuxt writes its settings as an inline script: moved to a file, so `script-src 'self'` is enough.
      nitro.hooks.hook('prerender:generate', (route) => {
        if (!route.fileName?.endsWith('.html') || !route.contents) return
        route.contents = route.contents.replace(/<script>([\s\S]*?)<\/script>/g, (_, code: string) => {
          const name = `boot.${createHash('sha256').update(code).digest('hex').slice(0, 10)}.js`
          files.set(name, code)
          return `<script src="/_nuxt/${name}"></script>`
        })
      })
      nitro.hooks.hook('prerender:done', async () => {
        const { mkdir, writeFile } = await import('node:fs/promises')
        const to = join(nitro.options.output.publicDir, '_nuxt')
        await mkdir(to, { recursive: true })
        for (const [name, code] of files) await writeFile(join(to, name), code)
      })
    },
  },
  vite: {
    clearScreen: false,
    plugins: [replace, noFilesBeside],
    worker: { format: 'es', plugins: () => [noFilesBeside] },
    server: { strictPort: true, fs: { allow: [repo] } },
    optimizeDeps: {
      include: ['@xterm/addon-fit', '@xterm/addon-unicode11', '@xterm/addon-web-links', '@xterm/addon-webgl', '@xterm/xterm', 'lucide-vue-next', 'uqr', 'vue-i18n'],
    },
  },
})
