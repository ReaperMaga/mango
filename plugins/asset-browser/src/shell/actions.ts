/** What can be done with files and folders, the same from a menu, a key or a button. */

import type { PluginMenuRow, SavePlace } from '../host.ts'
import { canEdit, type Entry } from '../model.ts'
import { SourceError, type UploadFile } from '../data/source.ts'
import { strings } from '../strings.ts'
import { isPackage } from '../unity/package.ts'
import { strings as unity } from '../unity/strings.ts'
import type { Session } from './session.ts'

export interface ActionsOptions {
  session: Session
  /** The collection of the tab. */
  key(): string | null
  /** The three the tab has dialogs for; without them its menus do not offer these. */
  asking?: {
    /** Adds files once it is clear what to do with packages among them and with names that are taken. */
    add(key: string, folder: string | null, files: readonly UploadFile[]): Promise<unknown>
    /** Chooses what is taken out of a package. */
    unpack(key: string, entry: Entry): Promise<unknown>
    /** Chooses the folder these go to. */
    move(entries: readonly Entry[]): void
  }
}
export type Actions = ReturnType<typeof createActions>

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** The last part of a path of either system. */
const lastOf = (path: string) => path.split(/[/\\]/).filter(Boolean).pop() ?? path

export function createActions({ session, key, asking }: ActionsOptions) {
  const { host, store } = session

  const editable = () => {
    const c = key() === null ? null : store.collectionOf(key()!)
    return !!c && !c.missing && canEdit(c)
  }

  async function adding(what: (to: string) => Promise<unknown> | undefined) {
    const to = key()
    if (to === null || !editable()) return
    try {
      await what(to)
    } catch (e) {
      host.toast({ title: strings.addFailed, body: messageOf(e), kind: 'error' })
    }
  }
  const add = async (files: readonly UploadFile[], folder: string | null) => { if (files.length) await adding(to => asking?.add(to, folder, files)) }
  const unpack = (entry: Entry) => adding(to => asking?.unpack(to, entry))
  /** Whether files can be taken out of it, into the collection. */
  const unpacks = (entry: Entry) => !!asking && entry.kind === 'file' && isPackage(entry.name) && editable()

  async function pick(what: 'files' | 'folder', folder: string | null) {
    if (editable()) await add(await host.pick(what), folder)
  }

  async function save(entries: readonly Entry[], place: SavePlace) {
    const at = key()
    const source = at === null ? null : store.sourceOf(at)
    const collection = at === null ? null : store.collectionOf(at)
    const files = at === null ? [] : store.filesOf(at, entries)
    if (!source || !collection || !files.length || session.saving.value) return
    const abort = new AbortController()
    const what = entries.length === 1 ? entries[0]!.name : strings.files(files.filter(f => !f.metaOf).length)
    let shown = 0
    try {
      const dir = await host.save(source, collection, files, place, {
        signal: abort.signal,
        progress(done, total) {
          // A few times a second is enough to look at.
          const now = Date.now()
          if (now - shown < 100 && done < total) return
          shown = now
          session.saving.value = { what, done, total, cancel: () => abort.abort() }
        },
      })
      if (dir === null) return
      const show = session.showSaved?.(dir)
      host.toast({ title: strings.savedTo(lastOf(dir)), kind: 'success', ...(show ? { action: { label: strings.show, run: show } } : {}) })
    } catch (e) {
      if (!(e instanceof SourceError && e.kind === 'cancelled')) host.toast({ title: strings.saveFailed, body: messageOf(e), kind: 'error' })
    } finally {
      session.saving.value = null
    }
  }

  const saveRows = (entries: readonly Entry[]): PluginMenuRow[] =>
    host.savePlaces().map(p => ({ label: p.label, icon: p.icon, disabled: !!session.saving.value, onSelect: () => void save(entries, p) }))
  /** Straight away where there is only one place. */
  function saveFrom(at: HTMLElement, entries: readonly Entry[]) {
    const places = host.savePlaces()
    if (places.length === 1) void save(entries, places[0]!)
    else void host.menu(at, saveRows(entries))
  }

  async function newFolder(parent: string | null): Promise<Entry | null> {
    const to = key()
    if (to === null || !editable()) return null
    const name = await host.prompt({ title: strings.newFolder, placeholder: strings.newFolderPlaceholder, confirmLabel: strings.newFolder })
    return name?.trim() ? store.createFolder(to, parent, name.trim()) : null
  }

  async function rename(entry: Entry) {
    const to = key()
    if (to === null || !editable()) return
    const name = await host.prompt({ title: strings.rename, value: entry.name, confirmLabel: strings.rename })
    if (name?.trim()) await store.rename(to, entry.id, name.trim())
  }

  async function remove(ids: readonly string[]): Promise<boolean> {
    const from = key()
    return from !== null && ids.length > 0 && editable() ? store.remove(from, ids) : false
  }

  async function reveal(entry: Entry | null) {
    const collection = key() === null ? null : store.collectionOf(key()!)
    if (!collection) return
    try {
      await host.reveal?.(collection, entry)
    } catch (e) {
      host.toast({ title: strings.revealFailed, body: messageOf(e), kind: 'error' })
    }
  }

  async function copyName(entry: Entry) {
    try {
      await navigator.clipboard.writeText(entry.name)
      host.toast({ title: strings.copied, kind: 'success' })
    } catch (e) {
      host.log('Copying a name', e)
    }
  }

  function openTab(entry: Entry) {
    if (entry.kind === 'file' && key() !== null) session.openTab?.({ collection: key(), file: entry.id, own: true }, entry.name)
  }

  /** The menu of one entry or of several. */
  function rows(entries: readonly Entry[], on: { open?: (entry: Entry) => void; rename: (entry: Entry) => void; removed?: () => void }): PluginMenuRow[] {
    const one = entries.length === 1 ? entries[0]! : null
    const collection = key() === null ? null : store.collectionOf(key()!)
    if (!entries.length || !collection) return []
    const out: PluginMenuRow[] = []
    const { open } = on
    if (one && open) out.push({ label: strings.open, icon: one.kind === 'folder' ? 'folder-open' : 'maximize-2', kbd: 'Enter', onSelect: () => open(one) })
    if (one?.kind === 'file' && session.openTab) out.push({ label: strings.openTab, icon: 'app-window', onSelect: () => openTab(one) })
    if (one && unpacks(one)) out.push({ label: unity.importFrom, icon: 'package-open', onSelect: () => void unpack(one) })
    out.push(...saveRows(entries).map((r, i) => ({ ...r, divider: i === 0 && out.length > 0 })))
    if (one && editable()) out.push({ label: strings.rename, icon: 'pencil', kbd: 'F2', divider: true, onSelect: () => on.rename(one) })
    if (asking && editable()) out.push({ label: strings.moveTo, icon: 'folder-output', divider: !one, onSelect: () => asking.move(entries) })
    if (one) out.push({ label: strings.copyName, icon: 'copy', divider: !editable(), onSelect: () => void copyName(one) })
    if (one && host.reveal && collection.place === 'local') out.push({ label: strings.reveal, icon: 'folder-search', onSelect: () => void reveal(one) })
    if (editable()) {
      out.push({
        label: strings.delete, icon: 'trash-2', kbd: 'Delete', danger: true, divider: true,
        onSelect: () => { on.removed?.(); void remove(entries.map(e => e.id)) },
      })
    }
    return out
  }

  /** Whether the button of `saveFrom` opens a menu. */
  const savesTo = () => (host.savePlaces().length > 1 ? 'menu' as const : undefined)

  return { editable, add, pick, savesTo, unpack, unpacks, save, saveRows, saveFrom, newFolder, rename, remove, reveal, copyName, openTab, rows }
}
