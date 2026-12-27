<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useAssets } from '../context.ts'
import { kindOf } from '../store/index.ts'
import type { Deleted } from '../model.ts'
import { formatSize } from '../ui/format.ts'
import { reasonOf } from './places.ts'
import { useShown } from './shown.ts'
import { strings } from './strings.ts'
import { ago, agoFirst, exactly, useNow } from './when.ts'

/** What was deleted from a shared collection and can come back: one at a time, or those that are ticked. */
const props = defineProps<{ open: boolean; collectionKey: string }>()
const emit = defineEmits<{ close: [] }>()
const { host, store } = useAssets()
const showing = useShown(() => props.open)
const { Button, Checkbox, Dialog, Icon, Search } = host.components
const now = useNow()

const SEARCH_FROM = 9
/** Longer lists draw only what is in view, and a little around it. */
const WINDOW_FROM = 200
const AROUND = 8
const ICONS = { model: 'box', image: 'image', audio: 'audio-lines', video: 'film', text: 'file-text', package: 'package', other: 'file' } as const

const all = shallowRef<Deleted[] | null>(null)
const error = ref<string | null>(null)
const said = ref('')
const query = ref('')
const ticked = shallowRef<ReadonlySet<string>>(new Set())
const busy = shallowRef<ReadonlySet<string>>(new Set())
const bin = computed(() => store.sourceOf(props.collectionKey)?.bin ?? null)
/** How far the list is scrolled. */
const top = ref(0)
/** A listing asked for earlier, for another collection perhaps. */
let turn = 0

async function read() {
  const mine = ++turn
  error.value = null
  if (!bin.value) return
  try {
    const list = await bin.value.list(props.collectionKey.slice(props.collectionKey.indexOf(':') + 1))
    if (mine !== turn) return
    all.value = list
    const there = new Set(list.map(d => d.id))
    ticked.value = new Set([...ticked.value].filter(id => there.has(id)))
  } catch (e) {
    if (mine === turn) error.value = reasonOf(e)
  }
}
watch(() => [props.open, props.collectionKey] as const, ([open]) => {
  if (!open) return
  all.value = null
  query.value = said.value = ''
  ticked.value = busy.value = new Set()
  top.value = 0
  void read()
}, { immediate: true })

const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return (all.value ?? []).filter(d => words.every(w => d.name.toLowerCase().includes(w)))
})

/* ---- only what is in view */

const list = ref<HTMLElement | null>(null)
/** Of a row; measured, as the size of the text is the person's. */
const height = ref(48)
const view = ref(480)
const from = computed(() => (shown.value.length <= WINDOW_FROM ? 0 : Math.max(0, Math.min(shown.value.length - 1, Math.floor(top.value / height.value)) - AROUND)))
const to = computed(() => (shown.value.length <= WINDOW_FROM ? shown.value.length : Math.min(shown.value.length, Math.ceil((top.value + view.value) / height.value) + AROUND)))
const drawn = computed(() => shown.value.slice(from.value, to.value))
function onScroll() {
  if (list.value) top.value = list.value.scrollTop
}
watch(query, () => { if (list.value) list.value.scrollTop = top.value = 0 })
watch([all, () => shown.value.length], () => void nextTick(() => {
  const row = list.value?.querySelector<HTMLElement>('.ab-gone__row')
  if (!list.value || !row) return
  height.value = row.offsetHeight || 48
  view.value = list.value.clientHeight || 480
  onScroll()
}))

/* ---- ticking, bringing back */

let anchor: string | null = null
function tick(d: Deleted, on: boolean, range: boolean) {
  const next = new Set(ticked.value)
  const a = range && anchor ? shown.value.findIndex(x => x.id === anchor) : -1
  const b = shown.value.indexOf(d)
  const some = a < 0 ? [d] : shown.value.slice(Math.min(a, b), Math.max(a, b) + 1)
  for (const x of some) if (on) next.add(x.id); else next.delete(x.id)
  ticked.value = next
  anchor = d.id
}
/** `change` does not say whether Shift was held; the click before it does. */
let shift = false
const chosen = computed(() => shown.value.filter(d => ticked.value.has(d.id)))
const everything = computed(() => shown.value.length > 0 && chosen.value.length === shown.value.length)
const tickAll = (on: boolean) => { ticked.value = new Set(on ? shown.value.map(d => d.id) : []) }

async function restore(what: readonly Deleted[]) {
  const ids = what.map(d => d.id).filter(id => !busy.value.has(id))
  if (!ids.length) return
  const mine = turn
  busy.value = new Set([...busy.value, ...ids])
  const back = await store.restore(props.collectionKey, ids)
  if (mine !== turn && !props.open) return
  const gone = new Set(ids)
  busy.value = new Set([...busy.value].filter(id => !gone.has(id)))
  if (!back) {
    // Its toast said why; someone else may have been faster.
    void read()
    return
  }
  all.value = (all.value ?? []).filter(d => !gone.has(d.id))
  ticked.value = new Set([...ticked.value].filter(id => !gone.has(id)))
  said.value = strings.restored(ids.length, what[0]!.name)
}
</script>

<template>
  <component :is="Dialog" :open="showing" :title="strings.deleted" :width="560" @close="emit('close')">
    <p v-if="!bin" class="ab-gone__say">{{ strings.deletedLocal }}</p>
    <p v-else-if="error && !all" class="ab-gone__say" role="alert">
      {{ strings.deletedFailed }}: {{ error }}
      <component :is="Button" variant="ghost" size="sm" @click="read">{{ strings.retry }}</component>
    </p>
    <p v-else-if="!all" class="ab-gone__say" role="status">{{ strings.loading }}</p>
    <p v-else-if="!all.length" class="ab-gone__say" role="status">{{ strings.nothingDeleted }}</p>
    <div v-else class="ab-gone">
      <component :is="Search" v-if="all.length >= SEARCH_FROM || query" v-model="query" class="ab-gone__find" :label="strings.findDeleted" />
      <p v-if="!shown.length" class="ab-gone__say" role="status">{{ strings.noneDeletedFound }}</p>
      <ul v-else ref="list" class="ab-gone__list" :aria-label="strings.deleted" @scroll.passive="onScroll">
        <li v-if="from" aria-hidden="true" :style="{ height: `${from * height}px` }" />
        <li v-for="d in drawn" :key="d.id" class="ab-gone__row" :aria-busy="busy.has(d.id) || undefined">
          <component
            :is="Checkbox"
            :model-value="ticked.has(d.id)"
            :aria-label="strings.select(d.name)"
            :disabled="busy.has(d.id)"
            @click.capture="shift = $event.shiftKey"
            @update:model-value="tick(d, $event, shift)"
          />
          <component :is="Icon" :icon="d.kind === 'folder' ? 'folder' : ICONS[kindOf(d.name)]" class="ab-gone__icon" />
          <span class="ab-gone__m">
            <span class="m-cut" :title="d.name">{{ d.name }}</span>
            <span class="ab-gone__s m-cut" :title="exactly(d.at)">{{ [d.by ? strings.deletedBy(d.by, ago(d.at, now)) : agoFirst(d.at, now), d.size ? formatSize(d.size) : ''].filter(Boolean).join(' · ') }}</span>
          </span>
          <component :is="Button" variant="ghost" size="sm" class="ab-gone__do" :aria-label="strings.restoreOf(d.name)" :loading="busy.has(d.id)" @click="restore([d])">{{ strings.restore }}</component>
        </li>
        <li v-if="to < shown.length" aria-hidden="true" :style="{ height: `${(shown.length - to) * height}px` }" />
      </ul>
    </div>
    <template v-if="all?.length || said" #note>
      <component :is="Checkbox" v-if="shown.length > 1" :model-value="everything" :indeterminate="!everything && chosen.length > 0" :label="strings.selectAll" @update:model-value="tickAll" />
      <span role="status">{{ said }}</span>
    </template>
    <template #footer>
      <component :is="Button" v-if="shown.length > 1" variant="primary" :disabled="!chosen.length || chosen.every(d => busy.has(d.id))" @click="restore(chosen)">{{ strings.restoreMany(chosen.length) }}</component>
      <component :is="Button" v-else variant="secondary" @click="emit('close')">{{ strings.done }}</component>
    </template>
  </component>
</template>

<style scoped>
.ab-gone { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.ab-gone__say { color: var(--fg-muted); text-wrap: pretty; overflow-wrap: anywhere; }
/* The bar stands in the dialog's own margin. */
.ab-gone__list { max-height: min(480px, 56vh); margin: 0 -12px 0 0; padding: 0 4px 0 0; overflow: hidden auto; scrollbar-gutter: stable; list-style: none; }
.ab-gone__row { display: grid; grid-template-columns: 16px 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; min-height: var(--h-two); padding: 6px 0; }
.ab-gone__icon { width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.ab-gone__m { display: grid; grid-template-columns: minmax(0, 1fr); }
.ab-gone__s { color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.ab-gone__do { margin-right: -8px; }
</style>
