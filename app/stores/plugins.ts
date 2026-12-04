import { defineStore } from 'pinia'
import type { InstalledPlugin, PluginCatalogEntry, PluginCatalogResult, PluginProbe, PluginRepoListing, PluginSource, PluginUpdateInfo } from '~/types/ipc'
import { builtInPluginNote } from '~/utils/builtIns'
import { mergeCatalog } from '~/utils/pluginCatalog'
import { call, on, onWindows, postWindows } from '~/composables/useBackend'

/**
 * Installed plugins as the backend keeps them (`plugins.json` in the app data folder, see
 * src-tauri/src/plugins.rs), the official catalog, the plugin repositories the user saved for Browse
 * (`repos`, kept by the backend too), and each plugin's settings values.
 *
 * This store only manages: what runs, and how, is `app/plugin-host/runtime.ts` (`usePluginRuntime`),
 * which watches `enabled` here and (re)activates plugins when it changes.
 *
 * Settings values are not secrets and live in localStorage (`mango.plugins.settings.v1`), one object
 * per plugin id; defaults come from the manifest and are not stored.
 */

const SETTINGS_KEY = 'mango.plugins.settings.v1'

function loadSettings(): Record<string, Record<string, unknown>> {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch {
    return {}
  }
}

/**
 * Other windows: after a change here (install, switch, remove, update, a setting), every other window
 * reads the list and the settings again ( over ; stores/windows.ts ignores it).
 */
const WINDOW_INST = Math.random().toString(36).slice(2)
let listening = false
let announceTimer: ReturnType<typeof setTimeout> | undefined
function announce() {
  clearTimeout(announceTimer)
  announceTimer = setTimeout(() => { void postWindows({ t: 'plugins', inst: WINDOW_INST }).catch(() => {}) }, 50)
}

let jobSeq = 0
export const pluginJobId = () => `plugin-${Date.now().toString(36)}-${++jobSeq}`

export const usePlugins = defineStore('plugins', {
  state: () => ({
    installed: [] as InstalledPlugin[],
    loaded: false,
    loading: false,
    loadError: null as string | null,
    /** Last update check, by plugin id. */
    updates: {} as Record<string, PluginUpdateInfo>,
    catalog: null as PluginCatalogResult | null,
    catalogLoading: false,
    catalogError: null as string | null,
    /** Saved plugin repositories and their plugins at the last scan, in the order they were saved. */
    repos: [] as PluginRepoListing[],
    reposLoaded: false,
    reposLoading: false,
    /** Reading the saved repositories failed as a whole (one repository's failure is its own `error`). */
    reposError: null as string | null,
    /** git's last progress line while the repositories are fetched again. */
    reposLine: '',
    settingsValues: loadSettings(),
    /** Bumped on every change so other windows and the runtime can react. */
    revision: 0,
  }),

  getters: {
    byId: s => (id: string) => s.installed.find(p => p.manifest.id === id) ?? null,
    enabled: s => s.installed.filter(p => p.enabled),
    /** A setting's value: what the user set, else the manifest default. */
    setting: s => (id: string, key: string): unknown => {
      const own = s.settingsValues[id]
      if (own && key in own) return own[key]
      const plugin = s.installed.find(p => p.manifest.id === id)
      return plugin?.manifest.settings?.find(f => f.key === key)?.default
    },
    updateCount: s => Object.values(s.updates).filter(u => u.hasUpdate).length,
    /** What Browse lists: the official catalog, then the saved repositories' plugins, one per id. */
    browseEntries: (s): PluginCatalogEntry[] => mergeCatalog(s.catalog?.catalog.plugins ?? [], s.repos, id => !!builtInPluginNote(id)),
    repoById: s => (id: string) => s.repos.find(r => r.repo.id === id) ?? null,
  },

  actions: {
    async load(force = false) {
      this._listen()
      if ((this.loaded && !force) || this.loading) return
      this.loading = true
      try {
        this.installed = await call('plugins_list', {})
        this.loaded = true
        this.loadError = null
      } catch (e) {
        this.loadError = e instanceof Error ? e.message : String(e)
      } finally {
        this.loading = false
      }
    },

    /** Follow changes made in Mango's other windows (once per window). */
    _listen() {
      if (listening) return
      listening = true
      void onWindows((m) => {
        const msg = m as { t?: string; inst?: string } | null
        if (msg?.t !== 'plugins' || msg.inst === WINDOW_INST) return
        this.settingsValues = loadSettings()
        const again = () => { if (this.loading) setTimeout(again, 150); else void this.load(true) }
        again()
      })
    },

    _put(plugin: InstalledPlugin) {
      const at = this.installed.findIndex(p => p.manifest.id === plugin.manifest.id)
      if (at >= 0) this.installed[at] = plugin
      else this.installed.push(plugin)
      this.revision++
      announce()
    },

    /** Clone a git source and list the plugins in it (nothing installed yet). */
    probe(source: Extract<PluginSource, { kind: 'git' }>, jobId = pluginJobId()): Promise<PluginProbe> {
      return call('plugins_probe', { source, jobId })
    },

    async install(probeId: string, subpaths: string[]): Promise<InstalledPlugin[]> {
      const added = await call('plugins_install', { probeId, subpaths })
      for (const p of added) {
        this._put(p)
        delete this.updates[p.manifest.id]
      }
      return added
    },

    async addLocal(path: string): Promise<InstalledPlugin> {
      const plugin = await call('plugins_add_local', { path })
      this._put(plugin)
      return plugin
    },

    async setEnabled(id: string, enabled: boolean) {
      this._put(await call('plugins_set_enabled', { id, enabled }))
    },

    /** How many documents a plugin saved (`mango.data`); 0 when that cannot be told: they are kept then. */
    async documentCount(id: string): Promise<number> {
      try { return await call('plugin_data_count', { pluginId: id }) } catch { return 0 }
    },

    /** Its documents stay, for when it is installed again, unless `deleteDocuments`. */
    async remove(id: string, deleteDocuments = false) {
      await call('plugins_remove', { id })
      let failed: unknown = null
      if (deleteDocuments) {
        try { await call('plugin_data_clear', { pluginId: id }) } catch (e) { failed = e }
      }
      this.installed = this.installed.filter(p => p.manifest.id !== id)
      delete this.updates[id]
      delete this.settingsValues[id]
      this._saveSettings()
      try {
        // The plugin's private storage (`mango.storage` in the API).
        const prefix = `mango.plugin.${id}.`
        for (const k of Object.keys(localStorage)) if (k.startsWith(prefix)) localStorage.removeItem(k)
      } catch { /* nothing stored */ }
      this.revision++
      announce()
      if (failed) throw failed
    },

    async checkUpdates(ids: string[] | null = null, jobId = pluginJobId()): Promise<PluginUpdateInfo[]> {
      // A plugin that is part of Mango now left the repository: it has nothing to update to.
      const infos = (await call('plugins_check_updates', { ids, jobId })).filter(u => !builtInPluginNote(u.id))
      for (const u of infos) this.updates[u.id] = u
      return infos
    },

    async update(id: string, jobId = pluginJobId()): Promise<InstalledPlugin> {
      const plugin = await call('plugins_update', { id, jobId })
      this._put(plugin)
      delete this.updates[id]
      return plugin
    },

    async loadCatalog(force = false) {
      if (this.catalogLoading) return
      if (this.catalog && !force) return
      this.catalogLoading = true
      try {
        const result = await call('plugins_catalog', { force })
        // A saved copy may still list one that is built in now.
        const plugins = result.catalog.plugins.filter(p => !builtInPluginNote(p.id))
        this.catalog = { ...result, catalog: { ...result.catalog, plugins } }
        this.catalogError = null
      } catch (e) {
        this.catalogError = e instanceof Error ? e.message : String(e)
      } finally {
        this.catalogLoading = false
      }
    },

    /** The saved repositories, each fetched again when its scan is old (or `force`). */
    async loadRepos(force = false) {
      if (this.reposLoading) return
      if (this.reposLoaded && !force) return
      this.reposLoading = true
      this.reposLine = ''
      const jobId = pluginJobId()
      const stop = await on('plugins://progress', (p) => { if (p.jobId === jobId) this.reposLine = p.line.trim() })
      try {
        this.repos = await call('plugins_repos', { force, jobId })
        this.reposLoaded = true
        this.reposError = null
      } catch (e) {
        this.reposError = e instanceof Error ? e.message : String(e)
      } finally {
        stop()
        this.reposLoading = false
        this.reposLine = ''
      }
    },

    /** Browse's Refresh: the catalog and every saved repository, fetched again. */
    async refreshBrowse() {
      await Promise.all([this.loadCatalog(true), this.loadRepos(true)])
    },

    /** Save a repository (scanned first; the backend refuses one with no plugin, or one saved already). */
    async addRepo(source: { url: string; ref: string | null; subpath: string | null }, jobId = pluginJobId()): Promise<PluginRepoListing> {
      const listing = await call('plugins_repo_add', { source, jobId })
      const at = this.repos.findIndex(r => r.repo.id === listing.repo.id)
      if (at >= 0) this.repos[at] = listing
      else this.repos.push(listing)
      return listing
    },

    /** Forget a saved repository; plugins installed from it stay installed. */
    async removeRepo(id: string) {
      await call('plugins_repo_remove', { id })
      this.repos = this.repos.filter(r => r.repo.id !== id)
    },

    setSetting(id: string, key: string, value: unknown) {
      this.settingsValues[id] = { ...(this.settingsValues[id] ?? {}), [key]: value }
      this._saveSettings()
    },

    /** Back to the manifest default for one setting. */
    clearSetting(id: string, key: string) {
      const own = { ...(this.settingsValues[id] ?? {}) }
      if (!(key in own)) return
      delete own[key]
      if (Object.keys(own).length) this.settingsValues[id] = own
      else delete this.settingsValues[id]
      this._saveSettings()
    },

    resetSettings(id: string) {
      delete this.settingsValues[id]
      this._saveSettings()
    },

    _saveSettings() {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settingsValues)) } catch { /* not persisted */ }
      announce()
    },
  },
})
