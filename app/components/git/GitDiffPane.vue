<script setup lang="ts">
import { ArrowDown, ArrowUp, Ellipsis, FileText, Image, Minus, Plus, RefreshCw } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { useWorkspace } from '~/stores/workspace'
import { useFiles } from '~/stores/files'
import { useGit } from '~/stores/git'
import { parseDiffTab } from '~/utils/diffTabs'
import { mediaKind } from '~/utils/imageFiles'
import { useMediaFile } from '~/composables/useMediaFile'

/**
 * One changed file's diff, shown in the main pane as a tab beside the chats.
 * The git store keeps the diff loaded and re-reads it whenever status changes,
 * so the pane follows edits an agent makes while it is open. A changed picture,
 * video or sound file opens in its viewer; an SVG opens as a picture with its
 * diff one switch away.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()
const files = useFiles()
const git = useGit()

const tab = computed(() => parseDiffTab(props.tabId))
const repo = computed(() => (tab.value ? git.repos[tab.value.projectPath] : undefined))
const entry = computed(() => (tab.value ? repo.value?.diffs[tab.value.key] ?? null : null))
const file = computed(() => repo.value?.status?.files.find(f => f.path === tab.value?.file) ?? null)

/** What happened to the file, in a word. */
const state = computed(() => {
  const f = file.value
  if (!f) return ''
  if (f.conflicted) return t('git.state.conflict')
  const code = tab.value?.staged ? f.index : f.worktree
  switch (code) {
    case 'A': return t('git.state.added')
    case '?': return t('git.state.newFile')
    case 'D': return t('git.state.deleted')
    case 'R': return t('git.state.renamed')
    case 'C': return t('git.state.copied')
    default: return t('git.state.modified')
  }
})

/** Added and removed line counts, from the diff text itself. */
const counts = computed(() => {
  let add = 0
  let del = 0
  let inHunk = false
  for (const line of (entry.value?.text ?? '').split('\n')) {
    if (line.startsWith('@@')) { inHunk = true; continue }
    if (!inHunk) continue
    if (line.startsWith('+')) add++
    else if (line.startsWith('-')) del++
  }
  return { add, del }
})

const busy = computed(() => (tab.value ? git.isBusy(tab.value.projectPath) : false))

const kind = computed(() => (tab.value ? mediaKind(tab.value.file) : null))
/** An SVG shows as its picture by default; the switched diff is one click away. */
const view = ref<'preview' | 'diff'>('preview')
const showingMedia = computed(() => !!kind.value && (kind.value !== 'svg' || view.value === 'preview'))
const { item: mediaItem, loading: mediaLoading, error: mediaError, load: loadMedia } = useMediaFile(() =>
  (tab.value && kind.value ? { projectPath: tab.value.projectPath, file: tab.value.file } : null))

function reload() {
  if (!tab.value) return
  void git.refresh(tab.value.projectPath)
  if (kind.value) void loadMedia()
}
function stage() {
  if (tab.value) void git.stage(tab.value.projectPath, [tab.value.file])
}
function unstage() {
  if (tab.value) void git.unstage(tab.value.projectPath, [tab.value.file])
}

/** Throwing a file's changes away is asked first: it can't be undone. */
function askDiscard() {
  const at = tab.value
  if (!at || !file.value) return
  const isNew = file.value.worktree === '?'
  ws.confirm = {
    title: t('git.row.discard', { name: at.name }),
    body: `${isNew ? `${t('git.panel.newFilesDeleted', 1)} ` : ''}${t('git.panel.cantUndo')}`,
    label: t('git.discard'),
    danger: true,
    run: () => void git.discard(at.projectPath, [at.file]),
  }
}
const canDiscard = computed(() => !tab.value?.staged && !!file.value && !file.value.conflicted)
/** Gone from the working copy: there is nothing to open. */
const gone = computed(() => !!file.value && (tab.value?.staged ? file.value.index : file.value.worktree) === 'D')
function openFile() {
  if (tab.value) void files.openFile(tab.value.projectPath, tab.value.file, true)
}

const diff = ref<{ jump: (dir: 1 | -1) => Promise<void>; hasChanges: boolean } | null>(null)
/** A narrow pane has no room for "Open file" beside the name: it is in the menu then. */
const narrow = ref(false)
const head = ref<HTMLElement | null>(null)
function openMenu(toggle: () => void) {
  narrow.value = !head.value?.querySelector<HTMLElement>('.dp__open')?.offsetParent
  toggle()
}
const menu = computed<MenuItem[]>(() => [
  ...(narrow.value ? [{ label: t('git.diff.openFile'), icon: FileText, disabled: gone.value, onSelect: openFile }] : []),
  tab.value?.staged
    ? { label: t('git.unstage'), icon: Minus, disabled: busy.value, onSelect: unstage }
    : { label: t('git.stage'), icon: Plus, disabled: busy.value || !file.value, onSelect: stage },
  { label: t('git.diff.reload'), icon: RefreshCw, onSelect: reload },
])

// Opened from a restored tab or another window state: make sure the diff is actually loading.
watch(() => props.tabId, () => {
  view.value = 'preview'
  if (tab.value) git.openDiff(tab.value.projectPath, tab.value.key)
}, { immediate: true })
// Read the media when the tab opens and again when the file's git state (or diff) changes.
watch(() => [props.tabId, kind.value, file.value, entry.value?.text] as const, () => {
  if (kind.value) void loadMedia()
}, { immediate: true })
</script>

<template>
  <section ref="head" class="dp" :aria-label="tab ? t('git.changesIn', { file: tab.file }) : t('git.changes')">
    <GitPaneHead v-if="tab" :file="tab.file" :pane-id="paneId" :split="split" :active="active">
      <span v-if="counts.add || counts.del" class="tabular"><span class="dp__add">+{{ counts.add }}</span>{{ ' ' }}<span class="dp__del">−{{ counts.del }}</span></span>
      <span v-if="state && (tab.staged || file?.conflicted || file?.worktree !== 'M')" class="m-cut" :class="{ 'is-fail': file?.conflicted }">{{ state }}{{ tab.staged ? ` · ${t('git.state.staged')}` : '' }}</span>
      <template #actions>
        <UiButton v-if="canDiscard" size="sm" variant="ghost" :disabled="busy" @click="askDiscard">{{ t('git.diff.discard') }}</UiButton>
        <UiButton v-else-if="tab.staged" size="sm" variant="ghost" :disabled="busy" @click="unstage">{{ t('git.unstage') }}</UiButton>
        <UiButton class="dp__open" size="sm" variant="ghost" :disabled="gone" @click="openFile">{{ t('git.diff.openFile') }}</UiButton>
        <UiIconButton v-if="kind === 'svg'" :label="t('git.diff.asPicture')" :active="view === 'preview'" @click="view = view === 'preview' ? 'diff' : 'preview'"><Image /></UiIconButton>
        <template v-if="!showingMedia">
          <GitDiffViewToggle />
          <UiIconButton :label="t('git.diff.previous')" :disabled="!diff?.hasChanges" @click="diff?.jump(-1)"><ArrowUp /></UiIconButton>
          <UiIconButton :label="t('git.diff.next')" :disabled="!diff?.hasChanges" @click="diff?.jump(1)"><ArrowDown /></UiIconButton>
        </template>
        <UiMenu v-slot="{ toggle }" :items="menu" placement="bottom-end" :width="200" :label="t('git.diff.actions')">
          <UiIconButton :label="t('git.diff.actions')" @click="openMenu(toggle)"><Ellipsis /></UiIconButton>
        </UiMenu>
      </template>
    </GitPaneHead>

    <div class="dp__body">
      <GitPaneMedia v-if="showingMedia && tab" :item="mediaItem" :loading="mediaLoading" :error="mediaError" :name="tab.name" @retry="reload" />
      <GitDiff
        v-else
        ref="diff"
        fill
        :split="ws.diffView === 'split'"
        :text="entry?.text ?? null"
        :error="entry?.error ?? null"
      />
    </div>
  </section>
</template>

<style scoped>
.dp { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.dp__add { color: var(--diff-add-fg); }
.dp__del { color: var(--diff-del-fg); }
.dp__body { position: relative; flex: 1; min-height: 0; }
.is-fail { color: var(--ripe-error-fg); }
@container pane (max-width: 460px) {
  .dp__open { display: none; }
}
</style>
