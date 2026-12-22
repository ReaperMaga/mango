<script setup lang="ts">
import {
  ChevronsDownUp, Copy, CopyPlus, Ellipsis, ExternalLink, FileDiff, FilePlus, FileText, FileX, Folder, FolderPlus, FolderSearch, FolderX,
  Globe, LocateFixed, Pencil, RefreshCw, SquareTerminal, Trash2, Undo2,
} from 'lucide-vue-next'
import { companionSuffixes, fileFilters, fileLook, hiddenRule, type FileLook } from '~/plugin-host/fileHooks'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useFiles } from '~/stores/files'
import { useGit } from '~/stores/git'
import { useBrowser } from '~/stores/browser'
import { isBrowserFile } from '~/utils/fileIcons'
import { canOpenInSystem, isArtwork, openerFor } from '~/utils/fileOpeners'
import { parseFileTab } from '~/utils/fileTabs'
import { parseEnvPath } from '~/utils/envPath'
import { sepOf, withTrailingSep } from '~/utils/paths'
import { copyText } from '~/utils/clipboard'
import { nameOf, parentOf } from '~/utils/fileOps'
import { fileManager, useFileActions, type NameEdit } from '~/composables/useFileActions'
import { companionChange, excludedPathsOf, layoutTree, siblingLookup, type FilesView, type TreeEntry, type TreeNote } from '~/utils/fileTree'
import type { MenuItem } from '~/types/ui'
import { pluginMenuItems } from '~/plugin-host/menus'
import { markFolders } from '~/utils/filesSync'
import { offsetsOf, piecesOf, scrollToOffset, windowByOffsets } from '~/utils/treeWindow'
import { dragJustEnded, pressFile } from '~/composables/useTabDrag'
import { useFileFind } from '~/composables/useFileFind'
import { treeLines } from '~/utils/treeLines'
import type { FoundFile } from '~/components/files/FilesFound.vue'

/**
 * The Files tool window on the right: the active project's folders as a tree,
 * read as it opens (each folder with the next level ahead, see stores/files.ts).
 * A file the pointer rests on, or the keyboard moves to, is read ahead so it opens at once. A click opens a file in the main
 * pane (in the preview tab when Settings > Editor has preview tabs on), a double-click (or Enter) keeps its tab. A file
 * dragged onto the tab strip or a pane opens in a tab of its own there (composables/useTabDrag.ts). A changed
 * file says so at its row's end; the search and "changed files only" show a plain list instead of the tree. A right-click (or F2, Delete)
 * creates, renames and deletes (composables/useFileActions.ts). View options (what shows, in
 * which order) are prefs; what a row is, is worked out in utils/fileTree.ts. A long tree (a Unity
 * project's folders list thousands of entries) is drawn a window at a time (utils/treeWindow.ts).
 */

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const files = useFiles()
const git = useGit()

/** The working copy in view: the active chat's worktree, or the project. */
const path = computed(() => threads.workdir ?? ws.activeProjectPath)

const tree = computed(() => files.tree(path.value))

watch(path, (p) => { if (p) files.ensureTree(p) }, { immediate: true })

/* ---------- git decoration ---------- */

type Kind = 'modified' | 'added' | 'untracked' | 'conflict'
const kindWord = (kind: Kind) => t(`files.kind.${kind}`)
/** The word at a changed file's row end, and its colour. */
const markOf = (kind: Kind) => ({
  word: t(kind === 'conflict' ? 'files.mark.conflict' : kind === 'modified' ? 'files.mark.edited' : 'files.mark.new'),
  tone: kind === 'conflict' ? 'is-wait' : kind === 'modified' ? 'is-run' : 'is-done',
})
const RANK: Record<Kind, number> = { modified: 1, added: 2, untracked: 2, conflict: 3 }

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
const rankOf = (kind: Kind) => RANK[kind]

/** Changed files by path relative to the project, and folders that hold changes. */
const decorations = computed(() => {
  const fileKinds = new Map<string, Kind>()
  const dirKinds = new Map<string, Kind>()
  const status = git.status(path.value)
  if (!status?.isRepo || !status.root || !path.value) return { fileKinds, dirKinds }
  // A remote project's git root is a folder inside its instance: compare the folders there.
  const folder = (p: string) => norm(parseEnvPath(p)?.dir ?? p)
  const root = folder(status.root)
  const project = folder(path.value)
  // The project may be a folder inside the repository.
  const prefix = project === root ? '' : project.startsWith(`${root}/`) ? `${project.slice(root.length + 1)}/` : null
  if (prefix === null) return { fileKinds, dirKinds }
  for (const f of status.files) {
    if (!f.path.startsWith(prefix)) continue
    const code = f.worktree ?? f.index
    if (code === 'D') continue // not on disk, so not in the tree
    const kind: Kind = f.conflicted ? 'conflict' : code === '?' ? 'untracked' : f.index === 'A' ? 'added' : 'modified'
    const rel = f.path.endsWith('/') ? f.path.slice(prefix.length).replace(/\/+$/, '') : f.path.slice(prefix.length)
    fileKinds.set(rel, kind)
    // Up the folders only as far as one that holds as much already: tens of thousands of files on Unity.
    markFolders(dirKinds, rel, kind, rankOf)
  }
  return { fileKinds, dirKinds }
})

/* ---------- visible rows ---------- */

/** `via`: the hidden companion whose change the row shows. */
type EntryRow = TreeEntry & { kind: Kind | null, via: string | null }
/** The field a name is typed in: in place of the row being renamed, or first inside the folder it is for. */
interface NameRow { type: 'name'; key: string; depth: number; edit: NameEdit; initial: string; prefix: string }
type Row = EntryRow | TreeNote | NameRow

const actions = useFileActions(path, focusPath)
const editing = actions.edit

/** The project's own exclusions; a worktree of it has the same ones. */
const marks = computed(() => excludedPathsOf(ws.activeProjectPath ? ws.projectPrefs[ws.activeProjectPath]?.excluded : null))

/* Apart from the git marks, so a status change does not sort the tree again. */
const layout = computed(() => {
  const now = tree.value
  if (!now) return null
  const hidden = path.value ? hiddenRule(path.value, ws.filesView.shown) : null
  return layoutTree({ dirs: now.dirs, expanded: now.expanded, view: ws.filesView, marks: marks.value, keep: now.revealed?.file ?? null, hidden })
})

/* Apart from the git marks too: plugins are asked once per row, not on every status refresh. */
const looks = computed(() => {
  const out = new Map<string, FileLook>()
  const project = path.value
  if (!project || !tree.value || !layout.value) return out
  const siblings = siblingLookup(tree.value.dirs)
  for (const r of layout.value.rows) {
    if (r.type !== 'entry') continue
    const { path: rel, name, isDir } = r.entry
    out.set(r.key, fileLook({ projectPath: project, path: rel, name, isDir, open: r.open, hasSibling: siblings(parentOf(rel)) }))
  }
  return out
})
watch(layout, (l) => {
  if (!l || !path.value) return
  files.treeOf(path.value).chained = l.chained
  for (const dir of l.unread) void files.loadDir(path.value, dir)
}, { immediate: true })

const rows = computed<Row[]>(() => {
  const { fileKinds, dirKinds } = decorations.value
  const all = layout.value?.rows ?? []
  const visible = new Set(all.flatMap(r => (r.type === 'entry' ? r.chain : [])))
  const out: Row[] = all.map((r) => {
    if (r.type === 'note') return r
    let kind = (r.entry.isDir ? dirKinds.get(r.key) : fileKinds.get(r.key)) ?? null
    let via: string | null = null
    if (path.value && fileKinds.size) {
      for (const rel of r.chain) {
        const change = companionChange(kind, rel, companionSuffixes(path.value, rel, r.entry.isDir), fileKinds, visible)
        if (change) {
          kind = change.kind
          via = change.suffix
        }
      }
    }
    return { ...r, kind, via }
  })
  const e = editing.value
  if (!e) return out
  const key = `name:${e.id}`
  if (e.mode === 'rename') {
    const at = out.findIndex(r => r.type === 'entry' && r.entry.path === e.path)
    const row = out[at] as EntryRow | undefined
    if (!row) return out
    const initial = nameOf(e.path)
    out[at] = { type: 'name', key, depth: row.depth, edit: e, initial, prefix: row.label.slice(0, row.label.length - initial.length) }
    return out
  }
  // An empty folder's note makes room for the name that will fill it.
  const list = out.filter(r => !(r.type === 'note' && (r.key === `empty:${e.dir}` || r.key === `hidden:${e.dir}`)))
  const at = e.dir ? list.findIndex(r => r.type === 'entry' && r.chain.includes(e.dir)) : -1
  if (e.dir && at < 0) return list
  list.splice(at + 1, 0, { type: 'name', key, depth: e.dir ? list[at]!.depth + 1 : 0, edit: e, initial: '', prefix: '' })
  return list
})
/* The entry being renamed (or the folder being filled) left the tree: nothing to name. */
watch(rows, (all) => {
  const e = editing.value
  if (e && !e.busy && e.mode === 'rename' && !all.some(r => r.type === 'name')) editing.value = null
})

/** The tree lines of each row, by its key. */
const lines = computed(() => {
  const all = treeLines(rows.value.map(r => r.depth))
  return new Map(rows.value.map((r, i) => [r.key, all[i]!]))
})

const top = computed(() => tree.value?.dirs[''] ?? null)

/* ---------- finding a file, and the changed ones alone ---------- */

const find = useFileFind(path, e => marks.value.includes(e.path) || (!!path.value && hiddenRule(path.value, ws.filesView.shown)?.(e, () => false) === true))
const field = ref<{ focus: () => void } | null>(null)
const found = ref<{ focusFirst: () => void } | null>(null)
const changedOnly = ref(false)
watch(path, () => (changedOnly.value = false))
/** The list shown instead of the tree; null: the tree. */
const listed = computed<FoundFile[] | null>(() => {
  const kinds = decorations.value.fileKinds
  const row = (p: string): FoundFile => { const kind = kinds.get(p); return { path: p, ...(kind ? markOf(kind) : { word: null, tone: '' }) } }
  const words = find.query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (changedOnly.value) return [...kinds.keys()].filter(p => words.every(w => p.toLowerCase().includes(w))).sort().map(row)
  return words.length ? find.results.value.map(row) : null
})
/** A file of that list as the tree would have it, for what a row can do. */
const asRow = (p: string): EntryRow => entryRows.value.find(r => r.key === p)
  ?? { type: 'entry', key: p, entry: { name: nameOf(p), path: p, isDir: false, ignored: false }, label: nameOf(p), chain: [p], depth: 0, open: false, excluded: false, marked: false, parent: '', kind: decorations.value.fileKinds.get(p) ?? null, via: null }
/* A name is typed in the tree: show it there. */
watch(editing, (e) => {
  if (!e || !listed.value) return
  find.query.value = ''
  changedOnly.value = false
  if (path.value && e.mode === 'rename') void files.reveal(path.value, e.path)
})

/** Files shown in a pane right now, to mark their rows. */
const shownFiles = computed(() => new Set(threads.panes.map(p => parseFileTab(p.threadId)).filter(p => p && p.projectPath === path.value).map(p => p!.file)))
const currentFile = computed(() => {
  const p = parseFileTab(threads.activePane.threadId)
  return p && p.projectPath === path.value ? p.file : null
})

/* ---------- actions ---------- */

function expand(row: EntryRow, open: boolean) {
  if (!path.value) return
  for (const dir of row.chain) files.toggleDir(path.value, dir, open)
}
// Give a double-click on artwork time to open the system app without also leaving a tab behind.
let previewTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(previewTimer))
function activate(row: Row, pin: boolean) {
  clearTimeout(previewTimer)
  if (dragJustEnded()) return // the click that ends a drag is not a click
  if (row.type !== 'entry' || !path.value || files.isDeleting(path.value, row.entry.path)) return
  select(row.key)
  if (row.entry.isDir) expand(row, !row.open)
  else if (!pin && isArtwork(row.entry.path) && !parseEnvPath(path.value) && openerFor(ws.fileOpeners, row.entry.path) === 'system') {
    const project = path.value
    previewTimer = setTimeout(() => {
      if (path.value === project && tree.value?.selected === row.key && !files.isDeleting(project, row.entry.path)) {
        void files.openFile(project, row.entry.path)
      }
    }, 300)
  } else void files.openFile(path.value, row.entry.path, pin)
}

/** Press on a file's row: dragged out to the tab strip or a pane, it opens there. */
function onRowPress(e: PointerEvent, row: EntryRow) {
  if (row.entry.isDir || !path.value || files.isDeleting(path.value, row.entry.path)) return
  pressFile(e, path.value, row.entry.path)
}

function select(p: string) {
  if (path.value) files.treeOf(path.value).selected = p
}

/* ---------- reading a file ahead of the click ---------- */

/** How long the pointer rests on a file (or the keyboard stays on it) before it is read ahead. */
const PRELOAD_DELAY = 200
let preloadTimer: ReturnType<typeof setTimeout> | undefined

function preloadSoon(row: Row) {
  clearTimeout(preloadTimer)
  if (row.type !== 'entry' || row.entry.isDir || !path.value) return
  const [at, file] = [path.value, row.entry.path]
  preloadTimer = setTimeout(() => files.preload(at, file), PRELOAD_DELAY)
}
function preloadCancel() {
  clearTimeout(preloadTimer)
}
onBeforeUnmount(preloadCancel)

const spun = ref(false)
async function manualRefresh() {
  if (!path.value) return
  spun.value = true
  await Promise.all([files.refresh(path.value), git.refresh(path.value).catch(() => {})])
  spun.value = false
}

/* ---------- keyboard: a tree with one tab stop ---------- */

const list = ref<HTMLElement | null>(null)
const entryRows = computed(() => rows.value.filter((r): r is EntryRow => r.type === 'entry'))
/** The row that takes Tab focus: the selected one, else the first. */
const focusKey = computed(() => {
  const sel = tree.value?.selected
  return entryRows.value.some(r => r.key === sel) ? sel : entryRows.value[0]?.key ?? null
})

function focusRow(key: string) {
  select(key)
  const row = entryRows.value.find(r => r.key === key)
  if (row) preloadSoon(row)
  bringIntoView(key)
  nextTick(() => list.value?.querySelector<HTMLElement>(`[data-path="${CSS.escape(key)}"]`)?.focus())
}

/* ---------- long trees: drawn a window at a time ---------- */

/** A tree longer than this has only the rows in view (and a few either side) in the DOM. */
const WINDOW_FROM = 200
/** A row's height. The name field's is measured: an error under it makes it taller. */
const ROW_H = 28
const nameH = ref(ROW_H)
/** A row not drawn keeps its room as a gap. */
interface GapRow { type: 'gap'; key: string; height: number }

const windowed = computed(() => rows.value.length > WINDOW_FROM)
/** Where each row starts in the list (and where it ends), when windowed. */
const tops = computed(() => {
  const all = rows.value
  if (!windowed.value) return []
  const nameHeight = nameH.value
  return offsetsOf(all.length, i => (all[i]!.type === 'name' ? nameHeight : ROW_H))
})

/** The row with the keyboard focus (it can differ from the selected one). */
const focused = ref<string | null>(null)
function onFocusIn(e: FocusEvent) {
  focused.value = (e.target as HTMLElement).closest<HTMLElement>('[data-path]')?.dataset.path ?? null
}
function onFocusOut(e: FocusEvent) {
  if (!list.value?.contains(e.relatedTarget as Node | null)) focused.value = null
}
/** Drawn wherever they are: the tab stop, the focused row and the name being typed, so scrolling away keeps them. */
const pinned = computed(() => {
  if (!windowed.value) return []
  const keep = new Set([focusKey.value, focused.value].filter(Boolean))
  const out: number[] = []
  rows.value.forEach((r, i) => { if (r.type === 'name' || (r.type === 'entry' && keep.has(r.key))) out.push(i) })
  return out
})

/** Where the scroller is; read from the DOM, written only when changed. */
const view = reactive({ scrollTop: 0, height: 0, listTop: 0 })
function measure() {
  const el = list.value
  if (!el) return
  const set = (key: keyof typeof view, value: number) => { if (view[key] !== value) view[key] = value }
  set('scrollTop', el.scrollTop)
  set('height', el.clientHeight)
  set('listTop', Number.parseFloat(getComputedStyle(el).paddingTop) || 0)
}
let frame = 0
function onScroll() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure() })
}
let resized: ResizeObserver | undefined
watch(list, (el) => {
  resized?.disconnect()
  if (!el) return
  measure()
  ;(resized ??= new ResizeObserver(() => measure())).observe(el)
}, { flush: 'post' })
/* The name field's height, while there is one (an error under it makes it taller). */
onUpdated(() => {
  if (!editing.value || !windowed.value) return
  const h = list.value?.querySelector<HTMLElement>('.fnr')?.offsetHeight
  if (h && h !== nameH.value) nameH.value = h
})
onBeforeUnmount(() => {
  resized?.disconnect()
  cancelAnimationFrame(frame)
})

const drawn = computed<(Row | GapRow)[]>(() => {
  const all = rows.value
  if (!windowed.value) return all
  const at = tops.value
  const range = windowByOffsets({ tops: at, scrollTop: view.scrollTop, viewport: view.height, listTop: view.listTop, overscan: 12 })
  return piecesOf(at, range, pinned.value).map(p => (p.type === 'gap' ? p : all[p.index]!))
})

/** Scroll a row into view by arithmetic, so it is drawn before it is focused. */
function bringIntoView(key: string) {
  const el = list.value
  if (!el || !windowed.value) return
  const index = rows.value.findIndex(r => r.key === key)
  if (index < 0) return
  const to = scrollToOffset({ tops: tops.value, index, scrollTop: el.scrollTop, viewport: el.clientHeight, listTop: view.listTop })
  if (to === null) return
  el.scrollTop = to
  measure()
}

/** Focus the row showing `rel`: its own, or the one it shares with other folders. */
function focusPath(rel: string) {
  const row = entryRows.value.find(r => r.chain.includes(rel))
  if (row) focusRow(row.key)
  else if (!rel && focusKey.value) focusRow(focusKey.value)
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

function onKey(e: KeyboardEvent) {
  const all = entryRows.value
  // The row with focus. The selected one can be another: "Select open file" moves it without the focus.
  const key = (e.target as HTMLElement).closest<HTMLElement>('[data-path]')?.dataset.path
  const i = all.findIndex(r => r.key === key)
  const row = all[i]
  if (!row || !path.value) return
  switch (e.key) {
    case 'ArrowDown': e.preventDefault(); if (all[i + 1]) focusRow(all[i + 1]!.key); break
    case 'ArrowUp': e.preventDefault(); if (i > 0) focusRow(all[i - 1]!.key); break
    case 'Home': e.preventDefault(); if (all[0]) focusRow(all[0].key); break
    case 'End': e.preventDefault(); if (all.length) focusRow(all[all.length - 1]!.key); break
    case 'ArrowRight':
      e.preventDefault()
      if (row.entry.isDir && !row.open) expand(row, true)
      else if (row.entry.isDir && all[i + 1]?.parent === row.key) focusRow(all[i + 1]!.key)
      break
    case 'ArrowLeft':
      e.preventDefault()
      if (row.entry.isDir && row.open) expand(row, false)
      else if (row.parent) focusRow(row.parent)
      break
    case 'F2': e.preventDefault(); startRename(row); break
    case 'Delete': e.preventDefault(); if (!e.repeat) askDelete(row); break
    case 'Backspace': if (isMac && e.metaKey && !e.repeat) { e.preventDefault(); askDelete(row) } break
    case 'Enter': e.preventDefault(); activate(row, true); break
    case ' ': e.preventDefault(); activate(row, false); break
  }
}

/* ---------- showing the open file ---------- */

function locate() {
  if (path.value && currentFile.value) void files.reveal(path.value, currentFile.value)
}
watch([path, currentFile, () => ws.filesView.follow], () => {
  if (ws.filesView.follow) locate()
}, { immediate: true })

/*
 * A file or folder asked for (here, with "Show in Files" or the editor's breadcrumbs) is brought into view, also when
 * the tree only now appears. A folder that shares a row with others (compact folders) selects that row.
 */
watch([() => tree.value?.revealed, list], async ([revealed, el]) => {
  if (!revealed || !el) return
  const row = entryRows.value.find(r => r.key === revealed.file) ?? entryRows.value.find(r => r.chain.includes(revealed.file))
  const key = row?.key ?? revealed.file
  if (row && key !== revealed.file && path.value) files.treeOf(path.value).selected = key
  // A long tree draws only the rows in view: scroll the row in before looking for it.
  bringIntoView(key)
  await nextTick()
  el.querySelector(`[data-path="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post', immediate: true })

/* ---------- view options ---------- */

const optionsButton = ref<{ $el: HTMLElement } | null>(null)

function setView(patch: Partial<FilesView>) {
  // Hiding is meant: a file that was only showing because it was asked for goes too.
  if (path.value && (patch.excluded === false || patch.dotfiles === false)) files.treeOf(path.value).revealed = null
  ws.setFilesView(patch)
  nextTick(() => optionsButton.value?.$el.focus())
}

function setFilterShown(id: string, shown: boolean) {
  ws.setFileFilterShown(id, shown)
  nextTick(() => optionsButton.value?.$el.focus())
}

const viewItems = computed<MenuItem[]>(() => {
  const v = ws.filesView
  const extra: MenuItem[] = (path.value ? fileFilters(path.value) : []).map((f) => {
    const on = v.shown.includes(f.fullId)
    return { label: f.label, hint: f.hint, check: 'checkbox', checked: on, onSelect: () => setFilterShown(f.fullId, !on) }
  })
  return [
    { label: t('files.menu.newFile'), icon: FilePlus, onSelect: () => actions.startNew('file', '') },
    { label: t('files.menu.newFolder'), icon: FolderPlus, onSelect: () => actions.startNew('folder', '') },
    { label: t('files.tree.selectOpen'), icon: LocateFixed, divider: true, disabled: !currentFile.value, onSelect: locate },
    { label: t('files.tree.collapse'), icon: ChevronsDownUp, disabled: !tree.value?.expanded.length, onSelect: () => { if (path.value) files.collapseAll(path.value) } },
    { label: t('common.actions.refresh'), icon: RefreshCw, onSelect: () => void manualRefresh() },
    { divider: true, group: t('files.view.show'), label: t('files.view.excluded'), hint: t('files.view.excludedHint'), check: 'checkbox', checked: v.excluded, onSelect: () => setView({ excluded: !v.excluded }) },
    { label: t('files.view.dotfiles'), check: 'checkbox', checked: v.dotfiles, onSelect: () => setView({ dotfiles: !v.dotfiles }) },
    ...extra,
    { label: t('files.view.compact'), check: 'checkbox', checked: v.compact, onSelect: () => setView({ compact: !v.compact }) },
    { divider: true, group: t('files.view.sortBy'), label: t('files.view.name'), check: 'radio', checked: v.sort === 'name', onSelect: () => setView({ sort: 'name' }) },
    { label: t('files.view.type'), check: 'radio', checked: v.sort === 'type', onSelect: () => setView({ sort: 'type' }) },
    { divider: true, label: t('files.view.foldersFirst'), check: 'checkbox', checked: v.foldersFirst, onSelect: () => setView({ foldersFirst: !v.foldersFirst }) },
    { label: t('files.view.follow'), check: 'checkbox', checked: v.follow, onSelect: () => setView({ follow: !v.follow }) },
  ]
})
/** Some files are hidden (by a view option, or a plugin's filter): said in the button's label. */
const hidesSome = computed(() => !ws.filesView.excluded || !ws.filesView.dotfiles || (!!path.value && fileFilters(path.value).some(f => !ws.filesView.shown.includes(f.fullId))))

/* ---------- a row's menu: Mango's items, then plugins' (`ui.menus` 'file') ---------- */

const rowMenu = ref<{ showAt: (x: number, y: number) => void; close: () => void } | null>(null)
/* The folder in view changed (a chat moved to its worktree): the menu's paths would mean other files. */
watch(path, () => rowMenu.value?.close())
/** The row the menu is for; null is the project folder itself. */
const menuRow = ref<EntryRow | null>(null)

function startRename(row: EntryRow) {
  if (path.value && !files.isDeleting(path.value, row.entry.path)) actions.startRename(row.entry)
}

function askDelete(row: EntryRow) {
  if (!path.value || files.isDeleting(path.value, row.entry.path)) return
  const at = entryRows.value.findIndex(r => r.key === row.key)
  actions.askDelete(row.entry, () => {
    // Unless the user is somewhere else by now, focus goes to the row that took its place.
    const active = document.activeElement
    if (active && active !== document.body && !list.value?.contains(active)) return
    const all = entryRows.value
    const next = all[Math.min(Math.max(at, 0), all.length - 1)]
    if (next) focusRow(next.key)
  }, () => { deleteFrom = row.key })
}

/* A question answered with Cancel gives the row its focus back. */
let deleteFrom: string | null = null
watch(() => ws.confirm, (ask) => {
  if (ask || !deleteFrom) return
  const key = deleteFrom
  deleteFrom = null
  nextTick(() => {
    if (entryRows.value.some(r => r.key === key)) focusRow(key)
  })
})

/** Focus goes back to the row, or to the one that took its place when it is gone. */
function keepFocus(key: string, act: () => void) {
  const at = entryRows.value.findIndex(r => r.key === key)
  act()
  nextTick(() => {
    const all = entryRows.value
    const next = all.find(r => r.key === key) ?? all[Math.min(Math.max(at, 0), all.length - 1)]
    if (next) focusRow(next.key)
  })
}

function setExcluded(rel: string, on: boolean) {
  const project = ws.activeProjectPath
  if (!project || !path.value) return
  const next = marks.value.filter(p => p !== rel)
  if (on) next.push(rel)
  files.treeOf(path.value).revealed = null
  ws.setProjectPref(project, { excluded: next.length ? next : null })
}

async function copyPath(text: string) {
  if (!(await copyText(text))) ws.notice(t('files.menu.copyFailed'), text)
}

const rowMenuItems = computed<MenuItem[]>(() => {
  const r = menuRow.value
  const project = path.value
  if (!project) return []
  // New entries and terminals go into a folder itself, or the folder a file is in.
  const dir = !r ? '' : r.entry.isDir ? r.entry.path : parentOf(r.entry.path)
  const here: MenuItem[] = [
    { label: t('files.menu.newFile'), icon: FilePlus, onSelect: () => actions.startNew('file', dir) },
    { label: t('files.menu.newFolder'), icon: FolderPlus, onSelect: () => actions.startNew('folder', dir) },
  ]
  const elsewhere: MenuItem[] = []
  const env = parseEnvPath(project)
  if (!env) {
    elsewhere.push({ label: t(`files.showIn.${fileManager()}`), icon: FolderSearch, onSelect: () => void actions.showInFileManager(r?.entry.path ?? '') })
  }
  elsewhere.push({ label: t('files.menu.terminal'), icon: SquareTerminal, onSelect: () => actions.openTerminal(dir) })
  elsewhere[0] = { ...elsewhere[0]!, divider: true }
  if (!r) {
    return [...here, ...elsewhere, { divider: true, label: t('files.menu.copyPath'), icon: Copy, onSelect: () => void copyPath(env?.dir ?? project) }]
  }
  const { path: rel, isDir } = r.entry
  if (files.isDeleting(project, rel)) return [{ label: t('files.menu.deleting'), disabled: true }]
  const open: MenuItem[] = []
  // A type that opens elsewhere can still be read in a tab; any file that can't run can go to its system app.
  if (!isDir && !env && openerFor(ws.fileOpeners, rel) !== 'mango') {
    open.push({ label: t('files.menu.openInMango'), icon: FileText, onSelect: () => keepFocus(r.key, () => files.openTab(project, rel, true)) })
  }
  if (!isDir && !env && canOpenInSystem(rel)) {
    open.push({ label: t('files.menu.openExternal'), icon: ExternalLink, onSelect: () => keepFocus(r.key, () => void files.openInSystemApp(project, rel)) })
  }
  if (!isDir && !env && isBrowserFile(rel)) {
    open.push({ label: t('files.menu.openInBrowser'), icon: Globe, onSelect: () => keepFocus(r.key, () => void useBrowser().openLocalFile(project, rel)) })
  }
  if (open.length) here[0] = { ...here[0]!, divider: true }
  const change: MenuItem[] = [{ divider: true, label: t('common.actions.rename'), icon: Pencil, kbd: 'F2', onSelect: () => startRename(r) }]
  if (!isDir) change.push({ label: t('files.menu.duplicate'), icon: CopyPlus, onSelect: () => void actions.duplicate(r.entry) })
  const sep = sepOf(project)
  const local = sep === '\\' ? rel.replace(/\//g, '\\') : rel
  const abs = withTrailingSep(project) + local
  // A remote project's path is the one inside its environment.
  const copied = env ? withTrailingSep(env.dir) + rel : abs
  const items: MenuItem[] = [
    ...open,
    ...here,
    ...change,
    ...elsewhere,
    { divider: true, label: t('files.menu.copyPath'), icon: Copy, onSelect: () => keepFocus(r.key, () => void copyPath(copied)) },
    { label: t('files.menu.copyRelative'), icon: Copy, onSelect: () => keepFocus(r.key, () => void copyPath(rel)) },
  ]
  if (r.marked) items.push({ divider: true, label: t('files.menu.include'), icon: Undo2, onSelect: () => keepFocus(r.key, () => setExcluded(rel, false)) })
  // What git ignores, or a folder above excludes, is excluded already.
  else if (!r.excluded) items.push({ divider: true, label: t('files.menu.exclude'), icon: isDir ? FolderX : FileX, onSelect: () => keepFocus(r.key, () => setExcluded(rel, true)) })
  return [
    ...items,
    ...pluginMenuItems('file', { path: abs, projectPath: project, isDir }),
    { divider: true, label: t('common.actions.delete'), icon: Trash2, danger: true, kbd: isMac ? '⌘⌫' : 'Del', onSelect: () => askDelete(r) },
  ]
})

/** An empty folder's note stands for that folder. */
function noteFolder(note: TreeNote): EntryRow | null {
  const dir = note.key.slice(note.key.indexOf(':') + 1)
  return entryRows.value.find(r => r.chain.includes(dir)) ?? null
}

/** The menu of a row, or with none (the header, the space around the rows) the project folder's. */
function openMenu(row: EntryRow | null, e: MouseEvent) {
  if (!path.value) return
  menuRow.value = row
  if (row) select(row.key)
  e.preventDefault()
  rowMenu.value?.showAt(e.clientX, e.clientY)
}

/* ---------- icons ---------- */

/** A plugin's icon, else the file type's; null is the folder every folder is. */
const iconFor = (row: EntryRow) => looks.value.get(row.key)?.icon ?? null
/** What a row's change is, in words. */
function changeWord(row: EntryRow) {
  if (!row.kind) return null
  if (row.via) return t('files.tree.itsFile', { suffix: row.via, change: kindWord(row.kind) })
  return row.entry.isDir ? t('files.tree.containsChanges') : kindWord(row.kind)
}
function titleFor(row: EntryRow) {
  const about = [
    row.entry.path,
    changeWord(row),
    looks.value.get(row.key)?.note,
    row.marked ? t('files.tree.excludedByYou') : row.entry.ignored ? t('files.tree.ignored') : row.excluded && t('files.tree.inExcluded'),
  ]
  return about.filter(Boolean).join(' · ')
}
</script>

<template>
  <section class="m-tool fp" :aria-label="t('files.tree.title')">
    <div v-if="path" class="m-tool__r">
      <UiSearch ref="field" v-model="find.query.value" :label="t('files.find.label')" @keydown.down.prevent="found?.focusFirst()" />
      <UiIconButton :label="t('files.find.changed')" :active="changedOnly" @click="changedOnly = !changedOnly"><FileDiff /></UiIconButton>
      <UiMenu v-slot="{ open, toggle }" :items="viewItems" placement="bottom-end" :width="248" :label="t('files.view.label')">
        <UiIconButton ref="optionsButton" :label="hidesSome ? t('files.view.labelHidden') : t('files.view.label')" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
          <span v-if="spun" class="btn__spin" aria-hidden="true" /><Ellipsis v-else />
        </UiIconButton>
      </UiMenu>
    </div>

    <p v-if="!path" class="m-note fp__only">{{ t('files.tree.noProject') }}</p>
    <div v-else-if="listed" class="m-tool__b fp__b">
      <FilesFound
        ref="found"
        :project="path"
        :files="listed"
        :current="currentFile"
        :label="changedOnly ? t('files.find.changed') : t('files.find.label')"
        @open="(p, pin) => activate(asRow(p), pin)"
        @press="(p, e) => onRowPress(e, asRow(p))"
        @context="(p, e) => openMenu(asRow(p), e)"
        @leave="field?.focus()"
      />
      <p v-if="find.searching.value && !changedOnly" class="m-note" role="status">{{ t('files.find.searching') }}</p>
      <p v-else-if="!listed.length" class="m-note" role="status">{{ t(changedOnly && !find.query.value.trim() ? 'files.find.noChanges' : 'files.find.none') }}</p>
      <p v-else-if="find.partial.value && !changedOnly" class="m-note m-small">{{ t('files.find.partial') }}</p>
    </div>
    <div v-else-if="top?.error" class="fp__only" role="alert">
      <p class="m-note">{{ t('files.tree.unreadable') }}<span class="fp__why selectable">{{ top.error }}</span></p>
      <UiButton @click="files.loadDir(path, '')">{{ t('common.actions.retry') }}</UiButton>
    </div>
    <p v-else-if="!top?.entries" class="m-note fp__only" role="status">{{ t('files.tree.reading') }}</p>
    <div v-else-if="!top.entries.length && !editing" class="m-grow fp__only" @contextmenu="openMenu(null, $event)">
      <p class="m-note">{{ t('files.tree.emptyProject') }}</p>
      <UiButton @click="actions.startNew('file', '')">{{ t('files.menu.newFile') }}</UiButton>
    </div>

    <div
      v-else
      ref="list"
      class="m-tool__b fp__b"
      role="tree"
      :aria-label="t('files.tree.label')"
      @keydown="onKey"
      @focusin="onFocusIn"
      @focusout="onFocusOut"
      @scroll.passive="onScroll"
      @contextmenu.self="openMenu(null, $event)"
    >
      <template v-for="row in drawn" :key="row.key">
        <div
          v-if="row.type === 'entry'"
          class="m-row fp__row"
          :class="{
            'is-kid': row.depth,
            'is-excluded': row.excluded,
            'is-shown': shownFiles.has(row.key),
            'is-on': currentFile === row.key,
            'is-deleting': !!path && files.isDeleting(path, row.entry.path),
          }"
          :style="{ '--d': row.depth }"
          role="treeitem"
          :aria-level="row.depth + 1"
          :aria-expanded="row.entry.isDir ? row.open : undefined"
          :aria-selected="tree?.selected === row.key"
          :tabindex="focusKey === row.key ? 0 : -1"
          :data-path="row.key"
          :title="titleFor(row)"
          :aria-busy="(!!path && files.isDeleting(path, row.entry.path)) || undefined"
          @click="activate(row, false)"
          @pointerdown="onRowPress($event, row)"
          @pointerenter="preloadSoon(row)"
          @pointerleave="preloadCancel"
          @dblclick="!row.entry.isDir && activate(row, true)"
          @contextmenu="openMenu(row, $event)"
        >
          <component :is="iconFor(row)" v-if="iconFor(row)" aria-hidden="true" /><UiFolderIcon v-else />
          <span class="m-cut">{{ row.label }}</span>
          <span class="m-row__e"><span v-if="row.kind && !row.entry.isDir" :class="markOf(row.kind).tone" aria-hidden="true">{{ markOf(row.kind).word }}</span></span>
          <span class="sr-only"><template v-if="row.kind">, {{ changeWord(row) }}</template><template v-if="looks.get(row.key)?.note">, {{ looks.get(row.key)?.note }}</template><template v-if="row.excluded">, {{ t('files.tree.excluded') }}</template></span>
          <UiTreeLines v-if="row.depth" :lines="lines.get(row.key)" />
        </div>
        <FilesNameRow
          v-else-if="row.type === 'name'"
          :project="path"
          :dir="row.edit.dir"
          :initial="row.initial"
          :is-dir="row.edit.isDir"
          :depth="row.depth"
          :prefix="row.prefix"
          :label="row.edit.mode === 'rename' ? t('files.tree.newNameFor', { name: row.initial }) : row.edit.mode === 'folder' ? t('files.tree.folderName') : t('files.tree.fileName')"
          :error="row.edit.error"
          :busy="row.edit.busy"
          @commit="actions.commit"
          @cancel="actions.cancel"
          @edit="actions.clearError"
        >
          <UiTreeLines v-if="row.depth" :lines="lines.get(row.key)" />
        </FilesNameRow>
        <div v-else-if="row.type === 'gap'" :style="{ height: `${row.height}px` }" role="none" aria-hidden="true" @contextmenu.prevent />
        <div v-else class="m-row m-row--end0 fp__note" :class="{ 'is-kid': row.depth, 'is-error': row.error }" :style="{ '--d': row.depth }" role="none" :title="row.text" @contextmenu="openMenu(noteFolder(row), $event)">
          <span /><span class="m-cut">{{ row.text }}</span>
          <UiTreeLines v-if="row.depth" :lines="lines.get(row.key)" />
        </div>
      </template>
    </div>
    <UiMenu ref="rowMenu" class="fp__ctx" :items="rowMenuItems" :width="232" :max-height="560" :label="t('files.menu.label')" />
  </section>
</template>

<style scoped>
.fp__b { padding-top: 0; }
.fp__only { padding: 4px 16px; }
.fp__only > .m-note { padding: 0 0 8px; margin: 0; }
.fp__why { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); }
.fp__ctx { position: absolute; }
/* The keyboard's place is the focus ring; only the open file is filled. */
.fp__row { cursor: default; }
.fp__row[aria-selected='true']:not(.is-on, :hover) { background: none; }
.fp__row[aria-selected='true']:not(.is-on, .is-shown, :hover) { color: var(--fg-muted); }
.fp__row.is-shown { color: var(--fg); }
.fp__row.is-excluded:not(.is-on) { color: var(--fg-subtle); }
.fp__row.is-excluded > svg { opacity: 0.6; }
.fp__row.is-deleting { opacity: 0.45; }
.fp__note { color: var(--fg-subtle); font-size: var(--text-xs); }
.fp__note.is-error { color: var(--ripe-error-fg); }
</style>
