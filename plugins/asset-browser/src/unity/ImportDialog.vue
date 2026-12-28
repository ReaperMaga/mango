<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { cancelled } from '../data/shape.ts'
import { SourceError } from '../data/source.ts'
import { useShown } from '../dialogs/shown.ts'
import { formatSize } from '../ui/format.ts'
import { useHost } from '../ui/host.ts'
import { wrapperOf } from './files.ts'
import { listingOf } from './listings.ts'
import type { PackageFile, PackageInput, PackageListing } from './package.ts'
import PackageTree from './PackageTree.vue'
import { strings } from './strings.ts'
import { marks, treeOf, type Marks, type Tree } from './tree.ts'

/** What of a package is imported: its files as a tree, all of them ticked at first. What is ticked stays while the same `input` is given. */
const props = defineProps<{
  open: boolean
  input: PackageInput | null
  /** The collection and the folders below it. */
  place: readonly string[]
  /** The files are being handed over. */
  busy: boolean
  /** Why that did not work. */
  error: string | null
}>()
const emit = defineEmits<{ close: []; import: [listing: PackageListing, chosen: PackageFile[]] }>()
const { Button, Checkbox, Dialog, Search } = useHost().components

/** Fewer are found by looking. */
const SEARCH_FROM = 15
/** Read sooner than this, it opens with the files in it and does not change its size. */
const LATE = 250

const listing = shallowRef<PackageListing | null>(null)
const tree = shallowRef<Tree | null>(null)
const ticked = shallowRef<Marks>(marks(new Uint8Array(0)))
const query = ref('')
const failed = ref<string | null>(null)
/** The package itself is at fault: trying again reads the same. */
const broken = ref(false)
const late = ref(false)
const done = ref(0)
const total = ref(0)
let job: AbortController | null = null
let timer: ReturnType<typeof setTimeout> | undefined

function stop() {
  job?.abort(cancelled())
  job = null
  clearTimeout(timer)
}
async function read() {
  stop()
  listing.value = tree.value = null
  failed.value = null
  query.value = ''
  late.value = false
  const { input } = props
  if (!input) return
  const { signal } = (job = new AbortController())
  done.value = 0
  total.value = input.size
  timer = setTimeout(() => { late.value = true }, LATE)
  try {
    const got = await listingOf(input, { signal, progress: (n, of) => { if (!signal.aborted) { done.value = n; total.value = of || total.value } } })
    if (signal.aborted) return
    tree.value = treeOf(got.files)
    ticked.value = marks(new Uint8Array(got.files.length).fill(1))
    listing.value = got
    if (got.files.length) void nextTick(land)
  } catch (e) {
    if (signal.aborted) return
    broken.value = e instanceof SourceError && e.kind === 'invalid'
    failed.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (!signal.aborted) clearTimeout(timer)
  }
}
watch(() => props.input, read, { immediate: true })
onBeforeUnmount(stop)

const shown = useShown(() => props.open && !!props.input && (late.value || !!listing.value || failed.value !== null))
const share = computed(() => (total.value ? Math.min(1, done.value / total.value) : 0))

const files = computed(() => tree.value?.files ?? [])
const chosen = computed(() => files.value.filter((_, i) => ticked.value.on[i]))
const bytes = computed(() => chosen.value.reduce((n, f) => n + f.size, 0))
const all = computed(() => chosen.value.length === files.value.length)
const tickAll = (on: boolean) => { ticked.value = marks(new Uint8Array(files.value.length).fill(on ? 1 : 0)) }
const goes = computed(() => [...props.place, props.input ? wrapperOf(props.input.name, chosen.value) : ''].filter(Boolean).join(' / '))

/** It opened while the package was read: the keys go to the button once there is one. */
const go = ref<{ $el: HTMLElement } | null>(null)
function land() {
  const panel = go.value?.$el.closest<HTMLElement>('[role="dialog"]')
  if (panel && document.activeElement && (document.activeElement === panel || !panel.contains(document.activeElement))) go.value!.$el.focus()
}
</script>

<template>
  <component :is="Dialog" :open="shown" :title="strings.title(input?.name ?? '')" :width="640" :dismissible="!busy" @close="emit('close')">
    <p v-if="failed !== null" class="ab-import__say selectable" role="alert">{{ failed }}</p>
    <div v-else-if="!listing || !tree" class="ab-import__wait">
      <span class="ab-import__line" role="progressbar" :aria-label="strings.reading" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(share * 100)">
        <span class="ab-import__done" :style="{ transform: `scaleX(${share})` }" />
      </span>
      <span class="tabular">{{ share < 1 ? strings.readSoFar(formatSize(done), formatSize(total)) : strings.opening }}</span>
    </div>
    <p v-else-if="!files.length" class="ab-import__say">{{ strings.empty }}</p>
    <template v-else>
      <div class="ab-import">
        <component :is="Search" v-if="files.length >= SEARCH_FROM" v-model="query" :label="strings.find" />
        <PackageTree v-model:ticked="ticked" class="ab-import__list" :tree="tree" :query="query" :label="strings.list(input?.name ?? '')" :nothing="strings.nothingFound" :inert="busy" :style="{ '--rows': tree.nodes.length }" />
      </div>
      <div class="ab-import__facts">
        <p class="ab-import__to"><span class="m-quiet">{{ strings.goesTo }}</span> <span class="selectable">{{ goes }}</span></p>
        <p v-if="listing.changed" class="m-quiet">{{ strings.changedNames(listing.changed) }}</p>
        <p v-if="error" class="ab-import__error selectable" role="alert">{{ strings.failed }}: {{ error }}</p>
      </div>
    </template>
    <template v-if="listing && files.length" #note>
      <component :is="Checkbox" :model-value="all" :indeterminate="!all && chosen.length > 0" :label="strings.all" :disabled="busy" @update:model-value="tickAll" />
      <span class="tabular" role="status">{{ strings.chosen(chosen.length, files.length, formatSize(bytes)) }}</span>
    </template>
    <template #footer>
      <template v-if="failed !== null || listing && !files.length">
        <component :is="Button" :data-autofocus="failed === null || broken || undefined" @click="emit('close')">{{ strings.close }}</component>
        <component :is="Button" v-if="failed !== null && !broken" variant="primary" data-autofocus @click="read">{{ strings.retry }}</component>
      </template>
      <template v-else>
        <component :is="Button" :disabled="busy" @click="emit('close')">{{ strings.cancel }}</component>
        <component :is="Button" ref="go" variant="primary" data-autofocus :disabled="!chosen.length" :loading="busy" @click="listing && emit('import', listing, chosen)">{{ strings.importFiles(chosen.length) }}</component>
      </template>
    </template>
  </component>
</template>

<style scoped>
.ab-import { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.ab-import__say { color: var(--fg-muted); text-wrap: pretty; overflow-wrap: anywhere; }
/* As high as all of its rows, so that nothing moves while one types. The bar stands in the dialog's own margin. */
.ab-import__list { height: min(480px, 50vh, var(--rows) * var(--h-row)); margin-right: -12px; }
.ab-import__wait { display: grid; justify-items: center; align-content: center; gap: 8px; height: 160px; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.ab-import__line { width: 160px; height: 2px; overflow: hidden; background: var(--line); }
.ab-import__done { display: block; height: 100%; background: var(--accent); transform-origin: left; transition: transform var(--dur-med) linear; }
.ab-import__facts { display: grid; gap: 4px; font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-import__facts > p { margin: 0; text-wrap: pretty; overflow-wrap: anywhere; }
.ab-import__error { color: var(--ripe-error-fg); }
@media (prefers-reduced-motion: reduce) { .ab-import__done { transition: none; } }
</style>
