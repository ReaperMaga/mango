<script setup lang="ts">
import { Check, ChevronRight } from 'lucide-vue-next'
import { listHeight, type MenuGroup, type MenuRow } from '~/utils/menuLayout'

/**
 * Draws one of the model menu's two menus (ModelPicker.vue has what is in them and what a key or the pointer does): rows in
 * groups, over them a search field when there is one, under them a note. The focus stays on the field, or on the menu
 * itself; the marked row is its active descendant. No more than `LIMIT` of the rows is in view, the rest scrolls.
 */
const props = defineProps<{
  label: string
  groups: MenuGroup[]
  /** The rows in view while something is searched. */
  found?: MenuGroup[]
  /** The search field's words; none: no field. */
  search?: string
  query?: string
  note?: string
  /** The marked row. */
  mark: string | null
  /** The row whose menu is open beside this one. */
  opened?: string | null
  /** The menu beside it has the marked row: the one here is only where that menu belongs. */
  behind?: boolean
  up?: boolean
}>()
const emit = defineEmits<{
  'update:query': [query: string]
  /** The pointer is over a row, or between them. */
  'over': [row: MenuRow | null, e: PointerEvent]
  /** `byKeys`: pressed without a pointer (a screen reader). */
  'press': [row: MenuRow, byKeys: boolean]
  'scroll': []
  /** The search field has the focus. */
  'field': []
}>()

const { t } = useI18n()
/** A list is never higher than this. The search field takes its room from the list, so every menu ends up about as high. */
const LIMIT = 334

const uid = useId()
const el = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)
const field = ref<{ el: HTMLInputElement | null; focus: () => void } | null>(null)
const height = ref<number | null>(null)
/** How high each row was drawn last: a second line may take two lines, and a search leaves rows out. */
const heights = new Map<string, number>()

const shown = computed(() => props.found ?? props.groups)
const rows = computed(() => shown.value.flatMap(g => g.rows))
const rowId = (id: string) => `${uid}-row-${rows.value.findIndex(r => r.id === id)}`
const active = computed(() => (rows.value.some(r => r.id === props.mark) ? rowId(props.mark!) : undefined))
const rowEl = (id: string) => document.getElementById(rowId(id))

/** Gives the list its height, which it keeps while a search leaves rows out, and says how high the menu then is. */
function fit(room: number): number {
  const style = getComputedStyle(el.value!)
  const [row, two] = ['--h-row', '--h-two'].map(token => Number.parseFloat(style.getPropertyValue(token))) as [number, number]
  for (const r of rows.value) heights.set(r.id, rowEl(r.id)?.offsetHeight ?? 0)
  const lines = props.groups.flatMap(g => [
    ...(g.head ? [{ height: row, cut: row / 2 }] : []),
    // A row with a hint is cut through its name, never between the two: that would look like the end.
    ...g.rows.map(r => ({ height: heights.get(r.id) || (r.hint ? two : row), cut: r.hint ? two / 3 : row / 2 })),
  ])
  const rest = el.value!.offsetHeight - list.value!.offsetHeight
  const over = list.value!.offsetTop - Number.parseFloat(style.paddingTop)
  height.value = listHeight(lines, Math.min(LIMIT - over, room - rest))
  return rest + height.value
}
/** A row's edges within the menu. */
function edges(id: string) {
  const row = rowEl(id)
  if (!row || !list.value) return null
  const top = list.value.offsetTop - list.value.scrollTop + row.offsetTop
  return { top, bottom: top + row.offsetHeight }
}
const reveal = (id: string) => rowEl(id)?.scrollIntoView({ block: 'nearest' })
/** From the top; a row further down than that goes to the middle, and the list then begins with a whole row under its heading. */
function show(id?: string) {
  const box = list.value
  if (!box) return
  box.scrollTop = 0
  const row = id === undefined ? null : rowEl(id)
  if (!row || row.offsetTop + row.offsetHeight <= box.clientHeight) return
  const head = box.querySelector<HTMLElement>('.pop-head')?.offsetHeight ?? 0
  const middle = row.offsetTop - (box.clientHeight + head - row.offsetHeight) / 2
  const first = rows.value.map(r => rowEl(r.id)!).find(x => x.offsetTop - head >= middle) ?? row
  box.scrollTop = first.offsetTop - head
}
defineExpose({
  el, fit, edges, reveal, show,
  scrollBy: (y: number) => list.value?.scrollBy({ top: y }),
  focus: () => (field.value?.el ?? el.value)?.focus({ preventScroll: true }),
  hasFocus: () => !!el.value?.contains(document.activeElement),
})

const rowOf = (e: Event) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-row]')?.dataset.row
  return rows.value.find(r => r.id === id) ?? null
}
function onPress(e: MouseEvent) {
  const row = rowOf(e)
  if (row) emit('press', row, e.detail === 0)
}
/** Rows never take the focus: it stays where the keys go. */
function onDown(e: MouseEvent) {
  if (!(e.target as HTMLElement).closest('.m-box')) e.preventDefault()
}
</script>

<template>
  <div
    ref="el"
    class="pop mm"
    :class="{ 'is-up': up, 'is-behind': behind }"
    :role="search ? 'dialog' : 'menu'"
    :aria-label="label"
    :aria-activedescendant="search ? undefined : active"
    :aria-describedby="note ? `${uid}-note` : undefined"
    tabindex="-1"
    data-own-escape
    @pointermove="emit('over', rowOf($event), $event)"
    @mousedown="onDown"
    @click="onPress"
  >
    <UiSearch
      v-if="search"
      ref="field"
      class="pop-search"
      :model-value="query ?? ''"
      :label="search"
      role="combobox"
      aria-expanded="true"
      aria-autocomplete="list"
      :aria-controls="`${uid}-list`"
      :aria-activedescendant="active"
      @update:model-value="emit('update:query', $event)"
      @focus="emit('field')"
    />
    <div :id="`${uid}-list`" :role="search ? 'listbox' : 'presentation'" :aria-label="search ? label : undefined">
      <div ref="list" class="mm__list m-scroll" role="presentation" :style="{ height: height === null ? undefined : `${height}px` }" @scroll="emit('scroll')">
        <div v-for="(group, i) in shown" :key="group.head ?? ''" :role="group.head ? 'group' : 'presentation'" :aria-labelledby="group.head ? `${uid}-head-${i}` : undefined">
          <div v-if="group.head" :id="`${uid}-head-${i}`" class="pop-head mm__head">{{ group.head }}</div>
          <button
            v-for="row in group.rows"
            :id="rowId(row.id)"
            :key="row.id"
            type="button"
            class="pop-row"
            :class="{ 'mm__two': row.hint, 'is-active': row.id === mark, 'is-disabled': row.disabled }"
            :data-row="row.id"
            :role="search ? 'option' : row.checked === undefined ? 'menuitem' : 'menuitemradio'"
            :aria-selected="search ? !!row.checked : undefined"
            :aria-checked="search ? undefined : row.checked"
            :aria-current="row.current || undefined"
            :aria-disabled="row.disabled || undefined"
            :aria-haspopup="row.opens ? 'menu' : undefined"
            :aria-expanded="row.opens ? row.id === opened : undefined"
            :title="row.title"
            tabindex="-1"
          >
            <span v-if="row.agent || row.icon" class="pop-ic"><UiAgentIcon v-if="row.agent" :agent="row.agent" /><component :is="row.icon" v-else aria-hidden="true" /></span>
            <span class="pop-label">{{ row.name }}</span>
            <span v-if="row.aside" class="pop-aside">{{ row.aside }}</span>
            <span v-if="row.checked" class="pop-check"><Check aria-hidden="true" /></span>
            <span v-if="row.opens" class="mm__go"><ChevronRight aria-hidden="true" /></span>
            <span v-if="row.hint" class="mm__hint m-small">{{ row.hint }}</span>
          </button>
        </div>
        <div v-if="search && !rows.length" class="mm__none" role="status">{{ t('chat.picker.noMatch') }}</div>
      </div>
    </div>
    <p v-if="note" :id="`${uid}-note`" class="pop-note">{{ note }}</p>
  </div>
</template>

<style scoped>
.mm { position: fixed; z-index: 80; container-type: inline-size; }
/* The list runs to the menu's right edge, so that its scrollbar stands in the padding. The rows end before that also where nothing scrolls: WebKit keeps no room for a scrollbar that is not there. */
.mm__list { position: relative; margin-right: -8px; scroll-padding: 28px 0 14px; }
.mm__list .pop-row { width: 100cqw; }
.mm__head { position: sticky; top: 0; z-index: 1; background: var(--bg-raised); }
.mm__none { padding: 4px 8px; color: var(--fg-subtle); }

/* An agent's own name comes first: what stands at its row's end is cut before it. */
.pop-row:not(.mm__two) .pop-ic ~ .pop-label { flex: 1 0 auto; max-width: calc(100% - 56px); }
.pop-ic ~ .pop-aside { max-width: none; }
/* What stands at the row's end belongs to the name; the second line has the whole width, and wraps rather than being cut. */
.mm__two { flex-wrap: wrap; gap: 0 8px; min-height: var(--h-two); padding-top: 6px; padding-bottom: 6px; }
.mm__hint { flex: 0 0 100%; color: var(--fg-subtle); white-space: normal; }
.mm__two .pop-ic ~ .mm__hint { padding-left: 24px; }
.is-active .mm__hint { color: var(--fg-muted); }
.mm__go { display: grid; flex: none; margin-left: auto; color: var(--fg-subtle); }
.mm__go svg { width: 16px; height: 16px; stroke-width: 1.75; }
.pop-row.is-disabled { cursor: default; }
.pop-row.is-disabled :is(.mm__hint, .pop-aside) { color: inherit; }

/* The row that opened the other menu stays marked, quieter once a row in there is. */
.mm .pop-row[aria-expanded='true']:not(.is-active) { background: none; }
.mm.is-behind .pop-row.is-active, .mm .pop-row.is-disabled.is-active { background: var(--bg-hover); }
</style>
