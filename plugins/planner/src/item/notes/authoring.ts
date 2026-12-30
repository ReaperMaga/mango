import type { Editor } from '@tiptap/core'
import type { Planner } from '../../context.ts'
import type { Collection, Item } from '../../model.ts'
import { attachment, downloadFile, fileInfo } from '../../attachments.ts'
import { canContain, hrefFor, nodeName, pageLink, reference } from '../../workspace.ts'
import { askCollection } from '../../shell/dialogs.ts'
import { strings } from '../strings.ts'
import { openable } from './links.ts'
import type { BlockKind } from './blocks.ts'

export function mentions(planner: Planner, collection: Collection | undefined, query: string): BlockKind[] {
  const { store } = planner
  const q = query.trim().toLowerCase()
  const matches = (s: string) => s.toLowerCase().includes(q)
  const options: BlockKind[] = []
  function add(label: string, icon: string, href?: string, hint = '') {
    if (matches(label) && options.length < 60) options.push({ id: 'reference', label, icon, href, hint })
  }
  for (const n of store.workspace.value) add(nodeName(n), n.icon, hrefFor(n))
  const people = new Map((collection ? store.people(collection.id)?.all ?? [] : []).map(p => [p.id, p.name]))
  if (collection && store.placeOf(collection.id) === 'local') {
    for (const c of store.collections.value) if (store.placeOf(c.id) === 'local') {
      for (const prop of c.properties) if (prop.type === 'person') {
        for (const [id, name] of Object.entries(prop.people)) people.set(id, name)
      }
    }
  }
  for (const [id, name] of people) add('@' + name, 'user-round', 'planner:person/' + id, strings.person)
  for (const n of store.collections.value) {
    if (options.length >= 60) break
    for (const r of store.items(n.id).items) if (r.title) add(r.title, 'file-text', hrefFor(n, false, r.id), nodeName(n))
  }
  return options
}

export function linkText(editor: Editor, label: string, href?: string) {
  const marks = href ? [{ type: 'link', attrs: { href } }] : []
  editor.chain().focus().insertContent([{ type: 'text', text: label, marks }, { type: 'text', text: ' ', marks: [] }]).run()
}

export function openReference(planner: Planner, href: string) {
  const { mango, store } = planner
  const ref = reference(href)
  if (ref) {
    const node = store.workspace.value.find(c => c.id === ref.id)
    if (!node) return mango.ui.toast({ title: strings.pageUnavailable })
    planner.go({ collectionId: node.id, itemId: ref.kind === 'page' ? ref.detail : undefined, viewId: ref.kind === 'database' ? ref.detail : undefined })
    return
  }
  const file = fileInfo(href)
  if (file) return downloadFile(file)
  if (href.startsWith('planner:file/')) {
    try {
      const path = decodeURIComponent(href.slice('planner:file/'.length))
      const root = store.projectPath.value
      if (!root || /[\\:\x00-\x1f]/.test(path) || path.split(/[\\/]/).some(s => !s || s === '..' || s === '.')) throw Error()
      mango.workspace.openFile(root.replace(/[\\/]+$/, '') + '/' + path)
    } catch { mango.ui.toast({ title: strings.fileUnavailable }) }
    return
  }
  if (href.startsWith('planner:person/')) {
    const id = href.slice('planner:person/'.length)
    const rows = store.collections.value.filter(c => c.properties.some(p => p.type === 'person' &&
      Object.hasOwn(p.people, id))).map(c => ({ label: nodeName(c), icon: c.icon, onSelect: () => planner.go({ collectionId: c.id }) }))
    const name = store.workspace.value.map(c => store.people(c.id)?.all.find(p => p.id === id)?.name).find(Boolean)
    if (!rows.length) mango.ui.toast({ title: name || strings.personUnlinked })
    else void mango.ui.contextMenu({ x: window.innerWidth / 2, y: window.innerHeight / 2 }, rows)
    return
  }
  const url = openable(href)
  if (url) mango.workspace.openBrowser(url)
}

/** Project links are relative so a shared page does not contain this computer's home path. */
export async function projectLink(planner: Planner, editor: Editor) {
  const { mango, store } = planner
  const root = store.projectPath.value
  if (!root) return mango.ui.toast({ title: strings.projectFirst })
  try {
    const [file] = await mango.files.pick({ from: root, title: strings.projectFile })
    if (!file || editor.isDestroyed || !editor.isEditable) return
    const prefix = root.replace(/\\/g, '/').replace(/\/?$/, '/')
    const path = file.replace(/\\/g, '/')
    if (!path.startsWith(prefix) || root !== store.projectPath.value) return mango.ui.toast({ title: strings.projectOutside })
    const relative = path.slice(prefix.length)
    linkText(editor, relative, 'planner:file/' + encodeURIComponent(relative))
  } catch (e) { mango.ui.toast({ title: strings.projectFailed, body: String(e), kind: 'error' }) }
}

/** The document limit applies to the whole item, including all its other properties. */
export function addFile(planner: Planner, editor: Editor, item: Item) {
  const picker = document.createElement('input')
  picker.type = 'file'
  picker.onchange = async () => {
    const file = picker.files?.[0]
    if (!file) return
    const warn = () => planner.mango.ui.toast({ title: strings.attachTooBig, kind: 'error' })
    if (file.size > 700_000) return warn()
    try {
      const encoded = attachment(file.name, new Uint8Array(await file.arrayBuffer()))
      const info = fileInfo(encoded)
      if (!info || new Blob([JSON.stringify(planner.store.item(item.collectionId, item.id)), encoded]).size > 1_000_000) return warn()
      if (editor.isDestroyed || !editor.isEditable) return
      if (info.preview) editor.chain().focus().insertContent({ type: 'image', attrs: { src: info.preview, alt: info.name } }).run()
      else linkText(editor, info.name, encoded)
    } catch { planner.mango.ui.toast({ title: strings.attachFailed, kind: 'error' }) }
  }
  picker.click()
}

export async function embed(planner: Planner, editor: Editor) {
  const database = await askCollection(planner)
  if (!database || editor.isDestroyed || !editor.isEditable) return
  editor.chain().focus().insertContent({ type: 'plannerDatabase', attrs: {
    id: database.id, label: nodeName(database), viewId: planner.store.lastView(database.id) ?? database.views[0]?.id,
  } }).run()
}

/** Link a selected decision or paragraph back to the exact page it came from. */
export async function makeTask(planner: Planner, node: Collection, item: Item, title: string) {
  const { store, mango } = planner
  const target = await askCollection(planner)
  if (!target) return
  const same = store.placeOf(node.id) === store.placeOf(target.id)
  if (!same && !await mango.ui.confirm({ title: strings.copyOut, body: strings.copyOutBody(nodeName(target)), confirmLabel: strings.copyOutConfirm })) return
  const row = await store.createItem(target.id, {
    title: title.trim().replace(/\s+/g, ' '),
    body: strings.taskFrom(pageLink(node, canContain(node) ? undefined : item.id)),
  })
  if (!row) return
  mango.ui.toast({ title: strings.addedTo(nodeName(target)), action: {
    label: strings.open, run: () => planner.go({ collectionId: target.id, itemId: row.id }),
  } })
}
