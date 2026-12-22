<script setup lang="ts">
import { ArrowLeft, Copy } from 'lucide-vue-next'
import type { GitCommitDetail, GitCommitFile, GitRef } from '~/types/ipc'
import { gitLogError, useGitLog } from '~/stores/gitLog'
import { useThreads } from '~/stores/threads'
import { commitDiffTabId } from '~/utils/commitDiffTabs'
import { fullDateTime } from '~/utils/time'
import { rowWindow, scrollToRow } from '~/utils/rowWindow'

/** The commit selected in the Git log: its message, facts and changed files. A file opens its diff in a tab. */
const props = defineProps<{
  path: string
  hash: string
  /** The log's refs for this commit: the details are cached, and branches move. */
  refs?: GitRef[]
  /** It stands in for the list (a narrow panel): show the way back. */
  back?: boolean
}>()
const emit = defineEmits<{ jump: [hash: string]; back: [] }>()

const { t } = useI18n()
const log = useGitLog()
const threads = useThreads()

const statusNames = computed<Record<string, string>>(() => ({
  A: t('git.state.added'),
  M: t('git.state.modified'),
  D: t('git.state.deleted'),
  R: t('git.state.renamed'),
  C: t('git.state.copied'),
  T: t('git.state.typeChanged'),
}))

const detail = shallowRef<GitCommitDetail | null>(null)
const error = ref('')
const loading = ref(false)
const active = ref<string | null>(null)
const fileList = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const listId = useId()

let token = 0
let timer: ReturnType<typeof setTimeout> | undefined

function take(next: GitCommitDetail) {
  detail.value = next
  active.value = next.files[0]?.path ?? null
}

function load() {
  clearTimeout(timer)
  const mine = ++token
  error.value = ''
  const cached = log.cachedDetail(props.path, props.hash)
  loading.value = !cached
  if (cached) return take(cached)
  // Arrowing through the log asks only for the commit it stops on.
  timer = setTimeout(async () => {
    try {
      const next = await log.loadDetail(props.path, props.hash)
      if (mine === token) take(next)
    } catch (e) {
      if (mine !== token) return
      detail.value = null
      error.value = gitLogError(e)
    } finally {
      if (mine === token) loading.value = false
    }
  }, 120)
}
watch(() => `${props.path}\n${props.hash}`, load, { immediate: true })
onBeforeUnmount(() => {
  clearTimeout(timer)
  token++
})

const shownRefs = computed(() => (detail.value?.hash === props.hash && props.refs) || detail.value?.refs || [])
const total = computed(() => ({
  add: detail.value?.files.reduce((n, f) => n + (f.additions ?? 0), 0) ?? 0,
  del: detail.value?.files.reduce((n, f) => n + (f.deletions ?? 0), 0) ?? 0,
}))
const sameCommitter = computed(() => {
  const d = detail.value
  return !!d && d.committer === d.author && Math.abs(d.commitTime - d.time) < 60_000
})

const dirOf = (file: string) => file.slice(0, file.lastIndexOf('/') + 1)
const nameOf = (file: string) => file.slice(file.lastIndexOf('/') + 1)
const activeIndex = computed(() => detail.value?.files.findIndex(f => f.path === active.value) ?? -1)
const clickHint = computed(() => t('git.commit.clickToOpen'))
const binaryLabel = computed(() => t('git.commit.binary'))

/* ---------- a long file list is drawn a window at a time (a Unity commit can hold tens of thousands) ---------- */

const WINDOW_FROM = 200
/** A row's height (`--h-row`), and the step from one to the next. */
const ROW_H = 28
const STRIDE = ROW_H
/** The list's own top padding. */
const LIST_PAD = 0
const windowed = computed(() => (detail.value?.files.length ?? 0) > WINDOW_FROM)
/** Where the scroller is and where the list starts inside it; written only when changed. */
const view = reactive({ scrollTop: 0, height: 0, listTop: 0 })
function measure() {
  const el = scroller.value
  if (!el) return
  const set = (key: keyof typeof view, value: number) => { if (view[key] !== value) view[key] = value }
  set('scrollTop', el.scrollTop)
  set('height', el.clientHeight)
  if (fileList.value) set('listTop', Math.round(fileList.value.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop + LIST_PAD))
}
let frame = 0
function onScroll() {
  if (windowed.value && !frame) frame = requestAnimationFrame(() => { frame = 0; measure() })
}
let resized: ResizeObserver | undefined
onMounted(() => {
  if (scroller.value) (resized = new ResizeObserver(() => measure())).observe(scroller.value)
})
// The head above the list (subject, body) changes with the commit.
watch(detail, () => void nextTick(measure), { flush: 'post' })
onBeforeUnmount(() => {
  resized?.disconnect()
  cancelAnimationFrame(frame)
})

const range = computed(() => {
  const count = detail.value?.files.length ?? 0
  if (!windowed.value) return { start: 0, end: count }
  return rowWindow({ scrollTop: view.scrollTop, viewport: view.height, listTop: view.listTop, count, stride: STRIDE, overscan: 12 })
})
/** The rows in the DOM, each with its index in the whole list and its path split once. */
const rows = computed(() => {
  const files = detail.value?.files ?? []
  const { start, end } = range.value
  const out: Array<{ f: GitCommitFile; i: number; dir: string; name: string }> = []
  for (let i = start; i < end; i++) {
    const f = files[i]!
    out.push({ f, i, dir: dirOf(f.path), name: nameOf(f.path) })
  }
  return out
})
/** The active row is in the DOM (scrolled away from in a long list, it is not): only then can the list point at it. */
const activeDrawn = computed(() => activeIndex.value >= range.value.start && activeIndex.value < range.value.end)
/** The rows not drawn keep their room as padding, so the scrollbar is the whole list's. */
const padding = computed(() => {
  if (!windowed.value) return undefined
  const count = detail.value?.files.length ?? 0
  return { paddingTop: `${LIST_PAD + range.value.start * STRIDE}px`, paddingBottom: `${LIST_PAD + Math.max(0, count - range.value.end) * STRIDE}px` }
})

function openDiff(file: GitCommitFile) {
  if (!detail.value) return
  active.value = file.path
  threads.show(commitDiffTabId(props.path, detail.value.hash, file.path))
}

function onFilesKey(e: KeyboardEvent) {
  const files = detail.value?.files ?? []
  const at = activeIndex.value
  let next: number
  if (e.key === 'ArrowDown') next = Math.min(files.length - 1, at + 1)
  else if (e.key === 'ArrowUp') next = Math.max(0, at - 1)
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = files.length - 1
  else {
    const file = files[at]
    if (e.key === 'Enter' && file) {
      e.preventDefault()
      openDiff(file)
    }
    return
  }
  e.preventDefault()
  active.value = files[next]?.path ?? null
  const el = scroller.value
  if (windowed.value && el) {
    // The row may not be in the DOM yet: scroll by arithmetic, and the window follows.
    const to = scrollToRow({ scrollTop: el.scrollTop, viewport: el.clientHeight, listTop: view.listTop, stride: STRIDE, index: next, rowHeight: ROW_H })
    if (to !== null) el.scrollTop = to
    return
  }
  void nextTick(() => fileList.value?.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' }))
}

defineExpose({ focusFiles: () => fileList.value?.focus({ preventScroll: true }) })
</script>

<template>
  <div ref="scroller" class="commit" :class="{ 'is-stale': loading && detail }" :aria-busy="loading || undefined" @scroll.passive="onScroll">
    <div v-if="back" class="m-head"><UiIconButton :label="t('git.commit.backToLog')" class="commit__back" @click="emit('back')"><ArrowLeft /></UiIconButton><b>{{ t('git.commit.backToLog') }}</b></div>

    <div v-if="error" class="m-note" role="alert">
      <p>{{ t('git.commit.couldNotRead') }}</p>
      <p class="is-fail selectable">{{ error }}</p>
      <UiButton size="sm" @click="load">{{ t('common.actions.retry') }}</UiButton>
    </div>
    <p v-else-if="!detail" class="m-note">{{ t('git.commit.reading') }}</p>
    <template v-else>
      <div class="commit__head">
        <h2 class="m-name selectable">{{ detail.subject || t('git.noMessage') }}</h2>
        <GitLogRefs v-if="shownRefs.length" :refs="shownRefs" wrap />
        <p v-if="detail.body" class="commit__body m-second selectable">{{ detail.body }}</p>
        <dl class="commit__facts">
          <dt>{{ t('git.log.author') }}</dt>
          <dd class="m-cut selectable" :title="[detail.authorEmail ? `${detail.author} <${detail.authorEmail}>` : detail.author, fullDateTime(detail.time)].filter(Boolean).join(', ')">
            {{ detail.author }}<span class="m-quiet">{{ detail.author ? ' · ' : '' }}{{ fullDateTime(detail.time) }}</span>
          </dd>
          <template v-if="!sameCommitter">
            <dt>{{ t('git.commit.committer') }}</dt>
            <dd class="m-cut selectable" :title="`${detail.committer}, ${fullDateTime(detail.commitTime)}`">
              {{ detail.committer }}<span class="m-quiet"> · {{ fullDateTime(detail.commitTime) }}</span>
            </dd>
          </template>
          <dt>{{ t('git.log.commit') }}</dt>
          <dd class="commit__line">
            <span class="m-mono m-cut selectable" :title="detail.hash">{{ detail.hash }}</span>
            <UiIconButton size="sm" :label="t('git.commit.copyHash')" @click="log.copy(detail.hash, 'hash')"><Copy /></UiIconButton>
          </dd>
          <dt>{{ t('git.commit.parents', detail.parents.length || 1) }}</dt>
          <dd class="commit__line">
            <button v-for="p in detail.parents" :key="p" type="button" class="m-mono commit__parent" :title="t('git.commit.goToParent', { commit: p.slice(0, 7) })" @click="emit('jump', p)">{{ p.slice(0, 7) }}</button>
            <span v-if="!detail.parents.length" class="m-quiet">{{ t('git.commit.first') }}</span>
          </dd>
        </dl>
      </div>

      <div class="m-head tabular">
        <h3>{{ t('git.commit.filesChanged', detail.files.length) }}</h3>
        <span><span v-if="total.add" class="commit__add">+{{ total.add }}</span>{{ ' ' }}<span v-if="total.del" class="commit__del">−{{ total.del }}</span></span>
      </div>
      <div
        v-if="detail.files.length"
        ref="fileList"
        class="commit__files"
        role="listbox"
        tabindex="0"
        :aria-label="t('git.commit.files')"
        :aria-activedescendant="activeDrawn ? `${listId}-${activeIndex}` : undefined"
        :style="padding"
        @keydown="onFilesKey"
      >
        <div
          v-for="{ f, i, dir, name } in rows"
          :id="`${listId}-${i}`"
          :key="f.path"
          class="m-row m-row--flat commit__file"
          role="option"
          :aria-selected="f.path === active"
          :title="`${f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}\n${clickHint}`"
          @click="openDiff(f)"
        >
          <span class="m-row__t">
            <span class="m-cut commit__name" :class="{ 'is-gone': f.status[0] === 'D' }">{{ name }}</span>
            <!-- The bdi keeps "docs/" reading left to right inside the box that truncates from the left. -->
            <span v-if="dir" class="commit__dir"><bdi>{{ dir }}</bdi></span>
          </span>
          <span class="m-row__e tabular">
            <template v-if="f.additions === null">{{ binaryLabel }}</template>
            <span v-else><span v-if="f.additions" class="commit__add">+{{ f.additions }}</span>{{ ' ' }}<span v-if="f.deletions" class="commit__del">−{{ f.deletions }}</span></span>
            <span class="commit__status" :title="statusNames[f.status.charAt(0)] ?? f.status">{{ f.status[0] }}</span>
          </span>
        </div>
      </div>
      <p v-else class="m-note">
        {{ detail.parents.length > 1 ? t('git.commit.emptyMerge') : t('git.commit.empty') }}
      </p>
    </template>
  </div>
</template>

<style scoped>
.commit { flex: 1; min-height: 0; padding: 8px 0 8px 8px; overflow: hidden auto; scrollbar-gutter: stable; }
.commit.is-stale { opacity: 0.6; }
.commit__back { margin-left: -6px; }
.m-note { margin: 0; }
.m-note p { margin: 0 0 4px; }
.m-note .btn { margin-top: 4px; }
.is-fail { color: var(--ripe-error-fg); }

.commit__head { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 4px 8px 8px; font-size: var(--text-sm); line-height: var(--lh-sm); }
.commit__head h2 { margin: 0; font-size: inherit; line-height: inherit; overflow-wrap: anywhere; }
.commit__body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.commit__facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); column-gap: 16px; margin: 0; line-height: 24px; }
.commit__facts dt { color: var(--fg-subtle); }
.commit__facts dd { min-width: 0; margin: 0; }
.commit__line { display: flex; align-items: center; flex-wrap: nowrap; gap: 4px; }
.commit__parent { color: var(--accent-ink); }
.commit__parent + .commit__parent { margin-left: 8px; }
.commit__parent:hover { text-decoration: underline; text-underline-offset: 2px; }

.commit__files:focus-visible { outline: none; }
.commit__files:focus-visible .commit__file[aria-selected='true'] { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.commit__name { color: var(--fg); }
.commit__name.is-gone { text-decoration: line-through; }
.commit__dir { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; font-size: var(--text-xs); color: var(--fg-subtle); }
.commit__status { width: 12px; text-align: center; }
.commit__add { color: var(--diff-add-fg); }
.commit__del { color: var(--diff-del-fg); }
</style>
