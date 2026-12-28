import type { AssetHost, CloudAccount } from '@asset-browser/host'
import type { Viewer } from '@asset-browser/viewer/types'
import { strings } from '@asset-browser/strings'
import { holdOverlay } from '~/composables/useOverlay'
import { dropPluginLayers, openDialog, openMenu, toast } from '~/plugin-host/uiState'
import { ASSETS_ID, components } from './components'
import { createDrops } from './drops'
import { pick, readDropped, type Found } from './files'
import { save } from './save'
import { loadViewer } from './viewer'

/** What is remembered here, for this browser. */
const KEY = 'mango.assets.'

/** The Asset Browser's host in the dashboard: a page in a browser, on a computer or a phone. Its collections are this server's and nobody else's. */
export function createDashboardHost(cloud: () => CloudAccount | null, admin: () => boolean): AssetHost & { dispose(): void } {
  const coarse = matchMedia('(pointer: coarse)').matches
  let viewer: Promise<Viewer> | null = null
  const tell: AssetHost['toast'] = of => void toast(of, ASSETS_ID)
  const failed = (e: unknown) => tell({ title: strings.filesFailed, body: e instanceof Error ? e.message : String(e), kind: 'error' })
  const drops = createDrops(failed)
  function taken({ files, more }: Found) {
    if (more) tell({ title: strings.tooManyFiles, body: strings.tooManyFilesBody(files.length), kind: 'warning' })
    return files
  }

  return {
    where: 'dashboard',
    components,
    confirm: of => openDialog({ kind: 'confirm', pluginId: ASSETS_ID, ...of }) as Promise<boolean>,
    prompt: ({ confirmLabel: _, ...of }) => openDialog({ kind: 'prompt', pluginId: ASSETS_ID, ...of }) as Promise<string | null>,
    // A phone has no keys to name.
    menu: (at, rows) => openMenu({ pluginId: ASSETS_ID, at, rows: coarse ? rows.map(({ kbd: _, ...r }) => r) : rows }),
    toast: tell,
    holdOverlay: () => ({ dispose: holdOverlay() }),
    mac: /Mac|iPhone|iPad/.test(navigator.platform),
    storage: {
      get(key) {
        try { return JSON.parse(localStorage.getItem(KEY + key) ?? 'null') ?? undefined } catch { return undefined }
      },
      set(key, value) {
        try { localStorage.setItem(KEY + key, JSON.stringify(value)) } catch { /* not remembered */ }
      },
    },
    log: (message, error) => { if (error !== undefined) console.warn(`${message}:`, error) },

    pick: async what => taken(await pick(what)),
    onDrop(el, on) {
      const stop = drops.add(el, {
        over: on.over,
        drop: dropped => void readDropped(dropped).then(taken).then((files) => { if (files.length) on.drop(files) }, failed),
      })
      return { dispose: stop }
    },

    savePlaces: () => [{ id: 'downloads', label: strings.save, icon: 'download' }],
    // Where it went the browser shows by itself.
    save: async (source, collection, files, _to, t) => { await save(source, collection, files, t); return null },

    cloud,
    // Only admins have that page.
    get invite() { return admin() ? () => void navigateTo('/people') : undefined },
    viewer() {
      viewer ??= loadViewer()
      // One that could not be loaded is tried again the next time.
      viewer.catch(() => { viewer = null })
      return viewer
    },
    dispose() {
      drops.dispose()
      dropPluginLayers(ASSETS_ID)
      void viewer?.then(v => v.dispose(), () => {})
      viewer = null
    },
  }
}
