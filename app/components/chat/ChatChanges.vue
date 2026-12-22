<script setup lang="ts">
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, FileText, FolderOpen, FolderSearch, GitCompareArrows, Globe } from 'lucide-vue-next'
import { treeLines } from '~/utils/treeLines'
import type { GitFile } from '~/types/ipc'
import type { Message, Thread } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import { useThreads } from '~/stores/threads'
import { useGit, gitFileKey } from '~/stores/git'
import { useFiles } from '~/stores/files'
import { useBrowser } from '~/stores/browser'
import { useWorkspace } from '~/stores/workspace'
import { call } from '~/composables/useBackend'
import { fileManager } from '~/composables/useFileActions'
import { copyText } from '~/utils/clipboard'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import { isBrowserFile } from '~/utils/fileIcons'
import { sepOf } from '~/utils/paths'
import { diffTabId } from '~/utils/diffTabs'
import { changeTree, folderPaths, turnChanges, type ChangeNode, type ChangedFile } from '~/utils/turnChanges'

/**
 * The files an agent reply changed: one line under the reply that opens to a small tree with counts per file
 * and folder. A click on a file opens its diff (or the file, once it is committed), "Review" opens Changes.
 * Right-clicking a row (or the context-menu key) opens its file actions.
 */
const props = defineProps<{ message: Message; thread: Thread }>()
const { t } = useI18n()
const threads = useThreads()
const git = useGit()
const files = useFiles()
const browsers = useBrowser()
const ws = useWorkspace()

const changed = computed(() => turnChanges(props.message.parts, id => threads.byId(id)?.messages ?? []))
const tree = computed(() => changeTree(changed.value))
const folders = computed(() => folderPaths(tree.value))
const total = computed(() => changed.value.reduce((sum, f) => ({ add: sum.add + f.add, del: sum.del + f.del }), { add: 0, del: 0 }))

const open = ref(false)
/** Folders start open while the list stays short; a long one starts at its top level. */
const SHORT = 12
const closed = ref(new Set<string>())
watch(folders, (now, before) => {
  if (before) return
  if (changed.value.length > SHORT) closed.value = new Set(now)
}, { immediate: true })

const allOpen = computed(() => closed.value.size === 0)
function toggleAll() {
  closed.value = allOpen.value ? new Set(folders.value) : new Set()
}
function toggle(path: string) {
  const next = new Set(closed.value)
  if (!next.delete(path)) next.add(path)
  closed.value = next
}

interface Row { node: ChangeNode; depth: number; open: boolean }
const rows = computed<Row[]>(() => {
  const out: Row[] = []
  const walk = (nodes: ChangeNode[], depth: number) => {
    for (const node of nodes) {
      const open = !node.file && !closed.value.has(node.path)
      out.push({ node, depth, open })
      if (open) walk(node.children, depth + 1)
    }
  }
  walk(tree.value, 0)
  return out
})

const lines = computed(() => treeLines(rows.value.map(r => r.depth)))

const workdir = computed(() => threads.workdirFor(props.thread.id))

// Status paths are relative to the repository root, which may sit above the chat's folder.
const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
function gitChangeOf(dir: string, rel: string): GitFile | undefined {
  const status = git.repos[dir]?.status
  const root = status?.root ? norm(status.root) : null
  const prefix = root && norm(dir).startsWith(`${root}/`) ? `${norm(dir).slice(root.length + 1)}/` : ''
  return status?.isRepo ? status.files.find(s => s.path === prefix + rel) : undefined
}
function showDiff(dir: string, change: GitFile) {
  const key = gitFileKey(change.path, !change.worktree && !!change.index)
  git.openDiff(dir, key)
  threads.show(diffTabId(dir, key))
}

/** Show the file's diff beside the chat when it still has one, else the file itself. */
async function openFile(f: ChangedFile) {
  const dir = workdir.value
  if (!dir || !f.inside) return
  if (!git.repos[dir]?.status) await git.refresh(dir)
  const change = gitChangeOf(dir, f.path)
  if (change) showDiff(dir, change)
  else await files.openFile(dir, f.path)
}
function openWorkingFile(dir: string, f: ChangedFile) {
  if (f.inside) void files.openFile(dir, f.path, true)
}
function revealInFiles(dir: string, rel: string) {
  void files.reveal(dir, rel)
  ws.openTool('files')
}

const isAbsolutePath = (p: string) => p.startsWith('/') || /^[a-z]:[\\/]/i.test(p) || p.startsWith('\\\\')
const isOutsidePath = (p: string) => isAbsolutePath(p) || /^[a-z]:$/i.test(p) || p === '..' || p.startsWith('../')
/** `base` and `rel` joined and collapsed, with forward slashes (a remote project's path stays inside its instance). */
function joinPath(base: string, input: string) {
  const rel = /^[a-z]:$/i.test(input) ? `${input}/` : input
  const root = parseEnvPath(base)?.dir ?? base
  const combined = isAbsolutePath(rel) ? rel.replace(/\\/g, '/') : `${root.replace(/\\/g, '/').replace(/\/+$/, '')}/${rel}`
  const drive = /^[a-z]:/i.exec(combined)?.[0] ?? ''
  const rest = drive ? combined.slice(drive.length) : combined
  const unc = !drive && rest.startsWith('//')
  const out: string[] = []
  for (const seg of rest.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return (drive ? `${drive}/` : unc ? '//' : '/') + out.join('/')
}
function fullPath(dir: string, rel: string) {
  const path = joinPath(dir, rel)
  return sepOf(dir) === '\\' && !isEnvPath(dir) ? path.replace(/\//g, '\\') : path
}
function revealTarget(dir: string, rel: string): { root: string; path: string } | null {
  if (isEnvPath(dir)) return null
  const abs = joinPath(dir, rel)
  if (abs === '/' || /^[a-z]:\/$/i.test(abs)) return { root: abs, path: '' }
  const cut = abs.lastIndexOf('/')
  if (cut < 0) return null
  const parent = abs.slice(0, cut)
  return { root: !parent || /^[a-z]:$/i.test(parent) ? `${parent}/` : parent, path: abs.slice(cut + 1) }
}
const reason = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e)).trim()
async function copyPath(text: string) {
  if (!(await copyText(text))) ws.notice(t('files.menu.copyFailed'), text)
}
async function showInExplorer(dir: string, rel: string) {
  const target = revealTarget(dir, rel)
  if (!target) return
  try {
    await call('fs_reveal', { root: target.root, path: target.path })
  } catch (err) {
    ws.notice(t(`files.showInFailed.${fileManager()}`), reason(err))
  }
}

/* ---------- a row's context menu ---------- */

const menuRef = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const menuNode = ref<ChangeNode | null>(null)
const menuLabel = computed(() => (menuNode.value ? t('chat.changes.actions', { name: menuNode.value.name }) : ''))
const menu = computed<MenuItem[]>(() => {
  const node = menuNode.value
  const dir = workdir.value
  if (!node || !dir) return []
  const rel = node.path
  const file = node.file
  const inside = file ? file.inside : !isOutsidePath(rel)
  const items: MenuItem[] = []
  if (file && inside) {
    const change = gitChangeOf(dir, file.path)
    if (change) items.push({ label: t('git.panel.openDiff'), icon: GitCompareArrows, onSelect: () => showDiff(dir, change) })
    items.push({ label: t('git.diff.openFile'), icon: FileText, onSelect: () => openWorkingFile(dir, file) })
  }
  if (file && !isEnvPath(dir) && isBrowserFile(file.path)) {
    const target = file.inside ? file.path : fullPath(dir, file.path)
    items.push({ label: t('files.menu.openInBrowser'), icon: Globe, onSelect: () => void browsers.openLocalFile(dir, target) })
  }
  if (inside) items.push({ label: t('git.panel.revealInFiles'), icon: FolderOpen, divider: items.length > 0, onSelect: () => revealInFiles(dir, rel) })
  const elsewhere: MenuItem[] = []
  if (!isEnvPath(dir)) {
    elsewhere.push({ label: t(`files.showIn.${fileManager()}`), icon: FolderSearch, onSelect: () => void showInExplorer(dir, rel) })
  }
  elsewhere.push({ label: t('files.menu.copyPath'), icon: Copy, onSelect: () => void copyPath(fullPath(dir, rel)) })
  if (inside) elsewhere.push({ label: t('files.menu.copyRelative'), icon: Copy, onSelect: () => void copyPath(rel) })
  if (items.length) elsewhere[0] = { ...elsewhere[0]!, divider: true }
  items.push(...elsewhere)
  return items
})
async function openMenu(e: MouseEvent, node: ChangeNode) {
  e.preventDefault()
  menuNode.value = node
  await nextTick()
  menuRef.value?.showAt(e.clientX, e.clientY)
}
/** The context-menu key or Shift+F10 on the focused row opens the menu under it. */
async function onRowKey(e: KeyboardEvent, node: ChangeNode) {
  if (!(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return
  e.preventDefault()
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  menuNode.value = node
  await nextTick()
  menuRef.value?.showAt(r.left + 24, r.bottom)
}

const plural = (n: number) => t('chat.changes.count', n)
</script>

<template>
  <section v-if="changed.length" :aria-label="plural(changed.length)">
    <div class="ch__head">
      <button type="button" class="ch__sum" :aria-expanded="open" @click="open = !open">
        <span class="m-cut">{{ plural(changed.length) }} <span class="m-quiet tabular">+{{ total.add }} −{{ total.del }}</span></span>
        <ChevronRight aria-hidden="true" />
      </button>
      <UiIconButton v-if="open && folders.length" :label="allOpen ? t('chat.changes.collapse') : t('chat.changes.expand')" @click="toggleAll">
        <ChevronsDownUp v-if="allOpen" /><ChevronsUpDown v-else />
      </UiIconButton>
      <UiButton variant="ghost" size="sm" :title="t('chat.changes.reviewTitle')" @click="ws.openTool('changes')">{{ t('chat.changes.review') }}</UiButton>
    </div>
    <ul v-if="open" class="ch__list" role="tree">
      <li
        v-for="(r, i) in rows"
        :key="r.node.path"
        role="treeitem"
        :aria-level="r.depth + 1"
        :aria-expanded="r.node.file ? undefined : r.open"
      >
        <button
          type="button"
          class="m-row"
          :class="{ 'is-kid': r.depth, 'm-quiet': r.node.file && !r.node.file.inside }"
          :style="{ '--d': r.depth }"
          :title="r.node.file ? (r.node.file.inside ? t('chat.changes.open', { path: r.node.path }) : t('chat.changes.outside', { path: r.node.path })) : r.node.path"
          :aria-disabled="r.node.file && !r.node.file.inside ? 'true' : undefined"
          @click="r.node.file ? openFile(r.node.file) : toggle(r.node.path)"
          @contextmenu.prevent="openMenu($event, r.node)"
          @keydown="onRowKey($event, r.node)"
        >
          <FileText v-if="r.node.file" aria-hidden="true" />
          <UiFolderIcon v-else />
          <span class="m-cut">{{ r.node.name }}</span>
          <span class="m-row__e tabular">+{{ r.node.add }} −{{ r.node.del }}</span>
          <UiTreeLines v-if="r.depth" :lines="lines[i]" />
        </button>
      </li>
    </ul>
    <UiMenu v-if="open" ref="menuRef" :items="menu" :width="232" :max-width="336" :label="menuLabel" />
  </section>
</template>

<style scoped>
.ch__head { display: flex; align-items: center; padding: 0 16px; }
.ch__sum { display: flex; align-items: center; gap: 4px; min-width: 0; height: var(--h-row); margin-right: auto; padding: 0 8px; border-radius: var(--radius-sm); color: var(--fg-muted); font-size: var(--text-sm); }
.ch__sum:hover { background: var(--bg-hover); color: var(--fg); }
.ch__sum svg { flex: none; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.ch__sum[aria-expanded='true'] svg { transform: rotate(90deg); }
.ch__list { max-height: 336px; margin: 4px 0 0; padding: 0 16px; list-style: none; overflow-y: auto; }
</style>
