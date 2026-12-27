/** The Asset Browser's host in Mango's desktop app: everything through the plugin API, the disk through the `assets_*` commands. */

import type { AssetHost, SaveFile, SavePlace } from './host.ts'
import type { Collection } from './model.ts'
import { SourceError, type Transfer, type UploadFile } from './data/source.ts'
import type { CreateViewer, Viewer } from './viewer/types.ts'
import type { MangoPluginApi } from '../../mango-plugin'
import { strings } from './strings.ts'

const PROJECT = 'project'
const FOLDER = 'folder'

/** The two kinds of address a downloaded file is asked for by. */
const isTaken = (answer: 'saved' | 'exists') => answer === 'exists'
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const jobId = () => crypto.randomUUID()

export function createDesktopHost(mango: MangoPluginApi): AssetHost & { dispose(): void } {
  const call = mango.backend.call as <T>(command: string, args: Record<string, unknown>) => Promise<T>
  let viewer: Promise<Viewer> | null = null

  /** Files of this computer: read piece by piece as they are sent, or copied without being read here (`path`). */
  async function outside(paths: string[]): Promise<UploadFile[]> {
    if (!paths.length) return []
    const found = await call<{ files: { path: string; name: string; folder: string; size: number }[]; more: boolean }>('assets_outside', { paths })
    if (found.more) mango.ui.toast({ title: strings.tooManyFiles, body: strings.tooManyFilesBody(found.files.length), kind: 'warning' })
    return found.files.map(f => ({
      ...f,
      slice: async (at, length) => new Blob([await call<ArrayBuffer>('assets_outside_read', { path: f.path, at, length })]),
    }))
  }

  const failed = (e: unknown) => mango.ui.toast({ title: strings.filesFailed, body: messageOf(e), kind: 'error' })

  async function save(place: SavePlace, collection: Collection, files: SaveFile[], t?: Transfer): Promise<string | null> {
    const project = mango.workspace.activeProject()
    const from = place.id === PROJECT ? project : undefined
    const [root] = await mango.files.pick({ folder: true, title: strings.saveTo, ...(from ? { from } : {}) })
    if (!root) return null

    const sep = root.includes('\\') ? '\\' : '/'
    const total = files.reduce((n, f) => n + f.entry.size, 0)
    let before = 0
    let current = ''
    /** Asked once, then it holds for the rest. */
    let replace: boolean | null = null
    const many = files.filter(f => !f.metaOf).length > 1
    /** Files that were there and stay: their `.meta` is not ours to add. */
    const kept = new Set<string>()
    const listening = await mango.backend.on('assets://progress' as never, ((p: { jobId: string; done: number }) => {
      if (p.jobId === current) t?.progress?.(before + p.done, total)
    }) as never)
    const stop = () => { if (current) void call('assets_cancel', { jobId: current }) }
    t?.signal?.addEventListener('abort', stop)
    try {
      for (const { entry, folder, metaOf } of files) {
        if (t?.signal?.aborted) throw new SourceError('cancelled', '')
        if (metaOf && kept.has(metaOf)) continue
        const to = folder ? `${root}${sep}${folder.replaceAll('/', sep)}` : root
        const write = (over: boolean) => {
          current = jobId()
          return collection.place === 'cloud'
            ? call<'saved' | 'exists'>('mango_cloud_asset_save', { jobId: current, entry: entry.id, version: entry.version, to, name: entry.name, replace: over })
            : call<'saved' | 'exists'>('assets_save', { jobId: current, id: collection.id, path: entry.id, to, name: entry.name, replace: over })
        }
        if (isTaken(await write(!metaOf && replace === true)) && !metaOf) {
          if (replace === null) {
            replace = await mango.ui.confirm({ title: strings.replaceTitle(entry.name), body: strings.replaceBody(many), confirmLabel: strings.replace })
            if (replace) await write(true)
            else if (!many) return null
          }
          if (!replace) kept.add(entry.id)
        }
        before += entry.size
        t?.progress?.(before, total)
      }
    } catch (e) {
      if (t?.signal?.aborted) throw new SourceError('cancelled', '')
      throw e instanceof SourceError ? e : new SourceError('unknown', messageOf(e))
    } finally {
      t?.signal?.removeEventListener('abort', stop)
      listening.dispose()
    }
    // The Changes and Files views show what came in.
    if (project && root.startsWith(project)) void mango.git.refresh(project)
    return root
  }

  return {
    where: 'desktop',
    components: mango.ui.components,
    confirm: of => mango.ui.confirm(of),
    prompt: of => mango.ui.prompt(of),
    menu: (at, rows) => mango.ui.contextMenu(at, rows),
    toast: of => mango.ui.toast(of),
    holdOverlay: () => mango.ui.holdOverlay(),
    mac: mango.platform === 'macos' || (mango.platform === 'browser' && /Mac/.test(navigator.platform)),
    storage: { get: key => mango.storage.get(key), set: (key, value) => mango.storage.set(key, value) },
    log: (message, error) => (error === undefined ? mango.log.info(message) : mango.log.error(message, error)),

    async pick(what) {
      try {
        return await outside(await mango.files.pick({ folder: what === 'folder', title: what === 'folder' ? strings.addFolder : strings.addFiles }))
      } catch (e) {
        failed(e)
        return []
      }
    },
    onDrop: (el, on) => mango.ui.onFileDrop(el, {
      over: on.over,
      drop: paths => void outside(paths).then((files) => { if (files.length) on.drop(files) }, failed),
    }),

    savePlaces() {
      const project = mango.workspace.activeProject()
      const places: SavePlace[] = [{ id: FOLDER, label: strings.saveToFolder, icon: 'folder-down' }]
      // A remote project's folder is on another computer: files are saved on this one.
      if (project && !project.startsWith('env://')) places.unshift({ id: PROJECT, label: strings.saveToProject, icon: 'folder-input' })
      return places
    },
    save: (_source, collection, files, to, t) => save(to, collection, files, t),
    reveal: async (collection, entry) => { await call('assets_reveal', { id: collection.id, path: entry?.id ?? null }) },
    async pickFolder() {
      const [dir] = await mango.files.pick({ folder: true, title: strings.pickCollectionFolder })
      return dir ?? null
    },

    cloud() {
      const now = mango.server.current()
      return now && { host: now.host, url: now.url, me: now.person }
    },
    connectCloud: () => mango.ui.openSettings('server'),

    viewer() {
      viewer ??= mango.assets.module<{ createViewer: CreateViewer }>('viewer.js').then(({ createViewer }) => createViewer({
        async worker() {
          try {
            return new Worker(await mango.assets.url('model.worker.js'))
          } catch (e) {
            mango.log.warn('No worker for models: they are read in the window.', e)
            return null
          }
        },
        vendor: file => mango.assets.url(`vendor/${file}`),
      }))
      // One that could not be read is tried again the next time.
      viewer.catch(() => { viewer = null })
      return viewer
    },
    dispose() {
      void viewer?.then(v => v.dispose(), () => {})
      viewer = null
    },
  }
}
