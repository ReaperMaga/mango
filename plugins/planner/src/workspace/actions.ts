import { computed, ref, shallowRef } from 'vue'
import type { Planner } from '../context.ts'
import type { PluginMenuRow } from '../host.ts'
import type { Collection, Scope } from '../model.ts'
import { editCollection, moveTo } from '../shell/collectionMenu.ts'
import { askNewCollection } from '../shell/dialogs.ts'
import { scopeOf } from '../shell/repository.ts'
import { shell } from '../shell/strings.ts'
import { strings as main } from '../strings.ts'
import { canContain, isImage, kindOfNode, nodeName, treeOf } from '../workspace.ts'
import { strings } from './strings.ts'

export const starKey = 'workspaceStars'
type At = HTMLElement | { x: number; y: number }

export function useWorkspaceActions(planner: Planner) {
  const { mango, store } = planner
  const tree = computed(() => treeOf(store.workspace.value))
  const saved = mango.storage.get<unknown>(starKey)
  const favorite = ref(new Set<string>(Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []))
  const icon = shallowRef<{ id: string; at: At }>()
  const moving = ref<string>()
  const trash = ref(false)

  function star(id: string) {
    const set = favorite.value
    if (set.has(id)) set.delete(id)
    else set.add(id)
    mango.storage.set(starKey, [...set])
  }

  async function create(kind: 'folder' | 'page' | 'database', parentId?: string, scope?: Scope) {
    const name = kind === 'folder' ? await mango.ui.prompt({ title: strings.newFolder, placeholder: strings.folderName }) : ''
    if (name == null || (kind === 'folder' && !name.trim())) return
    const node = kind === 'database'
      ? await askNewCollection(planner, parentId)
      : store.createCollection({ name, workspace: { kind, parentId }, scope: scope ?? scopeOf(planner, 'project') })
    if (node) planner.go({ collectionId: node.id })
  }

  function newRows(parentId?: string): PluginMenuRow[] {
    const actions: PluginMenuRow[] = [
      { label: strings.newPage, icon: 'file-plus-2', onSelect: () => void create('page', parentId) },
      { label: strings.newDatabase, icon: 'table-2', onSelect: () => void create('database', parentId) },
      { label: strings.newFolder, icon: 'folder-plus', onSelect: () => void create('folder', parentId) },
    ]
    if (planner.aiEnabled?.value) actions.push({ label: strings.createWithAi, icon: 'sparkles', onSelect: () => planner.ask?.({ kind: 'new', folderId: parentId }) })
    // Inside a folder or a page they live where that does.
    if (!parentId && store.places.value.length > 1) store.places.value.forEach((p, i) => actions.push({
      label: p.label, group: i ? undefined : shell.newOnes, checked: p.id === store.newPlace.value,
      disabled: p.status.readonly && !p.status.state, onSelect: () => store.chooseNewPlace(p.id),
    }))
    return actions
  }

  function chooseIcon(id: string, at: At) { icon.value = { id, at } }
  function changeIcon(name: string) {
    if (icon.value) store.updateCollection(icon.value.id, { icon: name })
    icon.value = undefined
  }

  function chooseCover(node: Collection, at: At) {
    const has = node.workspace?.cover
    const presets = ['sunset', 'dusk'] as const
    const rows: PluginMenuRow[] = presets.map(id => ({
      label: strings.covers[id], icon: id === 'dusk' ? 'moon' : 'sun', checked: has === id, onSelect: () => store.setCover(node.id, id),
    }))
    rows.push({ label: strings.chooseImage, icon: 'image-plus', onSelect: () => uploadCover(node) })
    if (has) rows.push({ label: strings.removeCover, icon: 'image-off', onSelect: () => store.setCover(node.id) })
    void mango.ui.contextMenu(at, rows)
  }

  function uploadCover(node: Collection) {
    const file = document.createElement('input')
    file.type = 'file'
    file.accept = 'image/png,image/jpeg,image/webp,image/gif'
    file.onchange = async () => {
      const image = file.files?.[0]
      if (!image) return
      const url = URL.createObjectURL(image)
      try {
        const img = new Image()
        img.src = url
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = 1600
        canvas.height = 300
        const scale = Math.max(canvas.width / img.width, canvas.height / img.height)
        const w = img.width * scale
        const h = img.height * scale
        canvas.getContext('2d')!.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
        const src = canvas.toDataURL('image/jpeg', 0.85)
        if (!isImage(src)) throw Error('cover too large')
        if (store.collection(node.id)) store.setCover(node.id, src)
      } catch {
        mango.ui.toast({ title: strings.badImage, kind: 'error' })
      } finally { URL.revokeObjectURL(url) }
    }
    file.click()
  }

  async function rename(node: Collection) {
    const name = (await mango.ui.prompt({ title: strings.renameTitle[kindOfNode(node)], value: node.name }))?.trim()
    if (name) store.updateCollection(node.id, { name })
  }

  function options(node: Collection, at: At, additional: PluginMenuRow[] = []) {
    const kind = kindOfNode(node)
    const locked = store.statusOf(node.id).readonly
    const starred = favorite.value.has(node.id)
    const rows: PluginMenuRow[] = []
    if (!locked && canContain(node)) rows.push(...newRows(node.id))
    if (planner.aiEnabled?.value) rows.push({
      label: strings.askAi, icon: 'sparkles', onSelect: () => planner.ask?.({ kind, collectionId: node.id }),
    })
    rows.push(...additional, {
      label: starred ? strings.unstar : strings.star, icon: 'star', divider: rows.length > 0, onSelect: () => star(node.id),
    })
    if (!locked) {
      rows.push(
        { label: strings.rename, icon: 'pencil', onSelect: () => void rename(node) },
        { label: strings.changeIcon, icon: 'shapes', onSelect: () => chooseIcon(node.id, at) },
        { label: strings.move, icon: 'folder-input', onSelect: () => { moving.value = node.id } },
      )
      if (kind === 'page') rows.push({ label: node.workspace?.cover ? strings.changeCover : strings.addCover, icon: 'image', onSelect: () => chooseCover(node, at) })
      if (kind === 'database') rows.push({ label: strings.databaseSettings, icon: 'settings-2', onSelect: () => void editCollection(planner, node) })
      rows.push({
        label: shell.duplicate, icon: 'copy-plus', onSelect: () => {
          void store.duplicateBranch(node.id).then(copy => { if (copy) planner.go({ collectionId: copy.id }) })
        },
      })
      const root = !tree.value.parent.has(node.id)
      // Changing scope on a parent would strand its children, so only offer it at a root leaf.
      if (root && !store.allCollections.value.some(c => c.workspace?.parentId === node.id)) {
        const global = node.scope.kind === 'everywhere'
        rows.push({ label: global ? strings.onlyThisProject : strings.everyProject, icon: 'globe',
          onSelect: () => store.updateCollection(node.id, { scope: scopeOf(planner, global ? 'project' : 'everywhere') }) })
      }
      // Everything inside moves along. A child follows its parent, so it is offered at the root.
      if (root) for (const place of store.places.value) if (place.id !== store.placeOf(node.id)) rows.push({
        label: strings.moveToPlace(place.label), icon: 'arrow-right-left', disabled: !place.status.online || place.status.readonly,
        onSelect: () => void moveTo(planner, node, place.id, place.label),
      })
      if (kind !== 'database') rows.push(
        { label: main.undo, icon: 'undo-2', divider: true, disabled: !store.canUndo.value, onSelect: () => store.undo() },
        { label: main.redo, icon: 'redo-2', disabled: !store.canRedo.value, onSelect: () => store.redo() },
      )
      rows.push({ label: strings.toTrash, icon: 'trash-2', divider: true, danger: true, onSelect: () => { store.trashNode(node.id, true) } })
    }
    void mango.ui.contextMenu(at, rows)
  }

  async function remove(node: Collection) {
    const children = store.allCollections.value.filter(c => c.workspace?.parentId === node.id)
    if (children.length) return mango.ui.toast({ title: strings.restoreFirst })
    if (await mango.ui.confirm({ title: strings.deleteTitle(nodeName(node)), body: strings.deleteBody, danger: true, confirmLabel: shell.deleteLabel })) {
      await store.deleteCollection(node.id)
    }
  }

  return { tree, favorite, icon, star, options, newRows, changeIcon, chooseIcon, chooseCover, moving, trash, create, remove }
}

export type WorkspaceActions = ReturnType<typeof useWorkspaceActions>
