<script setup lang="ts">
import { ArrowUp, ChevronRight, RotateCw } from 'lucide-vue-next'
import type { EnvDirListing } from '~/types/ipc'
import { ENV_WORK_DIR, instanceKey, useEnvironments } from '~/stores/environments'

/**
 * The folders inside an environment, one level at a time: a breadcrumb with a parent button over
 * a list of sub-folders (git repositories marked). Click selects, double-click or Enter goes in,
 * Backspace goes up. `dir` is the folder listed, `selected` the highlighted sub-folder (or null).
 * Starts where it was left in this environment, else in ~/work, else in ~.
 */
const props = withDefaults(defineProps<{
  hostId: string
  instance: string
  /** Rows of list shown before it scrolls. */
  rows?: number
  disabled?: boolean
  /** The action on a row (shown on hover and on the selected row): "Open", "Use". */
  chooseLabel?: string
}>(), { rows: 8, disabled: false, chooseLabel: undefined })

const { t } = useI18n()
const dir = defineModel<string | null>('dir', { default: null })
const selected = defineModel<string | null>('selected', { default: null })
const emit = defineEmits<{ choose: [path: string] }>()

const envs = useEnvironments()
const listing = ref<EnvDirListing | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const listEl = ref<HTMLElement | null>(null)
const uid = useId()

let seq = 0
/** List `path`; with `fallback`, try that one when `path` can't be listed. */
async function go(path: string, fallback?: string) {
  const mine = ++seq
  loading.value = true
  error.value = null
  try {
    const l = await envs.listDir(props.hostId, props.instance, path)
    if (mine !== seq) return
    listing.value = l
    dir.value = l.dir
    selected.value = null
    lastDir.set(instanceKey(props.hostId, props.instance), l.dir)
  } catch (e) {
    if (mine !== seq) return
    if (fallback) return void go(fallback)
    error.value = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')
  } finally {
    if (mine === seq) loading.value = false
  }
}

function start() {
  listing.value = null
  const last = lastDir.get(instanceKey(props.hostId, props.instance))
  go(last ?? ENV_WORK_DIR, '~')
}
watch(() => instanceKey(props.hostId, props.instance), start, { immediate: true })

const retry = () => go(dir.value ?? listing.value?.dir ?? ENV_WORK_DIR, dir.value ? undefined : '~')
const up = () => { if (listing.value?.parent) go(listing.value.parent) }

/** "/", "home", "agent", "work": each a step back. */
const crumbs = computed(() => {
  const d = listing.value?.dir ?? dir.value
  if (!d) return []
  const parts = d.split('/').filter(Boolean)
  return [{ name: '/', path: '/' }, ...parts.map((name, i) => ({ name, path: `/${parts.slice(0, i + 1).join('/')}` }))]
})

const entries = computed(() => listing.value?.entries ?? [])
const optionId = (i: number) => `${uid}-o${i}`
const activeIndex = computed(() => entries.value.findIndex(e => e.path === selected.value))

function select(i: number) {
  const e = entries.value[i]
  if (!e) return
  selected.value = e.path
  nextTick(() => document.getElementById(optionId(i))?.scrollIntoView({ block: 'nearest' }))
}

function onKey(e: KeyboardEvent) {
  if (props.disabled) return
  const n = entries.value.length
  const i = activeIndex.value
  if (e.key === 'ArrowDown' && n) { e.preventDefault(); select(i < 0 ? 0 : Math.min(n - 1, i + 1)) }
  else if (e.key === 'ArrowUp' && n) { e.preventDefault(); select(i < 0 ? n - 1 : Math.max(0, i - 1)) }
  else if (e.key === 'Home' && n) { e.preventDefault(); select(0) }
  else if (e.key === 'End' && n) { e.preventDefault(); select(n - 1) }
  else if (e.key === 'Enter' && i >= 0) { e.preventDefault(); e.stopPropagation(); go(entries.value[i]!.path) }
  else if (e.key === 'Backspace' || (e.key === 'ArrowLeft' && e.altKey)) { e.preventDefault(); up() }
}

defineExpose({ go, focus: () => listEl.value?.focus() })
</script>

<script lang="ts">
/** Where the folder list was left, per environment (for this session). */
const lastDir = new Map<string, string>()
</script>

<template>
  <div class="fol" :class="{ 'is-disabled': disabled }" :style="{ '--rows': rows }">
    <div class="m-bar fol__bar">
      <UiIconButton :label="t('project.folders.up')" :disabled="disabled || !listing?.parent" @click="up"><ArrowUp /></UiIconButton>
      <nav class="fol__crumbs" :aria-label="t('project.folder')">
        <template v-for="(c, i) in crumbs" :key="c.path">
          <ChevronRight v-if="i > 1" aria-hidden="true" />
          <button
            type="button"
            class="fol__crumb"
            :aria-current="i === crumbs.length - 1 ? 'location' : undefined"
            :disabled="disabled"
            :title="c.path"
            @click="go(c.path)"
          >{{ c.name }}</button>
        </template>
      </nav>
      <div class="m-bar__e"><UiIconButton :label="t('common.actions.refresh')" :disabled="disabled || loading" @click="retry"><RotateCw /></UiIconButton></div>
    </div>

    <div v-if="error" class="fol__list fol__state" role="alert">
      <p class="is-fail selectable">{{ t('project.folders.failed') }} {{ error }}.</p>
      <UiButton size="sm" :disabled="disabled" @click="retry">{{ t('common.actions.retry') }}</UiButton>
    </div>
    <div v-else-if="!listing" class="fol__list" aria-busy="true"><p class="m-note">{{ t('project.folders.loading') }}…</p></div>
    <div
      v-else
      ref="listEl"
      class="fol__list"
      role="listbox"
      :aria-label="t('project.folders.list', { path: listing.dir })"
      :aria-busy="loading || undefined"
      :aria-activedescendant="activeIndex >= 0 ? optionId(activeIndex) : undefined"
      :tabindex="disabled ? -1 : 0"
      @keydown="onKey"
    >
      <div
        v-for="(e, i) in entries"
        :id="optionId(i)"
        :key="e.path"
        class="m-row"
        :class="{ 'is-on': e.path === selected }"
        role="option"
        :aria-selected="e.path === selected"
        :title="e.path"
        @click="!disabled && select(i)"
        @dblclick="!disabled && go(e.path)"
      >
        <UiFolderIcon />
        <span class="m-row__t"><span class="m-cut">{{ e.name }}</span></span>
        <span class="m-row__e">
          <span v-if="e.isGit">Git</span>
          <UiButton
            size="sm"
            variant="ghost"
            class="fol__open"
            tabindex="-1"
            :aria-label="t('project.folders.chooseNamed', { action: chooseLabel ?? t('common.actions.open'), name: e.name })"
            :disabled="disabled"
            @click.stop="emit('choose', e.path)"
          >{{ chooseLabel ?? t('common.actions.open') }}</UiButton>
        </span>
      </div>
      <p v-if="!entries.length" class="m-note">{{ t('project.folders.empty') }}</p>
      <p v-else-if="listing.truncated" class="m-note">{{ t('project.folders.truncated', { n: entries.length }) }}</p>
    </div>
  </div>
</template>

<style scoped>
/* The asked-for rows, fewer in a short window, so the dialog around it keeps its fields in view. */
.fol { --list-h: min(calc(var(--rows) * var(--h-row) + 14px), max(calc(4 * var(--h-row)), calc(100vh - 430px))); display: flex; flex-direction: column; min-width: 0; background: var(--bg-inset); border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; }
.fol.is-disabled { opacity: 0.5; }
.fol__crumbs { flex: 1; display: flex; align-items: center; min-width: 0; overflow: hidden; color: var(--fg-subtle); }
.fol__crumbs svg { flex: none; width: 14px; height: 14px; stroke-width: 1.75; }
.fol__crumb { flex: 0 1 auto; min-width: 2ch; height: 24px; padding: 0 4px; border-radius: var(--radius-xs); font-size: var(--text-sm); line-height: var(--lh-sm); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fol__crumb:hover:not(:disabled) { background: var(--bg-hover); color: var(--fg); }
.fol__crumb[aria-current] { flex-shrink: 0; color: var(--fg); }
.fol__list { box-sizing: border-box; height: var(--list-h); padding: 7px; overflow-y: auto; }
.fol__list:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.fol__open { visibility: hidden; margin: 0 -8px 0 0; }
.m-row:is(:hover, .is-on) .fol__open { visibility: visible; }
.fol__state { display: grid; place-content: center; justify-items: center; gap: 8px; padding: 16px; text-align: center; }
.fol__state p { margin: 0; max-width: 46ch; overflow-wrap: anywhere; }
</style>
