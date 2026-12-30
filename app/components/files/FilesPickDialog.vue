<script setup lang="ts">
import { Check, ChevronRight } from 'lucide-vue-next'
import { fileLook } from '~/plugin-host/fileHooks'
import { useFiles } from '~/stores/files'
import { useWorkspace } from '~/stores/workspace'
import { useFileFind } from '~/composables/useFileFind'
import { nameOf, parentOf } from '~/utils/fileOps'
import { baseName, withTrailingSep } from '~/utils/paths'

/**
 * Choosing files of a remote project, in place of the system's dialog, which only knows this computer: its folders one
 * at a time, or any file by part of its name. A click takes a file or puts it back, across folders and searches; a
 * double-click or Enter takes it and is done. `close` hands over absolute paths, none when it was cancelled.
 */
const props = defineProps<{ title: string; root: string; dir: string }>()
const emit = defineEmits<{ close: [paths: string[]] }>()

const { t } = useI18n()
const files = useFiles()
const ws = useWorkspace()

const list = ref<HTMLElement | null>(null)
const dir = ref(props.dir)
const chosen = ref<string[]>([])

const project = computed(() => ws.openProjects.find(p => p.path === props.root)?.name ?? baseName(props.root))
const state = computed(() => files.treeOf(props.root).dirs[dir.value] ?? null)
const find = useFileFind(computed(() => props.root), () => false)
const finding = computed(() => !!find.query.value.trim())

/** The folders down to the one shown, the project first. */
const crumbs = computed(() => {
  const parts = dir.value.split('/').filter(Boolean)
  return [{ name: project.value, dir: '' }, ...parts.map((name, i) => ({ name, dir: parts.slice(0, i + 1).join('/') }))]
})

interface Row { path: string; name: string; folder: string; isDir: boolean; quiet: boolean; icon: Component | null }
const rows = computed<Row[]>(() => {
  const row = (path: string, isDir: boolean, quiet: boolean, folder: string): Row => {
    const name = nameOf(path)
    return { path, name, folder, isDir, quiet, icon: isDir ? null : fileLook({ projectPath: props.root, path, name, isDir, open: false }).icon }
  }
  if (finding.value) return find.results.value.map(p => row(p, false, false, parentOf(p)))
  return (state.value?.entries ?? []).map(e => row(e.path, e.isDir, e.ignored, ''))
})

/** What the line under the search says while a name is typed. */
const status = computed(() => {
  if (find.searching.value) return t('files.find.searching')
  if (find.partial.value) return t('files.find.partial')
  return rows.value.length ? t('files.pick.found', rows.value.length) : t('files.find.none')
})

/* The row that was pressed is gone with its folder: the first of the next one has the focus, once there is one. */
const landing = ref(false)
function open(to: string) {
  dir.value = to
  landing.value = true
  files.showDir(props.root, to)
}
watch([landing, rows], async () => {
  if (!landing.value || !state.value?.entries) return
  landing.value = false
  await nextTick()
  if (list.value) list.value.scrollTop = 0
  focusRow(0)
})
files.showDir(props.root, dir.value)
/* The folder went away meanwhile. */
watch(state, (s) => { if (!s && dir.value) open(parentOf(dir.value)) })

function toggle(path: string) {
  chosen.value = chosen.value.includes(path) ? chosen.value.filter(p => p !== path) : [...chosen.value, path]
}
function press(row: Row) {
  if (row.isDir) open(row.path)
  else toggle(row.path)
}
function done(last?: string) {
  const all = last && !chosen.value.includes(last) ? [...chosen.value, last] : chosen.value
  if (all.length) emit('close', all.map(p => withTrailingSep(props.root) + p))
}

function focusRow(i: number) {
  const all = list.value?.querySelectorAll<HTMLElement>('.m-row')
  all?.[Math.max(0, Math.min(i, all.length - 1))]?.focus()
}
const search = ref<{ focus: () => void } | null>(null)
/* It is there only while it is open, so UiDialog never sees it open and leaves the focus to us. */
onMounted(async () => { await nextTick(); search.value?.focus() })
function onKey(e: KeyboardEvent, row: Row, i: number) {
  if (e.key === 'ArrowDown') focusRow(i + 1)
  else if (e.key === 'ArrowUp') { if (i) focusRow(i - 1); else search.value?.focus() }
  else if (e.key === 'ArrowRight' && row.isDir) open(row.path)
  else if ((e.key === 'ArrowLeft' || e.key === 'Backspace') && !finding.value) { if (dir.value) open(parentOf(dir.value)) }
  else if (e.key === 'Enter' && !row.isDir) done(row.path)
  else return
  e.preventDefault()
}
</script>

<template>
  <UiDialog open front flush :title="title" :width="560" :height="520" @close="emit('close', [])">
    <div class="fd">
      <div class="fd__top">
        <UiSearch ref="search" v-model="find.query.value" :label="t('files.find.label')" @keydown.down.prevent="focusRow(0)" />
        <p v-if="finding" class="fd__line" role="status">{{ status }}</p>
        <nav v-else class="fd__line" :aria-label="t('files.pick.path')">
          <template v-for="(c, i) in crumbs" :key="c.dir">
            <span v-if="i" aria-hidden="true">/</span>
            <span v-if="i === crumbs.length - 1" class="fd__here" aria-current="location">{{ c.name }}</span>
            <button v-else type="button" class="fd__crumb" @click="open(c.dir)">{{ c.name }}</button>
          </template>
        </nav>
      </div>
      <div ref="list" class="fd__list m-scroll" role="group" :aria-label="title">
        <button
          v-for="(row, i) in rows"
          :key="row.path"
          type="button"
          class="m-row"
          :class="{ 'is-on': chosen.includes(row.path) }"
          :aria-pressed="row.isDir ? undefined : chosen.includes(row.path)"
          :title="row.path"
          @click="press(row)"
          @dblclick="!row.isDir && done(row.path)"
          @keydown="onKey($event, row, i)"
        >
          <UiFolderIcon v-if="row.isDir" /><component :is="row.icon" v-else aria-hidden="true" />
          <span class="m-row__t"><span class="m-cut" :class="row.quiet ? 'm-quiet' : 'fd__name'">{{ row.name }}</span><span v-if="row.folder" class="fd__dir"><bdi>{{ row.folder }}</bdi></span></span>
          <span class="m-row__e"><ChevronRight v-if="row.isDir" aria-hidden="true" /><Check v-else-if="chosen.includes(row.path)" class="fd__check" aria-hidden="true" /></span>
        </button>
        <template v-if="!finding">
          <div v-if="state?.error" class="fd__fail" role="alert">
            <p class="m-note">{{ t('files.tree.unreadable') }}<span class="fd__why selectable">{{ state.error }}</span></p>
            <UiButton @click="open(dir)">{{ t('common.actions.retry') }}</UiButton>
          </div>
          <p v-else-if="!state?.entries" class="m-note" role="status">{{ t('common.actions.loading') }}</p>
          <p v-else-if="!rows.length" class="m-note">{{ t('files.tree.emptyFolder') }}</p>
          <p v-else-if="state.truncated" class="m-note m-small">{{ t('files.tree.truncated') }}</p>
        </template>
      </div>
    </div>
    <template v-if="chosen.length" #note><span :title="chosen.join('\n')" role="status">{{ t('files.pick.chosen', chosen.length) }}</span></template>
    <template #footer>
      <UiButton variant="ghost" @click="emit('close', [])">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" :disabled="!chosen.length" @click="done()">{{ t('common.actions.choose') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.fd { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.fd__top { flex: none; padding: 16px 23px 4px; }
.fd__line { display: flex; flex-wrap: wrap; align-items: center; gap: 0 4px; min-height: var(--h-row); margin: 4px 0 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.fd__crumb { border-radius: var(--radius-xs); color: var(--fg-muted); overflow-wrap: anywhere; }
.fd__crumb:hover { color: var(--fg); text-decoration: underline; text-underline-offset: 3px; }
.fd__here { color: var(--fg); overflow-wrap: anywhere; }
.fd__list { flex: 1; padding: 0 7px 12px 15px; }
/* A folder can hold thousands: only those in view are laid out. */
.fd__list > .m-row { content-visibility: auto; contain-intrinsic-block-size: auto var(--h-row); }
.fd__name { color: var(--fg); }
.fd__dir { flex: 1 1 0; min-width: 0; direction: rtl; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-xs); color: var(--fg-subtle); }
.fd__fail { padding: 4px 8px; }
.fd__fail > .m-note { padding: 0 0 8px; }
.fd__why { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); }
.m-row__e > .fd__check { color: var(--accent-ink); }
</style>
