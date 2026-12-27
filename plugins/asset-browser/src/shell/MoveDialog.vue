<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useId, watch } from 'vue'
import { useShown } from '../dialogs/shown.ts'
import type { Entry } from '../model.ts'
import type { Contents } from '../store/index.ts'
import { strings } from '../strings.ts'
import FolderIcon from '../ui/FolderIcon.vue'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import { findTargets, placeOf, targetsFor, type Target } from './folders.ts'

/** Which folder something goes to. The keys work from the field: up and down through the folders, Enter moves. */
const props = defineProps<{ entries: Entry[] | null; contents: Contents | null; collection: string }>()
const emit = defineEmits<{ close: []; move: [entries: Entry[], folder: string | null] }>()
const { Button, Dialog, Search } = useHost().components

/** More than anyone reads: typing is quicker. */
const MOST = 400

const uid = useId()
const list = ref<HTMLElement | null>(null)
const query = ref('')
const chosen = ref<string | null | undefined>(undefined)
/** What the dialog says while it goes away. */
const moving = shallowRef<Entry[]>([])
watch(() => props.entries, (entries) => {
  if (!entries) return
  moving.value = entries
  query.value = ''
  chosen.value = undefined
}, { immediate: true })
const open = useShown(() => props.entries !== null)

const here = computed(() => placeOf(moving.value))
const targets = computed(() => (props.entries && props.contents ? targetsFor(props.contents, moving.value, props.collection) : []))
const found = computed(() => findTargets(targets.value, query.value))
const rows = computed(() => found.value.slice(0, MOST))
const can = (t: Target | undefined) => t !== undefined && t.id !== here.value
const at = computed(() => rows.value.findIndex(t => t.id === chosen.value))
/** The first match is taken while one types. */
watch([found, query], () => {
  if (query.value.trim()) { if (at.value < 0) chosen.value = rows.value.find(can)?.id }
  else if (at.value < 0) chosen.value = undefined
})

function step(by: number) {
  const n = rows.value.length
  for (let i = 1, next = at.value < 0 && by < 0 ? n : at.value; i <= n; i++) {
    next = (next + by + n) % n
    if (!can(rows.value[next])) continue
    chosen.value = rows.value[next]!.id
    return void nextTick(() => list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }))
  }
}
function go(t = rows.value[at.value]) {
  if (props.entries && can(t)) emit('move', props.entries, t!.id)
}
function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'ArrowDown') step(1)
  else if (e.key === 'ArrowUp') step(-1)
  else if (e.key === 'Enter') go()
  else return
  e.preventDefault()
  e.stopPropagation()
}
</script>

<template>
  <component :is="Dialog" :open="open" :title="strings.moveTitle(moving.length, moving[0]?.name ?? '')" :width="440" @close="emit('close')">
    <div class="ab-move">
      <component
        :is="Search"
        v-model="query"
        data-autofocus
        :label="strings.findFolder"
        role="combobox"
        aria-expanded="true"
        :aria-controls="uid"
        :aria-activedescendant="at >= 0 ? `${uid}-${at}` : undefined"
        @keydown="onKey"
      />
      <div :id="uid" ref="list" class="ab-move__list" role="listbox" :aria-label="strings.moveTo">
        <div
          v-for="(t, i) in rows"
          :id="`${uid}-${i}`"
          :key="t.id ?? ''"
          class="m-row"
          role="option"
          :aria-selected="i === at"
          :aria-disabled="!can(t) || undefined"
          :style="query.trim() ? undefined : { paddingLeft: `${8 + t.depth * 16}px` }"
          @click="can(t) && (chosen = t.id)"
          @dblclick="go(t)"
        >
          <FolderIcon v-if="t.id !== null" />
          <Icon v-else name="package-open" />
          <span class="m-cut" :title="t.name">{{ t.name }}<span v-if="query.trim() && t.path" class="m-quiet">{{ ` ${t.path}` }}</span></span>
          <span v-if="!can(t)" class="m-row__e">{{ strings.isHere }}</span>
        </div>
        <p v-if="!rows.length" class="ab-move__say" role="status">{{ strings.noFolder }}</p>
        <p v-if="found.length > MOST" class="ab-move__say">{{ strings.moreFolders(found.length - MOST) }}</p>
      </div>
    </div>
    <template #footer>
      <component :is="Button" @click="emit('close')">{{ strings.cancel }}</component>
      <component :is="Button" variant="primary" :disabled="at < 0" @click="go()">{{ strings.moveHere }}</component>
    </template>
  </component>
</template>

<style scoped>
.ab-move { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
/* Always as high: it does not jump while one types. The bar stands in the dialog's own margin. */
.ab-move__list { height: min(320px, 45vh); margin-right: -12px; padding-right: 4px; overflow: hidden auto; scrollbar-gutter: stable; }
.ab-move__list .m-row[aria-disabled] { color: var(--fg-subtle); background: none; cursor: default; }
.ab-move__say { margin: 0; padding: 8px; color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); }
</style>
