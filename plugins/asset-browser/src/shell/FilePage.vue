<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import AssetDetails from '../dialogs/AssetDetails.vue'
import type { Entry } from '../model.ts'
import FilePreview from '../preview/FilePreview.vue'
import { strings } from '../strings.ts'
import FileName from '../ui/FileName.vue'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import { keep } from '../ui/keep.ts'
import { inTextField } from '../ui/keys.ts'
import { anyLayerOpen } from '../ui/layers.ts'
import type { Actions } from './actions.ts'
import { usePreview } from './preview.ts'

/** A file with all the room there is: over the list it was opened from, or in a tab of its own (`own`), where there is no way back. */
const props = defineProps<{
  collectionKey: string
  entry: Entry
  /** The files it stands among, in their order. */
  among: readonly Entry[]
  own: boolean
  width: number
  actions: Actions
}>()
const emit = defineEmits<{ go: [entry: Entry]; back: []; removed: [next: Entry | null] }>()
const host = useHost()
const { Button, IconButton } = host.components
const { bound, learned } = usePreview(() => props.collectionKey, () => props.entry, 'page')

const at = computed(() => props.among.findIndex(e => e.id === props.entry.id))
const beside = (by: number) => (at.value < 0 ? null : props.among[at.value + by] ?? null)
function step(by: number) {
  const next = beside(by)
  if (next) emit('go', next)
}

/** Below this the details take the preview's place: then they are asked for file by file. */
const narrow = computed(() => props.width < 640)
const kept = keep(host, 'pageDetails', false)
const instead = ref(false)
const details = computed({ get: () => (narrow.value ? instead : kept).value, set: (on) => { (narrow.value ? instead : kept).value = on } })
watch(() => props.entry.id, () => {
  instead.value = false
  // The button that led to the last one is off now and has lost the focus: the keys go on here.
  void nextTick(() => { if (document.activeElement?.matches('body, :disabled')) focus() })
})
const roomy = computed(() => props.width >= 520)

const root = ref<HTMLElement | null>(null)
const more = ref<{ $el: HTMLElement } | null>(null)
function menu(at: HTMLElement | { x: number; y: number }) {
  const { entry } = props
  void host.menu(at, [
    ...(props.own ? [{ label: strings.showInCollection, icon: 'folder-open', onSelect: () => emit('back') }] : []),
    ...props.actions.rows([entry], { rename: e => void props.actions.rename(e), removed: () => emit('removed', beside(1) ?? beside(-1)) })
      .filter(r => !props.own || r.label !== strings.openTab),
  ])
}

function onKey(e: KeyboardEvent) {
  // The stage uses arrows itself where it can: then it took them.
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || inTextField(e.target) || anyLayerOpen()) return
  if (e.key === 'ArrowLeft') step(-1)
  else if (e.key === 'ArrowRight') step(1)
  else if (e.altKey) return
  else if (e.key === 'Escape' && !props.own) emit('back')
  else if (e.key === 'F2') void props.actions.rename(props.entry)
  else if (e.key === 'Delete' && props.actions.editable()) {
    emit('removed', beside(1) ?? beside(-1))
    void props.actions.remove([props.entry.id])
  } else return
  e.preventDefault()
  e.stopPropagation()
}
const focus = () => root.value?.focus({ preventScroll: true })
onMounted(() => void nextTick(focus))
defineExpose({ focus })
</script>

<template>
  <section ref="root" class="ab-page" tabindex="-1" :aria-label="entry.name" @keydown="onKey">
    <header class="m-bar">
      <component :is="IconButton" v-if="!own" :label="strings.back" shortcut="Esc" @click="emit('back')"><Icon name="arrow-left" /></component>
      <h2 class="ab-page__name" :class="{ 'is-first': own }" :title="entry.name"><FileName :name="entry.name" /></h2>
      <div class="m-bar__e">
        <template v-if="among.length > 1 && at >= 0">
          <span v-if="roomy" class="ab-page__at tabular">{{ strings.position(at + 1, among.length) }}</span>
          <component :is="IconButton" :label="strings.previous" shortcut="Alt+←" :disabled="!beside(-1)" @click="step(-1)"><Icon name="chevron-left" /></component>
          <component :is="IconButton" :label="strings.next" shortcut="Alt+→" :disabled="!beside(1)" @click="step(1)"><Icon name="chevron-right" /></component>
          <span class="m-bar__sep" aria-hidden="true" />
        </template>
        <component :is="IconButton" :label="strings.details" :active="details" @click="details = !details"><Icon name="info" /></component>
        <component :is="IconButton" ref="more" :label="strings.more" aria-haspopup="menu" @click="more && menu(more.$el)"><Icon name="ellipsis" /></component>
        <component :is="IconButton" v-if="host.where === 'dashboard' && !roomy" :label="strings.save" @click="actions.saveFrom($event.currentTarget, [entry])"><Icon name="download" /></component>
        <component :is="Button" v-else size="sm" class="ab-page__save" :aria-haspopup="actions.savesTo()" @click="actions.saveFrom($event.currentTarget, [entry])">{{ strings.save }}</component>
      </div>
    </header>
    <div class="ab-page__body">
      <div v-show="!(details && narrow)" class="ab-page__stage"><FilePreview v-if="bound" v-bind="bound" :visible="!(details && narrow)" :importable="actions.unpacks(entry)" @info="learned" @import="actions.unpack(entry)" /></div>
      <aside v-if="details" class="ab-page__details m-scroll" :class="{ 'is-all': narrow }" :aria-label="strings.details">
        <AssetDetails :collection-key="collectionKey" :entry="entry" />
      </aside>
    </div>
  </section>
</template>

<style scoped>
.ab-page { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--paint-sheet); }
.ab-page:focus-visible { outline: none; }
.ab-page__name { flex: 0 1 auto; min-width: 0; margin: 0 8px 0 6px; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); }
.ab-page__name.is-first { margin-left: 8px; }
.ab-page__at { padding: 0 6px; color: var(--fg-subtle); font-size: var(--text-xs); white-space: nowrap; }
.ab-page__save { margin-left: 6px; }
.ab-page__body { flex: 1; display: flex; min-width: 0; min-height: 0; }
.ab-page__stage { flex: 1; display: flex; min-width: 0; min-height: 0; }
.ab-page__details { flex: none; width: 320px; padding: 8px 0 8px 8px; border-left: 1px solid var(--line-soft); }
.ab-page__details.is-all { flex: 1; border-left: 0; }
</style>
