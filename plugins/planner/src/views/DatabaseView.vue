<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { fileInfo } from '../attachments.ts'
import { usePlanner } from '../context.ts'
import { formatTag } from '../i18n/language.ts'
import { itemMenu } from '../item/itemMenu.ts'
import { itemWord, localDate, propertyOf, valueOf, type Collection, type DateValue, type Item, type View } from '../model.ts'
import type { Group, QueryResult } from '../query.ts'
import { strings } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import { fullDate, moment } from '../values/dates.ts'
import ValueView from '../values/ValueView.vue'
import BoardCard from './board/BoardCard.vue'
import { monthDays, shiftMonth, span } from './schedule.ts'
import { views } from './strings.ts'

const props = defineProps<{
  collection: Collection
  view: View
  result: QueryResult
  readonly: boolean
  search?: string
  openItemId?: string | null
}>()
const emit = defineEmits<{ open: [id: string] }>()
const planner = usePlanner()
const { store, mango } = planner
const { Button, IconButton, Select } = mango.ui.components
const root = ref<HTMLElement>()
const addLabel = computed(() => views.newItem(itemWord(props.collection, 1)))
const visible = computed(() => props.view.columns.flatMap(c => c.visible ? propertyOf(props.collection, c.propertyId) ?? [] : []))

function preview(item: Item) {
  for (const p of visible.value) {
    if (p.type !== 'files') continue
    for (const file of (valueOf(item, p) as readonly string[] | null) ?? []) {
      const image = fileInfo(file)?.preview
      if (image) return image
    }
  }
  return undefined
}

const scheduled = computed(() => props.view.type === 'calendar' || props.view.type === 'timeline')
const dates = computed(() => props.collection.properties.filter(p => p.type === 'date'))
const field = computed(() => dates.value.find(p => p.id === props.view.dateProperty) ?? dates.value[0])
const today = computed(() => localDate(store.now.value))
const month = ref(shiftMonth(today.value, 0))
const monthName = computed(() => moment(month.value).toLocaleDateString(formatTag(), { month: 'long', year: 'numeric' }))
const expanded = ref(new Set<string>())
const perDay = 4
watch(month, () => expanded.value.clear())
function expand(day: string) {
  if (expanded.value.has(day)) expanded.value.delete(day)
  else expanded.value.add(day)
}
const days = computed(() => monthDays(month.value, props.view.type === 'calendar'))
const weekdays = computed(() => days.value.slice(0, 7).map(d => moment(d).toLocaleDateString(formatTag(), { weekday: 'short' })))
const grid = computed(() => ({
  minWidth: 144 + days.value.length * 20 + 'px',
  gridTemplateColumns: '144px repeat(' + days.value.length + ', minmax(20px, 1fr))',
}))

function setDate(id: string) {
  store.updateView(props.collection.id, props.view.id, { dateProperty: id })
}
function addDate() {
  const p = store.addProperty(props.collection.id, { name: strings.propertyTypes.date, type: 'date' })
  if (p) setDate(p.id)
}

function schedule(group: Group) {
  const cells = days.value.map(day => ({ day, items: [] as Item[] }))
  const unscheduled: Item[] = []
  const bars: { item: Item; start: number; end: number; date: DateValue }[] = []
  for (const item of group.items) {
    const date = field.value && valueOf(item, field.value) as DateValue | null
    if (!date) { unscheduled.push(item); continue }
    const range = span(date, days.value)
    if (!range) continue
    const [start, end] = range
    if (props.view.type === 'timeline') bars.push({ item, start, end, date })
    else for (let d = start; d <= end; d++) cells[d]!.items.push(item)
  }
  return { cells, bars, unscheduled }
}
const sections = computed(() => props.result.groups.filter(g => !g.hidden).map(group => ({
  group, plan: scheduled.value && field.value && !group.collapsed ? schedule(group) : null,
})))
function groupName(g: Group) {
  return g.name || (g.key === 'true' ? strings.checked : g.key === 'false' ? strings.unchecked : strings.noGroup(props.result.groupBy?.name ?? ''))
}
function toggle(group: Group) {
  const ids = props.view.collapsedGroups
  store.updateView(props.collection.id, props.view.id, { collapsedGroups: group.collapsed ? ids.filter(k => k !== group.key) : [...ids, group.key] })
}

async function newItem(group?: string, day?: string) {
  if (props.readonly) return
  const p = scheduled.value && field.value
  const start = day ?? (today.value.startsWith(month.value.slice(0, 7)) ? today.value : month.value)
  const item = await store.createItem(props.collection.id, {
    viewId: props.view.id, group, ...(p ? { values: { [p.id]: { start } } } : {}),
  })
  if (item) emit('open', item.id)
}

const selected = ref(new Set<string>())
watch(() => props.result, result => {
  const known = new Set(result.items.map(i => i.id))
  for (const id of selected.value) if (!known.has(id)) selected.value.delete(id)
})
function pick(item: Item, e: MouseEvent) {
  if (e.ctrlKey || e.metaKey || e.shiftKey) {
    if (selected.value.has(item.id)) selected.value.delete(item.id)
    else selected.value.add(item.id)
  } else {
    selected.value.clear()
    emit('open', item.id)
  }
}
function menu(e: MouseEvent, item: Item) {
  void itemMenu(planner, props.collection, selected.value.has(item.id) ? [...selected.value] : [item.id],
    { x: e.clientX, y: e.clientY }, { readonly: props.readonly, open: id => emit('open', id), propertyId: props.view.groupBy })
}
function attrs(item: Item) {
  return {
    class: { 'pl-record': true, 'is-active': props.openItemId === item.id || selected.value.has(item.id) },
    title: item.title || strings.untitled,
    'aria-pressed': selected.value.has(item.id),
    onClick: (e: MouseEvent) => pick(item, e),
    onContextmenu: (e: MouseEvent) => { e.preventDefault(); menu(e, item) },
  }
}
function focus() {
  const el = root.value
  if (el) (el.querySelector<HTMLElement>('.pl-record.is-active') ?? el.querySelector<HTMLElement>('.pl-record') ?? el).focus()
}
function navigate(e: KeyboardEvent) {
  if (e.key === 'Escape' && selected.value.size) {
    selected.value.clear()
    e.stopPropagation()
    return
  }
  const elements = [...root.value!.querySelectorAll<HTMLElement>('.pl-record')]
  const i = elements.indexOf(e.target as HTMLElement)
  if (i < 0) return
  const next = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? i + 1
    : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? i - 1
    : e.key === 'Home' ? 0 : e.key === 'End' ? elements.length - 1 : null
  if (next === null) return
  e.preventDefault()
  elements[next]?.focus()
}
defineExpose({ newItem, focus, selectedIds: () => [...selected.value] })
</script>

<template>
  <div ref="root" class="pl-records" tabindex="-1" @keydown="navigate">
    <div v-if="scheduled" class="pl-period">
      <template v-if="field">
        <component :is="IconButton" :label="views.prev" @click="month = shiftMonth(month, -1)"><Icon name="chevron-left" /></component>
        <span class="pl-month" aria-live="polite">{{ monthName }}</span>
        <component :is="IconButton" :label="views.next" @click="month = shiftMonth(month, 1)"><Icon name="chevron-right" /></component>
        <component :is="Button" size="sm" variant="ghost" @click="month = shiftMonth(today, 0)">{{ views.today }}</component>
        <component :is="Select" class="pl-date-field" :disabled="readonly || dates.length < 2" :label="strings.propertyTypes.date"
          :model-value="field.id" :options="dates.map(p => ({ label: p.name, value: p.id }))" @update:model-value="setDate" />
      </template>
      <template v-else>
        <span>{{ views.noDateField }}</span>
        <component v-if="!readonly" :is="Button" size="sm" @click="addDate">{{ views.addDate }}</component>
      </template>
    </div>

    <section v-for="{ group, plan } in sections" :key="group.key">
      <button v-if="result.groupBy" type="button" class="pl-section" :disabled="readonly" :aria-expanded="!group.collapsed" @click="toggle(group)">
        <Icon :name="group.collapsed ? 'chevron-right' : 'chevron-down'" />
        <span class="m-cut">{{ groupName(group) }}</span><span class="pl-count">{{ group.items.length }}</span>
      </button>
      <template v-if="!group.collapsed">
        <template v-if="plan">
          <div v-if="view.type === 'calendar'" class="pl-calendar">
            <span v-for="name in weekdays" :key="name" class="pl-weekday">{{ name }}</span>
            <div v-for="{ day, items } in plan.cells" :key="day" class="pl-day" :class="{ 'is-adjacent': day.slice(0, 7) !== month.slice(0, 7) }">
              <button type="button" class="pl-day-number" :disabled="readonly" :class="{ 'is-today': day === today }"
                :title="fullDate(day)" :aria-label="readonly ? fullDate(day) : views.newItemOn(itemWord(collection, 1), fullDate(day))" @click="newItem(group.key, day)">
                {{ Number(day.slice(-2)) }}<Icon v-if="!readonly" name="plus" />
              </button>
              <button v-for="item in expanded.has(day) ? items : items.slice(0, perDay)" :key="item.id" type="button" v-bind="attrs(item)" class="pl-event m-cut">
                {{ item.title || strings.untitled }}
              </button>
              <button v-if="items.length > perDay" type="button" class="pl-more" :aria-expanded="expanded.has(day)" @click="expand(day)">
                {{ expanded.has(day) ? views.less : views.more(items.length - perDay) }}
              </button>
            </div>
          </div>
          <div v-else class="pl-timeline">
            <div class="pl-track" :style="grid">
              <span class="pl-track-name m-cut">{{ itemWord(collection, 2) }}</span>
              <button v-for="day in days" :key="day" type="button" :disabled="readonly" :title="fullDate(day)" :class="{ 'is-today': day === today }" @click="newItem(group.key, day)">{{ Number(day.slice(-2)) }}</button>
            </div>
            <button v-for="{ item, date, start, end } in plan.bars" :key="item.id" type="button" class="pl-track" :style="grid" v-bind="attrs(item)">
              <span class="pl-track-name m-cut">{{ item.title || strings.untitled }}</span>
              <span class="pl-duration" :style="{ gridColumn: (start + 2) + ' / ' + (end + 3) }" :title="date.start + (date.end ? ' – ' + date.end : '')" />
            </button>
            <p v-if="!plan.bars.length" class="pl-count">{{ views.noItems }}</p>
          </div>
          <div v-if="plan.unscheduled.length" class="pl-section">{{ views.noDate }} <span class="pl-count">{{ plan.unscheduled.length }}</span></div>
        </template>

        <div v-if="view.type === 'gallery'" class="pl-gallery">
          <button v-for="item in group.items" :key="item.id" type="button" v-bind="attrs(item)">
            <img v-if="preview(item)" :src="preview(item)" alt="">
            <BoardCard :collection="collection" :view="view" :item="item" />
          </button>
        </div>
        <template v-else>
          <button v-for="item in plan?.unscheduled ?? group.items" :key="item.id" type="button" class="pl-list-entry" v-bind="attrs(item)">
            <Icon :name="item.icon || 'file-text'" />
            <span class="pl-title m-cut">{{ item.title || strings.untitled }}</span>
            <span v-for="p in visible" :key="p.id" :title="p.name" class="pl-cell"><ValueView :property="p" :item="item" quiet /></span>
          </button>
        </template>
        <button v-if="!readonly" type="button" class="pl-list-entry pl-create" @click="newItem(group.key)"><Icon name="plus" />{{ addLabel }}</button>
      </template>
    </section>
  </div>
</template>

<style scoped>
.pl-records { overflow: auto; overscroll-behavior: contain; font-size: var(--text-sm); line-height: var(--lh-sm); font-variant-numeric: tabular-nums; }
.pl-records:focus-visible { outline: none; }
.pl-records button:focus-visible { outline-offset: -2px; }
.pl-section, .pl-list-entry, .pl-period { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 16px; }
.pl-section, .pl-month { font-weight: var(--strong); }
.pl-count, .pl-cell, .pl-list-entry > .pl-icon, .pl-create, .pl-weekday, .is-adjacent { color: var(--fg-subtle); }
.pl-count, .pl-cell, .pl-weekday, .pl-day, .pl-track { font-size: var(--text-xs); }
.pl-count { font-weight: 400; }
.pl-list-entry, .pl-track, .pl-period, .pl-day { border-bottom: 1px solid var(--line); }
.pl-title { flex: 1; min-width: 90px; text-align: left; }
.pl-cell { min-width: 0; max-width: 22%; }
.pl-cell:empty { display: none; }
.pl-create { border-bottom: none; }
.pl-records button:is(.pl-record, .pl-section, .pl-create, .pl-day-number, .pl-track > button):enabled:hover { background: var(--bg-hover); }
.pl-records button.pl-record.is-active { background: var(--bg-active); }
.pl-gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(224px, 100%), 1fr)); gap: 12px; padding: 12px 16px; }
.pl-gallery button { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--line); border-radius: var(--radius-sm); text-align: left; overflow: hidden; }
.pl-gallery img { width: 100%; height: 128px; object-fit: cover; }
.pl-gallery :deep(.pl-card) { width: 100%; padding: 12px; background: transparent; border: none; }
.pl-period { position: sticky; left: 0; flex-wrap: wrap; padding-inline: 8px; gap: 4px; }
.pl-month { min-width: 120px; text-align: center; }
.pl-date-field { max-width: 180px; margin-left: auto; }
.pl-calendar { display: grid; grid-template-columns: repeat(7, minmax(60px, 1fr)); }
.pl-weekday { padding: 4px 8px; text-align: right; }
.pl-day { min-height: 92px; border-top: 1px solid var(--line); border-bottom: none; padding: 3px; }
.pl-day:not(:nth-child(7n)) { border-right: 1px solid var(--line); }
.is-adjacent { background: var(--bg-inset); }
.pl-day-number { display: flex; align-items: center; flex-direction: row-reverse; justify-content: space-between; width: 100%; padding: 2px 6px; border-radius: var(--radius-xs); }
.pl-day-number .pl-icon { opacity: 0; }
.pl-day-number:is(:hover, :focus-visible) .pl-icon { opacity: 1; }
.pl-event { display: block; width: 100%; border-radius: var(--radius-xs); margin-top: 2px; padding: 1px 5px; background: var(--bg-hover); color: var(--fg); text-align: left; }
.pl-more { width: 100%; padding: 2px; color: var(--fg-muted); }
.pl-more:hover { background: var(--bg-hover); }
.pl-event:hover { color: var(--accent-ink); }
.is-today { color: var(--accent-ink); font-weight: var(--strong); background: var(--bg-active); }
.pl-timeline { overflow: auto; }
.pl-track { display: grid; align-items: center; width: 100%; min-height: var(--h-row); }
.pl-track-name { position: sticky; left: 0; background: var(--paint-sheet); padding: 4px 8px; text-align: left; max-width: 144px; }
.pl-track > button { height: 100%; color: var(--fg-muted); }
.pl-duration { height: 12px; margin-inline: 2px; background: var(--accent); border-radius: var(--radius-sm); }
.pl-timeline p { padding: 8px 16px; }
</style>
