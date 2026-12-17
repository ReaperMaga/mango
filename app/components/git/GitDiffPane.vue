<script setup lang="ts">
import { Code, Eye, Minus, Plus, RefreshCw, X } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useGit } from '~/stores/git'
import { parseDiffTab } from '~/utils/diffTabs'
import { mediaKind } from '~/utils/imageFiles'
import { useMediaFile } from '~/composables/useMediaFile'
import FilesImageView from '~/components/files/FilesImageView.vue'
import FilesMediaView from '~/components/files/FilesMediaView.vue'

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
const threads = useThreads()
const git = useGit()

const tab = computed(() => parseDiffTab(props.tabId))
const repo = computed(() => (tab.value ? git.repos[tab.value.projectPath] : undefined))
const entry = computed(() => (tab.value ? repo.value?.diffs[tab.value.key] ?? null : null))
const file = computed(() => repo.value?.status?.files.find(f => f.path === tab.value?.file) ?? null)

const dir = computed(() => {
  const f = tab.value?.file ?? ''
  const i = f.lastIndexOf('/')
  return i > 0 ? f.slice(0, i) : ''
})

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
const showDiff = computed(() => !showingMedia.value)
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
  <section class="dp" :class="{ 'is-active': active, 'is-split': split }" :aria-label="tab ? t('git.changesIn', { file: tab.file }) : t('git.changes')">
    <header v-if="tab" class="dp__head">
      <h2 class="dp__name" :title="tab.file">{{ tab.name }}</h2>
      <span v-if="dir" class="dp__dir"><bdi>{{ dir }}</bdi></span>
      <span v-if="state" class="dp__state">{{ state }}{{ tab.staged ? ` · ${t('git.state.staged')}` : '' }}</span>
      <span v-if="counts.add || counts.del" class="dp__counts tabular">
        <span class="dp__add">+{{ counts.add }}</span>
        <span class="dp__del">−{{ counts.del }}</span>
      </span>
      <span class="dp__spacer" />

      <div v-if="kind === 'svg'" class="dp__view" role="radiogroup" :aria-label="t('files.editor.svgAs')">
        <button type="button" role="radio" :aria-checked="view === 'preview'" :class="{ 'is-on': view === 'preview' }" @click="view = 'preview'">
          <Eye />{{ t('files.editor.preview') }}
        </button>
        <button type="button" role="radio" :aria-checked="view === 'diff'" :class="{ 'is-on': view === 'diff' }" @click="view = 'diff'">
          <Code />{{ t('git.diff.label') }}
        </button>
      </div>
      <GitDiffViewToggle v-if="showDiff" />

      <UiButton v-if="tab.staged" size="sm" :disabled="busy" @click="unstage"><Minus />{{ t('git.unstage') }}</UiButton>
      <UiButton v-else size="sm" :disabled="busy || !file" @click="stage"><Plus />{{ t('git.stage') }}</UiButton>
      <UiIconButton size="sm" :label="t('git.diff.reload')" @click="reload"><RefreshCw /></UiIconButton>
      <UiIconButton v-if="split" size="sm" :label="t('git.closePane')" @click.stop="threads.closePane(paneId)"><X /></UiIconButton>
    </header>

    <div class="dp__body">
      <template v-if="showingMedia && tab">
        <div v-if="mediaLoading && !mediaItem" class="dp__note">{{ t('files.editor.opening') }}</div>
        <div v-else-if="mediaError && !mediaItem" class="dp__note" role="alert">
          <p class="dp__note-title">{{ t('git.diff.couldNotShow', { name: tab.name }) }}</p>
          <p class="dp__note-sub selectable">{{ mediaError }}</p>
          <UiButton size="sm" @click="reload">{{ t('common.actions.retry') }}</UiButton>
        </div>
        <FilesImageView
          v-else-if="mediaItem && (mediaItem.kind === 'raster' || mediaItem.kind === 'svg')"
          :src="mediaItem.src"
          :name="tab.name"
          :size="mediaItem.size"
          :vector="mediaItem.vector"
          :intrinsic="mediaItem.intrinsic"
        />
        <FilesMediaView
          v-else-if="mediaItem && (mediaItem.kind === 'video' || mediaItem.kind === 'audio')"
          :src="mediaItem.src"
          :name="tab.name"
          :kind="mediaItem.kind"
          :size="mediaItem.size"
        />
      </template>
      <GitDiff
        v-else
        fill
        :split="ws.diffView === 'split'"
        :text="entry?.text ?? null"
        :error="entry?.error ?? null"
      />
    </div>
  </section>
</template>

<style scoped>
.dp {
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-canvas);
}
.dp__head {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 40px;
  padding: 0 var(--space-3) 0 var(--space-4);
  border-bottom: 1px solid var(--line-soft);
}
.dp.is-split:not(.is-active) .dp__head { opacity: 0.72; }
.dp__name {
  margin: 0;
  flex: none;
  max-width: 40%;
  font-size: var(--text-md);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dp__dir {
  min-width: 0;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  /* Keep the end of a long path visible. */
  direction: rtl;
  text-align: left;
}
.dp__state { flex: none; font-size: var(--text-xs); color: var(--fg-subtle); white-space: nowrap; }
.dp__counts { flex: none; display: inline-flex; gap: 6px; font-size: var(--text-xs); font-family: var(--font-mono); }
.dp__add { color: var(--diff-add-fg); }
.dp__del { color: var(--diff-del-fg); }
.dp__spacer { flex: 1; }

/* Picture or diff, for an SVG: the same switch as the file tab's. */
.dp__view {
  flex: none;
  display: inline-flex;
  padding: 2px;
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.dp__view button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px 0 6px;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 540;
  color: var(--fg-subtle);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.dp__view button svg { width: 13px; height: 13px; stroke-width: 1.85; }
.dp__view button:hover { color: var(--fg-muted); }
.dp__view button.is-on { background: var(--bg-active); color: var(--fg); }
.dp__view button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 0; }

.dp__body { position: relative; flex: 1; min-height: 0; background: var(--bg-inset); }
.dp__note {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: var(--space-2);
  padding: var(--space-6);
  text-align: center;
}
.dp__note p { margin: 0; }
.dp__note-title { font-size: var(--text-md); font-weight: 600; color: var(--fg); }
.dp__note-sub { max-width: 440px; font-size: var(--text-sm); color: var(--fg-subtle); overflow-wrap: anywhere; }
.dp__note > :not(p) { margin-top: var(--space-1); }
.dp.is-split .dp__dir, .dp.is-split .dp__state { display: none; }
</style>
