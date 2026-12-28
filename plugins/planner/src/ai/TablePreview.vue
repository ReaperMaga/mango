<script setup lang="ts">
import { computed } from 'vue'
import { usePlanner } from '../context.ts'
import { valueOf, valueText, type Property } from '../model.ts'
import type { Context } from './target.ts'
import type { Table } from './draft.ts'

/** `placed`: it stands in a page's text, whose editor must not take its keys. */
const props = defineProps<{ table: Table; current?: Context; placed?: boolean }>()
const emit = defineEmits<{ leave: [] }>()
function onKey(e: KeyboardEvent) {
  if (!props.placed) return
  e.stopPropagation()
  if (e.key === 'Escape') emit('leave')
}
const { Input, Checkbox, Textarea, Select } = usePlanner().mango.ui.components
const fields = computed(() => {
  const used = new Set(props.table.rows.flatMap(r => Object.keys(r.values)))
  return [
    ...props.current?.collection?.properties.filter(p => used.has(p.name)).map(p => ({
      key: p.name, name: p.name, type: p.type, options: p.type === 'person' ? props.current?.people?.[p.id]?.map(person => person.name) ?? [] : p.options.map(o => o.name), include: true, original: p,
    })) ?? [],
    ...props.table.columns.map(c => ({ ...c, original: undefined })),
  ]
})
const groups = computed(() => [
  ...props.current?.collection?.properties.map(p => ({ name:p.name,key:p.name,type:p.type,include:true })) ?? [],
  ...props.table.columns,
].filter(p => p.include && ['select','multiSelect','checkbox','status'].includes(p.type)).map(p => ({value:p.key,label:p.name})))
const size = computed(() => {
  const count = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's')
  const { rows, columns, views } = props.table
  return [count(rows.length, 'row'), count(columns.length, 'new column'), ...(views.length ? [count(views.length, 'view')] : [])].join(' · ')
})
function previous(index: number, prop?: Property) {
  const row = props.current!.rows[index - 1]!
  return prop ? valueText(valueOf(row, prop),prop) : row.title
}
</script>

<template>
  <div class="table-preview" :class="{ placed }" @keydown="onKey" @copy="placed && $event.stopPropagation()" @cut="placed && $event.stopPropagation()" @paste="placed && $event.stopPropagation()">
    <strong v-if="current">{{ table.name }}</strong>
    <div v-else class="field">
      <Checkbox v-model="table.include" :aria-label="'Create ' + table.name" />
      <Input v-model="table.name" :disabled="!table.include" aria-label="Database name" class="name" />
    </div>
    <template v-if="table.include">
      <component :is="placed ? 'details' : 'div'" class="parts">
      <component :is="placed ? 'summary' : 'span'" class="hint">{{ size }}</component>
      <div v-for="column in table.columns" :key="column.key" class="field">
        <Checkbox v-model="column.include" :aria-label="'Add ' + column.name" />
        <Input v-model="column.name" row :disabled="!column.include" aria-label="Column name" />
        <span class="hint">{{ column.type }}{{ column.options.length ? ' · ' + column.options.join(' · ') : '' }}</span>
      </div>
      <div v-for="(view,i) in table.views" :key="i" class="field">
        <Checkbox v-model="view.include" :aria-label="'Create view ' + view.name" />
        <span class="view-type">{{ view.type }}</span>
        <Input v-model="view.name" row :disabled="!view.include" aria-label="View name" />
        <template v-if="view.type === 'board'">
          <span class="hint group">Group by</span>
          <Select v-model="view.groupBy" row :options="groups" :disabled="!view.include" label="Group by" />
        </template>
      </div>
      </component>
      <span v-if="table.rows.some(r => r.index)" class="hint">Select the updates you want. Previous values appear above each change.</span>
      <div v-if="table.rows.length" class="scroll">
        <table>
          <thead><tr><th /><th>Title</th><th v-for="f in fields" :key="f.key">{{ f.name }}</th></tr></thead>
          <tbody>
            <tr v-for="(row,i) in table.rows" :key="i">
              <td><Checkbox v-model="row.include" :aria-label="'Include row ' + (i+1)" /></td>
              <td>
                <span v-if="row.index" class="hint">{{ previous(row.index) }}</span>
                <Input v-if="!row.index || row.title" v-model="row.title" row aria-label="Row title" />
              </td>
              <td v-for="f in fields" :key="f.key">
                <template v-if="Object.hasOwn(row.values,f.key)">
                  <span v-if="row.index && f.original" class="hint">{{ previous(row.index, f.original) || 'Empty' }}</span>
                  <Select v-if="f.type === 'person' || f.type === 'select' || f.type === 'status' || f.type === 'checkbox'" v-model="row.values[f.key]" row
                    :label="f.name" :disabled="!f.include" :options="(f.type === 'checkbox' ? ['true','false'] : f.options).map(value => ({ value, label:f.type === 'checkbox' ? (value === 'true' ? 'Yes' : 'No') : value }))" />
                  <Textarea v-else-if="f.type === 'multiSelect' || row.values[f.key]?.includes('\n')" v-model="row.values[f.key]"
                    :aria-label="f.name" :disabled="!f.include" :rows="2" :grow="6" />
                  <Input v-else v-model="row.values[f.key]" row :aria-label="f.name" :disabled="!f.include" />
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<style scoped>
.table-preview, .parts { display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr); }
.table-preview { border-top: 1px solid var(--line); padding-top: 12px; }
.field { display: flex; align-items: center; gap: 8px; }
.group { white-space: nowrap; flex: none; }
.view-type { text-transform: capitalize; }
.field > .m-box { flex: 1; min-width: 144px; }
.hint { color: var(--fg-subtle); font-size: var(--text-xs); overflow-wrap: anywhere; }
.scroll { overflow: auto; max-height: 320px; }
table { border-collapse: collapse; width: 100%; }
td, th { text-align: left; padding: 4px; border-bottom: 1px solid var(--line-soft); overflow-wrap: anywhere; }
th { position: sticky; top: 0; z-index: 1; background: var(--bg-raised); font-weight: var(--strong); }
td:not(:first-child) { min-width: 140px; max-width: 240px; }
td:nth-child(2) { min-width: 200px; }
/* In a page it reads as the table it will be. A cell shows its field when it is pointed at or typed in. */
.placed { margin-block: 12px; padding: 4px 0 0; border-top: 0; font-size: var(--text-sm); line-height: var(--lh-sm); white-space: normal; user-select: none; }
.placed .name { font-weight: var(--strong); }
.placed .parts > .field { margin-top: 8px; }
.placed summary { cursor: pointer; }
.placed .scroll { max-height: none; border-block: 1px solid var(--line); }
.placed :is(td, th) { padding: 2px 4px; vertical-align: middle; }
.placed th { padding: 6px 12px; background: var(--bg-canvas); font-weight: 400; }
.placed td:first-child > * { display: flex; }
.placed :is(td, th):first-child { width: 24px; min-width: 24px; padding: 2px 8px 2px 0; }
.placed :is(td, .field):not(.parts .field) :deep(.m-box:not(:hover, :focus-within)) { background: none; border-color: transparent; }
</style>
