<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import type { PluginMenuRow } from '../host.ts'
import { views as de } from '../i18n/de/views.ts'
import { views as ru } from '../i18n/ru/views.ts'
import { en, icons, views as labels } from '../views/strings.ts'
import { VIEW_TYPES, isChoice, isGroupable, propertyOf, type Collection, type View, type ViewType } from '../model.ts'
import Icon from '../ui/Icon.vue'
import { onCommit } from '../values/onCommit.ts'
import { dropClass, stepPosition, useReorder } from './reorder.ts'
import { shell } from './strings.ts'

/**
 * The collection's views. Arrows move between them, Alt+arrows reorder, F2 or a double click renames. `compact`: the
 * one shown, with the others in its menu. A right click has what can be done with one.
 */
const props = defineProps<{ collection: Collection; view: View; compact: boolean; readonly: boolean }>()
const emit = defineEmits<{ pick: [viewId: string] }>()
const { store, mango } = usePlanner()

const strip = ref<HTMLElement | null>(null)
const renaming = ref<string | null>(null)
const draft = ref('')
const views = computed(() => props.collection.views)
// Measure the whole strip inside its allocated width. Keep it mounted for remeasurement
// when a split grows, but offer a single picker instead of partly clipped tabs.
const overflow = ref(false)
const folded = computed(() => props.compact || (overflow.value && !renaming.value))
watch([strip, views, () => props.compact, renaming], ([el], _, cleanup) => {
  if (!el) { overflow.value = false; return }
  const measure = () => { overflow.value = el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 }
  const observer = new ResizeObserver(measure)
  observer.observe(el)
  measure()
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
const iconOf = (type: ViewType) => icons[type]
const nameOf = (v: View) => v.name || labels[v.type]
/** Named by Mango after what it is, in any language: another type takes another name. */
const isGiven = (v: View) => [en, de, ru].some(said => said[v.type] === v.name)

watch(() => props.view.id, () => void nextTick(() => {
  strip.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}), { immediate: true })

const reorder = useReorder({
  axis: 'x',
  container: () => strip.value,
  hold: () => mango.ui.holdOverlay(),
  onDrop: (id, position) => store.moveView(props.collection.id, id, position),
  disabled: () => props.readonly || renaming.value !== null,
})

async function rename(v: View) {
  if (props.readonly) return
  if (folded.value) {
    const name = (await mango.ui.prompt({ title: shell.viewName, value: nameOf(v) }))?.trim()
    if (name && name !== v.name) store.updateView(props.collection.id, v.id, { name })
    return
  }
  draft.value = nameOf(v)
  renaming.value = v.id
  await nextTick()
  const input = strip.value?.querySelector('input')
  input?.focus()
  input?.select()
}
function commit(save: boolean) {
  const v = views.value.find(e => e.id === renaming.value)
  renaming.value = null
  const name = draft.value.trim()
  if (save && v && name && name !== v.name) store.updateView(props.collection.id, v.id, { name })
  if (v) void nextTick(() => strip.value?.querySelector<HTMLElement>(`[data-rid="${CSS.escape(v.id)}"] [role=tab]`)?.focus())
}

onCommit(() => {
  const name = draft.value.trim()
  if (renaming.value && name) store.updateView(props.collection.id, renaming.value, { name })
})
onBeforeUnmount(() => { if (renaming.value) commit(true) })

/** A property a board groups by is not worth repeating on its cards. */
function add(type: ViewType) {
  const c = props.collection
  const groupBy = type === 'board' ? (c.properties.find(p => isChoice(p.type)) ?? c.properties.find(isGroupable))?.id ?? null : null
  let left = 3
  const columns = c.properties.map(p => ({ propertyId: p.id, visible: type === 'table' || (p.id !== groupBy && left-- > 0) }))
  const made = store.addView(c.id, { name: labels[type], type, groupBy, columns })
  if (made) {
    emit('pick', made.id)
    void nextTick(() => rename(made))
  }
}
const addRows = (): PluginMenuRow[] => VIEW_TYPES.map((type, i) => ({
  label: labels[type], icon: iconOf(type), group: i ? undefined : shell.addView, onSelect: () => add(type),
}))
function remove(v: View) {
  const at = views.value.findIndex(e => e.id === v.id)
  const next = views.value[at + 1] ?? views.value[at - 1]
  if (store.deleteView(props.collection.id, v.id) && v.id === props.view.id && next) emit('pick', next.id)
}
function viewRows(v: View): PluginMenuRow[] {
  const locked = props.readonly
  return [
    { label: shell.renameView, icon: 'pencil', kbd: 'F2', disabled: locked, onSelect: () => void rename(v) },
    {
      label: labels.showAs, icon: iconOf(v.type), disabled: locked,
      onSelect: () => {
        if (!strip.value) return
        void mango.ui.contextMenu(strip.value, VIEW_TYPES.map(type => ({
          label: labels[type], icon: iconOf(type), checked: v.type === type,
          onSelect: () => store.updateView(props.collection.id, v.id, {
            type, ...(isGiven(v) ? { name: labels[type] } : {}),
          }),
        })))
      },
    },
    {
      label: shell.duplicate, icon: 'copy', disabled: locked,
      onSelect: () => { const made = store.duplicateView(props.collection.id, v.id); if (made) emit('pick', made.id) },
    },
    { label: shell.deleteView, icon: 'trash-2', danger: true, divider: true, disabled: locked || views.value.length < 2, onSelect: () => remove(v) },
  ]
}
const menu = (v: View, at: HTMLElement | { x: number; y: number }) => void mango.ui.contextMenu(at, viewRows(v))
function openAll(e: MouseEvent) {
  void mango.ui.contextMenu(e.currentTarget as HTMLElement, [
    ...views.value.map((v): PluginMenuRow => ({ label: nameOf(v), icon: iconOf(v.type), checked: v.id === props.view.id, onSelect: () => emit('pick', v.id) })),
    ...viewRows(props.view).map((r, i) => (i ? r : { ...r, divider: true, kbd: undefined })),
  ])
}

function onKey(e: KeyboardEvent, v: View) {
  const ids = views.value.map(x => x.id)
  const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
  if (by && e.altKey) {
    const position = props.readonly ? null : stepPosition(ids, v.id, by)
    if (position) store.moveView(props.collection.id, v.id, position)
  } else if (by || e.key === 'Home' || e.key === 'End') {
    const at = e.key === 'Home' ? 0 : e.key === 'End' ? ids.length - 1 : (ids.indexOf(v.id) + by + ids.length) % ids.length
    emit('pick', ids[at]!)
    void nextTick(() => strip.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
  } else if (e.key === 'F2') void rename(v)
  else if ((e.key === 'Delete' || e.key === 'Backspace') && !props.readonly && ids.length > 1) remove(v)
  else return
  e.preventDefault()
  e.stopPropagation()
}
defineExpose({ currentRows: () => viewRows(props.view), addRows })
const groupTitle = (v: View) => {
  const p = v.groupBy ? propertyOf(props.collection, v.groupBy) : null
  return p ? `${nameOf(v)}, ${shell.groupedBy(p.name)}` : nameOf(v)
}
</script>

<template>
  <div class="pl-view-picker" :class="{ 'is-compact': compact }">
  <button v-if="folded" type="button" class="btn btn--ghost btn--sm" @keydown="onKey($event, view)" aria-haspopup="menu" :aria-label="`${shell.views}: ${nameOf(view)}`" :title="nameOf(view)" @click="openAll">
    <Icon :name="iconOf(view.type)" /><span class="pl-tab__name">{{ nameOf(view) }}</span><Icon name="chevron-down" class="btn__chev" />
  </button>
  <div v-if="!compact" ref="strip" class="pl-tabs" :class="{ 'is-measuring': folded }" :inert="folded" role="tablist" :aria-label="shell.views">
    <div
      v-for="(v, i) in views"
      :key="v.id"
      class="pl-tabs__item"
      :class="dropClass(reorder, v.id, i === views.length - 1)"
      :data-rid="v.id"
      role="presentation"
      @contextmenu.prevent.stop="menu(v, { x: $event.clientX, y: $event.clientY })"
    >
      <!-- The name itself, typed over: it looks like the tab it stands in for. -->
      <input
        v-if="renaming === v.id"
        v-model="draft"
        class="pl-tabs__input"
        :aria-label="shell.viewName"
        :size="Math.max(6, Math.min(24, draft.length + 1))"
        autocomplete="off"
        @keydown.enter.prevent.stop="commit(true)"
        @keydown.esc.prevent.stop="commit(false)"
        @blur="renaming && commit(true)"
      >
      <button
        v-else
        type="button"
        class="m-tab is-short"
        role="tab"
        :aria-selected="v.id === view.id"
        :tabindex="v.id === view.id ? 0 : -1"
        :title="groupTitle(v)"
        @pointerdown="reorder.start($event, v.id)"
        @click="emit('pick', v.id)"
        @dblclick="rename(v)"
        @keydown="onKey($event, v)"
      ><Icon :name="iconOf(v.type)" /><span class="pl-tab__name">{{ nameOf(v) }}</span></button>
    </div>
  </div>
  </div>
  <component v-if="!readonly" :is="mango.ui.components.IconButton" :label="shell.addView" aria-haspopup="menu" @click="mango.ui.contextMenu($event.currentTarget, addRows())"><Icon name="plus" /></component>
</template>

<style scoped>
.pl-view-picker { display: grid; grid-template-columns: minmax(0, 1fr); align-items: center; min-width: 0; max-width: min(480px, 40cqw); }
.pl-view-picker.is-compact { max-width: min(220px, 30cqw); }
.pl-view-picker > * { grid-area: 1 / 1; min-width: 0; }
.pl-view-picker > button { justify-self: end; max-width: 100%; }
.pl-tabs { display: flex; align-items: center; gap: 2px; overflow-x: auto; scrollbar-width: none; }
.pl-tabs.is-measuring { visibility: hidden; pointer-events: none; }
.pl-tabs::-webkit-scrollbar { display: none; }
.pl-tabs__item { position: relative; flex: none; display: flex; align-items: center; }
.pl-tabs__item.is-dragging { opacity: 0.5; }
.pl-tabs__item.is-before::before, .pl-tabs__item.is-after::after { content: ''; position: absolute; top: 4px; bottom: 4px; width: 2px; border-radius: 1px; background: var(--accent); z-index: 1; }
.pl-tabs__item.is-before::before { left: -2px; }
.pl-tabs__item.is-after::after { right: 0; }
.pl-tab__name { min-width: 0; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pl-tabs__input { height: var(--h-row); padding: 0 7px; background: var(--bg-inset); border: 1px solid var(--focus-ring); border-radius: var(--radius-sm); font-size: var(--text-sm); }
.pl-tabs__input:focus-visible { outline: none; border-radius: var(--radius-sm); }
</style>
