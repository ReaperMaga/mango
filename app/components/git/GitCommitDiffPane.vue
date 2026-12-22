<script setup lang="ts">
import { ArrowDown, ArrowUp, Image } from 'lucide-vue-next'
import type { GitCommitDetail } from '~/types/ipc'
import { call } from '~/composables/useBackend'
import { gitLogError, useGitLog } from '~/stores/gitLog'
import { useWorkspace } from '~/stores/workspace'
import { parseCommitDiffTab } from '~/utils/commitDiffTabs'
import { mediaKind } from '~/utils/imageFiles'
import { useMediaFile } from '~/composables/useMediaFile'

/**
 * One file's diff in a commit, opened from the Git log as a tab in the main pane. A commit never changes,
 * so it is read once; the tab's id says everything needed to read it. A picture, video or sound
 * file shows its version in the commit; an SVG opens as a picture with its diff one switch away.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()
const log = useGitLog()

const tab = computed(() => parseCommitDiffTab(props.tabId))
const text = ref<string | null>(null)
const error = ref<string | null>(null)
const detail = shallowRef<GitCommitDetail | null>(null)
const file = computed(() => detail.value?.files.find(f => f.path === tab.value?.file) ?? null)
const fullPath = computed(() => (file.value?.oldPath ? `${file.value.oldPath} → ${file.value.path}` : tab.value?.file ?? ''))
const deleted = computed(() => file.value?.status === 'D')
const kind = computed(() => (tab.value ? mediaKind(tab.value.file) : null))
/** An SVG shows as its picture by default; the switched diff is one click away. */
const view = ref<'preview' | 'diff'>('preview')
const showingMedia = computed(() => !!kind.value && (kind.value !== 'svg' || view.value === 'preview'))
const diff = ref<{ jump: (dir: 1 | -1) => Promise<void>; hasChanges: boolean } | null>(null)
const { item: mediaItem, loading: mediaLoading, error: mediaError, load: loadMedia } = useMediaFile(
  () => (tab.value && kind.value ? { projectPath: tab.value.projectPath, file: tab.value.file } : null),
  at => call('git_commit_bytes', { path: at.projectPath, hash: tab.value?.hash ?? '', file: at.file }),
)

let token = 0
watch(() => props.tabId, () => {
  const at = tab.value
  const mine = ++token
  text.value = null
  error.value = null
  detail.value = null
  view.value = 'preview'
  if (!at) {
    void loadMedia()
    return
  }
  if (kind.value) void loadMedia()
  call('git_commit_diff', { path: at.projectPath, hash: at.hash, file: at.file })
    .then((diff) => { if (mine === token) text.value = diff })
    .catch((e) => { if (mine === token) error.value = gitLogError(e) })
  // The header's subject and counts; the diff reads fine without them.
  log.loadDetail(at.projectPath, at.hash)
    .then((d) => { if (mine === token) detail.value = d })
    .catch(() => {})
}, { immediate: true })
onBeforeUnmount(() => { token++ })
</script>

<template>
  <section class="cdp" :aria-label="tab ? t('git.diff.changesAt', { file: tab.file, commit: tab.short }) : t('git.changes')">
    <GitPaneHead v-if="tab" :file="tab.file" :title="fullPath" :pane-id="paneId" :split="split" :active="active">
      <span v-if="file?.additions || file?.deletions" class="tabular"><span v-if="file.additions" class="cdp__add">+{{ file.additions }}</span>{{ ' ' }}<span v-if="file.deletions" class="cdp__del">−{{ file.deletions }}</span></span>
      <button type="button" class="cdp__commit m-cut" :title="t('git.diff.showInLog', { commit: tab.short })" @click="log.show(tab.projectPath, tab.hash)">
        <span class="m-mono">{{ tab.short }}</span>{{ detail ? ` · ${detail.subject}` : '' }}
      </button>
      <template #actions>
        <UiButton
          size="sm"
          variant="ghost"
          :disabled="deleted"
          :title="deleted ? t('git.diff.deletedTitle') : t('git.diff.openFileTitle')"
          @click="log.openFile(tab.projectPath, tab.file)"
        >
          {{ t('git.diff.openFile') }}
        </UiButton>
        <UiIconButton v-if="kind === 'svg'" :label="t('git.diff.asPicture')" :active="view === 'preview'" @click="view = view === 'preview' ? 'diff' : 'preview'"><Image /></UiIconButton>
        <template v-if="!showingMedia">
          <GitDiffViewToggle />
          <UiIconButton :label="t('git.diff.previous')" :disabled="!diff?.hasChanges" @click="diff?.jump(-1)"><ArrowUp /></UiIconButton>
          <UiIconButton :label="t('git.diff.next')" :disabled="!diff?.hasChanges" @click="diff?.jump(1)"><ArrowDown /></UiIconButton>
        </template>
      </template>
    </GitPaneHead>

    <div class="cdp__body">
      <GitPaneMedia v-if="showingMedia && tab" :item="mediaItem" :loading="mediaLoading" :error="mediaError" :name="tab.name" @retry="loadMedia" />
      <GitDiff v-else ref="diff" fill :split="ws.diffView === 'split'" :text="text" :error="error" />
    </div>
  </section>
</template>

<style scoped>
.cdp { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.cdp__add { color: var(--diff-add-fg); }
.cdp__del { color: var(--diff-del-fg); }
.cdp__commit { height: 24px; font-size: inherit; color: inherit; }
.cdp__commit .m-mono { font-size: inherit; }
.cdp__commit:hover { color: var(--fg); }
.cdp__body { position: relative; flex: 1; min-height: 0; }
</style>
