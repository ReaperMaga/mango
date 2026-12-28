<script setup lang="ts">
import { computed, ref } from 'vue'
import CollectionSwitcher from '../dialogs/CollectionSwitcher.vue'
import type { PluginMenuRow } from '../host.ts'
import { formatTag } from '../i18n/language.ts'
import { canEdit, type Collection, type Kind } from '../model.ts'
import type { Contents, Sort, SortBy } from '../store/index.ts'
import { strings } from '../strings.ts'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import Popover from '../ui/Popover.vue'
import KindFilter from './KindFilter.vue'
import type { Mode, TileSize } from './layout.ts'

/** The one row over the files: which collection, how it shows, and what can be done with it. Without a collection it is only the way to another. */
const props = defineProps<{
  /** Null: gone, or not there yet. */
  collection: Collection | null
  currentKey: string | null
  /** What is in it, once it is there. */
  contents: Contents | null
  /** It is being read: what can be done with it has its room already, so that the search stays where it is. */
  loading: boolean
  /** How many a search found, while there is one. */
  found: number | null
  width: number
  kinds: readonly Kind[]
  sort: Sort
  mode: Mode
  size: TileSize
  pane: boolean
  /** Used with a finger. */
  touch: boolean
}>()
const emit = defineEmits<{
  pick: [key: string]
  create: []
  kinds: [kinds: Kind[]]
  sort: [sort: Sort]
  mode: [mode: Mode]
  size: [size: TileSize]
  pane: [on: boolean]
  people: []
  add: [what: 'files' | 'folder']
  /** Several, with a finger. */
  select: []
  do: [what: 'folder' | 'deleted' | 'save' | 'settings' | 'reveal' | 'refresh', at: HTMLElement]
}>()
const host = useHost()
const { Button, IconButton } = host.components

const pop = ref<{ name: 'switch' | 'kinds'; anchor: HTMLElement } | null>(null)
const more = ref<{ $el: HTMLElement } | null>(null)
const editable = computed(() => !!props.collection && !props.collection.missing && canEdit(props.collection))
const cloud = computed(() => props.collection?.place === 'cloud')
const files = computed(() => props.collection?.files ?? null)

/** Less room: how it shows goes into the menu and the search below, then the count, then the word on the button. */
const wide = computed(() => props.width >= 620)
const roomy = computed(() => props.width >= 520)
/** On the dashboard, letting people in is what whoever manages a collection comes for: it has its word, or its place in the narrowest bar. */
const shares = computed(() => cloud.value && host.where === 'dashboard' && props.collection?.access === 'manage')
const open = (name: 'switch' | 'kinds', e: MouseEvent) => { pop.value = { name, anchor: e.currentTarget as HTMLElement } }

const SORTS: SortBy[] = ['name', 'kind', 'size', 'date']
const SIZES: TileSize[] = ['s', 'm', 'l']
const sortRows = computed<PluginMenuRow[]>(() => [
  ...SORTS.map(by => ({
    label: strings.sortBy[by],
    checked: props.sort.by === by,
    onSelect: () => emit('sort', { by, down: props.sort.by === by ? props.sort.down : by === 'size' || by === 'date' }),
  })),
  { label: strings.ascending, checked: !props.sort.down, divider: true, onSelect: () => emit('sort', { ...props.sort, down: false }) },
  { label: strings.descending, checked: props.sort.down, onSelect: () => emit('sort', { ...props.sort, down: true }) },
])
const viewRows = computed<PluginMenuRow[]>(() => [
  { label: strings.grid, checked: props.mode === 'grid', onSelect: () => emit('mode', 'grid') },
  { label: strings.list, checked: props.mode === 'list', onSelect: () => emit('mode', 'list') },
  ...(props.mode === 'grid' ? SIZES.map((s, i) => ({ label: strings.sizes[s], checked: props.size === s, group: i ? undefined : strings.tileSize, onSelect: () => emit('size', s) })) : []),
  // With a finger in a narrow page a file opens instead.
  ...(props.touch && props.width < 640 ? [] : [{ label: strings.sidePane, checked: props.pane, divider: true, onSelect: () => emit('pane', !props.pane) }]),
])

async function menu(at: HTMLElement) {
  let next: PluginMenuRow[] | null = null
  const then = (rows: PluginMenuRow[]) => () => { next = rows }
  const c = props.collection!
  const act = (what: 'folder' | 'deleted' | 'save' | 'settings' | 'reveal' | 'refresh') => () => emit('do', what, at)
  const rows: PluginMenuRow[] = [
    ...(props.touch && files.value ? [{ label: strings.select, icon: 'list-checks', onSelect: () => emit('select') }] : []),
    ...(wide.value ? [] : [
      { label: strings.view, icon: props.mode === 'grid' ? 'layout-grid' : 'list', onSelect: then(viewRows.value) },
      { label: strings.sort, icon: 'arrow-up-down', aside: strings.sortBy[props.sort.by], onSelect: then(sortRows.value) },
      ...(cloud.value && !shares.value ? [{ label: strings.people(0), icon: 'users', aside: c.people ? c.people.toLocaleString(formatTag()) : undefined, onSelect: () => emit('people') }] : []),
    ]),
    ...(editable.value ? [
      { label: strings.newFolder, icon: 'folder-plus', divider: !wide.value, onSelect: act('folder') },
      { label: strings.addFolderMenu, icon: 'folder-up', onSelect: () => emit('add', 'folder') },
    ] : []),
    { label: strings.saveAll, icon: 'download', divider: editable.value || !wide.value, disabled: !files.value, onSelect: act('save') },
    ...(host.reveal && c.place === 'local' ? [{ label: strings.reveal, icon: 'folder-search', onSelect: act('reveal') }] : []),
    { label: strings.refresh, icon: 'refresh-cw', onSelect: act('refresh') },
    ...(cloud.value && editable.value ? [{ label: strings.deleted, icon: 'archive-restore', divider: true, onSelect: act('deleted') }] : []),
    ...(c.access === 'manage' ? [{ label: strings.settings, icon: 'settings', divider: !cloud.value, onSelect: act('settings') }] : []),
  ]
  await host.menu(at, rows)
  if (next) await host.menu(at, next)
}
</script>

<template>
  <header class="m-bar">
    <button
      type="button"
      class="btn btn--ghost btn--sm ab-head__title"
      aria-haspopup="dialog"
      :aria-expanded="pop?.name === 'switch'"
      :aria-label="`${collection?.name ?? strings.title}, ${strings.switchCollection.toLowerCase()}`"
      :title="collection?.description || strings.switchCollection"
      @click="open('switch', $event)"
    >
      <span class="m-name m-cut">{{ collection?.name ?? strings.title }}</span>
      <Icon name="chevron-down" class="btn__chev" />
    </button>
    <template v-if="collection && roomy">
      <span v-if="found !== null" class="ab-head__n tabular" role="status">{{ strings.found(found) }}</span>
      <span v-else-if="files !== null" class="ab-head__n tabular">{{ strings.files(files) }}</span>
      <span v-if="!canEdit(collection)" class="ab-head__n">{{ strings.viewOnly }}</span>
    </template>

    <div v-if="$slots.find" class="ab-head__find" role="search"><slot name="find" /></div>
    <div v-if="collection && (contents || loading)" class="m-bar__e ab-head__end" :class="{ 'is-away': !contents }">
      <component :is="IconButton" :label="strings.filter" :count="kinds.length" aria-haspopup="dialog" :aria-expanded="pop?.name === 'kinds'" @click="open('kinds', $event)"><Icon name="list-filter" /></component>
      <template v-if="wide">
        <component :is="IconButton" :label="strings.sortNamed(strings.sortBy[sort.by])" aria-haspopup="menu" @click="host.menu($event.currentTarget, sortRows)"><Icon name="arrow-up-down" /></component>
        <component :is="IconButton" :label="strings.view" aria-haspopup="menu" @click="host.menu($event.currentTarget, viewRows)"><Icon :name="mode === 'grid' ? 'layout-grid' : 'list'" /></component>
        <component :is="IconButton" v-if="cloud && !shares" :label="strings.people(collection.people)" :count="collection.people" @click="emit('people')"><Icon name="users" /></component>
      </template>
      <component :is="IconButton" v-if="shares && !wide" :label="strings.people(collection.people)" :count="collection.people" @click="emit('people')"><Icon name="users" /></component>
      <component :is="IconButton" ref="more" :label="strings.more" aria-haspopup="menu" @click="more && menu(more.$el)"><Icon name="ellipsis" /></component>
      <component :is="Button" v-if="shares && wide" size="sm" class="ab-head__add" :title="strings.people(collection.people)" @click="emit('people')"><Icon name="users" />{{ strings.share }}</component>
      <template v-if="editable">
        <component :is="Button" v-if="roomy" variant="primary" size="sm" class="ab-head__add" @click="emit('add', 'files')">{{ strings.addFiles }}</component>
        <component :is="IconButton" v-else :label="strings.addFiles" @click="emit('add', 'files')"><Icon name="plus" /></component>
      </template>
    </div>

    <Popover v-if="pop?.name === 'switch'" :anchor="pop.anchor" :width="300" :label="strings.switchCollection" @close="pop = null">
      <CollectionSwitcher :current-key="currentKey" @pick="k => { pop = null; emit('pick', k) }" @create="pop = null; emit('create')" @leave="pop = null" />
    </Popover>
    <Popover v-else-if="pop && contents" :anchor="pop.anchor" :width="220" placement="bottom-end" :label="strings.filter" @close="pop = null">
      <KindFilter :contents="contents" :kinds="kinds" @change="k => emit('kinds', k)" />
    </Popover>
  </header>
</template>

<style scoped>
.ab-head__title { flex: 0 1 auto; min-width: 56px; max-width: 280px; color: var(--fg); }
/* As wide for few as for hundreds: the search beside it stays put while one types. */
.ab-head__n { flex: none; min-width: 60px; padding-left: 2px; color: var(--fg-subtle); font-size: var(--text-xs); white-space: nowrap; }
.ab-head__n + .ab-head__n { margin-left: 8px; }
.ab-head__end { padding-right: 0; }
.ab-head__end.is-away { visibility: hidden; }
/* It gives way before the collection's name does. */
.ab-head__find { display: flex; flex: 0 100 360px; min-width: 150px; margin-left: auto; padding-left: 8px; }
.ab-head__find + .ab-head__end { margin-left: 4px; }
.ab-head__add { margin-left: 6px; }
</style>
