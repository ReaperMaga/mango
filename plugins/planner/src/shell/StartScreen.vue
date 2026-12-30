<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePlanner } from '../context.ts'
import { formatTag } from '../i18n/language.ts'
import { localDate, type Collection, type Scope } from '../model.ts'
import { TEMPLATES, type TemplateId } from '../templates.ts'
import Icon from '../ui/Icon.vue'
import { nearDateText } from '../values/dates.ts'
import { kindOfNode, nodeName } from '../workspace.ts'
import type { WorkspaceActions } from '../workspace/actions.ts'
import CollectionIcon from './CollectionIcon.vue'
import { importAsCollection } from './collectionMenu.ts'
import PlaceChoice from './PlaceChoice.vue'
import ScopeChoice from './ScopeChoice.vue'
import { scopeOf } from './repository.ts'
import { shell } from './strings.ts'
import TemplateArt from './TemplateArt.vue'

const props = defineProps<{ actions: WorkspaceActions }>()
const emit = defineEmits<{ open: [collection: Collection] }>()
const planner = usePlanner()
const { store, mango } = planner
const { Button, IconButton } = mango.ui.components
const { favorite, tree, star, options } = props.actions
const where = ref<'project' | 'everywhere'>(store.projectPath.value ? 'project' : 'everywhere')
const place = computed({ get: () => store.newPlace.value, set: store.chooseNewPlace })
const scope = (): Scope => scopeOf(planner, where.value)
const templates = computed(() => [
  { id: 'blank' as const, name: shell.blankPage, icon: 'file', description: shell.blankPageHint },
  ...TEMPLATES.flatMap(({ id, name, ...spec }) => id === 'empty' ? [] : [
    { ...spec, id, name: id === 'bugs' ? shell.bugTracker : name },
  ]),
])

function create(kind: TemplateId | 'blank') {
  const made = store.createCollection(kind === 'blank'
    ? { workspace: { kind: 'page' }, scope: scope() }
    : { template: kind, scope: scope() })
  if (made) emit('open', made)
}
async function load() {
  const made = await importAsCollection(planner, scope())
  if (made) emit('open', made)
}

const filters = ['all', 'documents', 'databases', 'favorites'] as const
const filter = ref<typeof filters[number]>('all')
const recent = computed(() => store.recentlyOpened().filter(({ node }) => {
  switch (filter.value) {
    case 'documents': return kindOfNode(node) === 'page'
    case 'databases': return kindOfNode(node) === 'database'
    case 'favorites': return favorite.value.has(node.id)
    default: return true
  }
}))
function chooseFilter(e: MouseEvent) {
  void mango.ui.contextMenu(e.currentTarget as HTMLElement, filters.map(id => ({
    label: shell.recentFilters[id], checked: id === filter.value, onSelect: () => { filter.value = id },
  })))
}
function folder(node: Collection) {
  return tree.value.path(node.id).slice(0, -1).map(nodeName).join(' / ') || shell.workspace
}
function when(openedAt: number) {
  const now = store.now.value
  const minutes = Math.floor((now - openedAt) / 60_000)
  if (minutes < 1) return shell.justNow
  if (minutes < 60) return shell.minutesAgo(minutes)
  if (localDate(openedAt) === localDate(now)) return shell.hoursAgo(Math.floor(minutes / 60))
  return nearDateText({ start: localDate(openedAt) }, now)
}
</script>

<template>
  <div class="pl-start">
    <div class="gallery">
      <header class="heading">
        <h2 class="m-h1">{{ shell.start }}</h2>
        <div class="m-acts choices">
          <PlaceChoice v-model="place" />
          <ScopeChoice v-model="where" />
        </div>
      </header>
      <div class="templates">
        <button v-for="t in templates" :key="t.id" type="button" class="pl-template" :title="t.description" @click="create(t.id)">
          <TemplateArt :kind="t.id" />
          <span class="m-acts"><Icon :name="t.icon" />{{ t.name }}<Icon name="arrow-up-right" class="launch" /></span>
        </button>
      </div>
      <div class="more m-acts">
        <component :is="Button" variant="ghost" @click="create('empty')"><Icon name="table-2" />{{ shell.emptyTable }}</component>
        <component :is="Button" variant="ghost" :title="shell.importCsvHint" @click="load"><Icon name="file-input" />{{ shell.importCsvShort }}</component>
      </div>
      <header class="heading recent">
        <h3 class="m-acts"><Icon name="clock-3" />{{ shell.recent }}</h3>
        <component :is="Button" variant="ghost" size="sm" aria-haspopup="menu" @click="chooseFilter">
          <Icon name="list-filter" />{{ shell.recentFilters[filter] }}<Icon class="btn__chev" name="chevron-down" />
        </component>
      </header>
      <div v-for="{ node, openedAt } in recent" :key="node.id" class="entry"
        @contextmenu.prevent="options(node, { x: $event.clientX, y: $event.clientY })">
        <button type="button" class="open" @click="emit('open', node)">
          <CollectionIcon :collection="node" />
          <span class="m-cut" :title="nodeName(node)">{{ nodeName(node) }}</span>
          <span class="m-cut m-small m-second folder" :title="folder(node)">{{ folder(node) }}</span>
          <time class="m-small m-quiet" :title="new Date(openedAt).toLocaleString(formatTag())">{{ when(openedAt) }}</time>
        </button>
        <component :is="IconButton" :class="{ starred: favorite.has(node.id) }"
          :label="favorite.has(node.id) ? shell.unstar(nodeName(node)) : shell.star(nodeName(node))" @click="star(node.id)">
          <Icon name="star" />
        </component>
      </div>
      <p v-if="!recent.length" class="empty m-second">
        {{ filter === 'all' ? shell.noRecent : shell.noRecentMatches }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.pl-start { flex: 1; min-height: 0; overflow: auto; container: home / size; }
.gallery { width: min(896px, 100% - 96px); margin: clamp(40px, 8cqh, 112px) auto 48px; }
.heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.choices { flex-wrap: wrap; }
.templates { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; margin-top: 24px; }
.pl-template { display: block; border-radius: var(--radius-lg); }
.pl-template span, .recent h3 { font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); }
.pl-template span { padding: 12px 2px 0; }
.pl-template span svg, .recent svg { color: var(--fg-subtle); }
.launch { opacity: 0; margin-left: auto; }
.pl-template:is(:hover, :focus-visible) { --template-lift: -5px; }
.pl-template:is(:hover, :focus-visible) .launch { opacity: 1; color: var(--fg); }
.more { flex-wrap: wrap; margin: 16px 0 0 -12px; gap: 0; }
.recent { margin: 40px -8px 8px 0; }
.recent h3 { margin: 0; }
.entry, .empty { border-top: 1px solid var(--line-soft); }
.empty { padding-top: 16px; margin: 0; }
.entry { display: flex; align-items: center; }
.entry:hover { background: var(--bg-hover); }
.open { display: grid; grid-template-columns: 16px minmax(0, 1fr) 24% auto; align-items: center; text-align: left; gap: 12px; min-height: var(--h-two); flex: 1; min-width: 0; padding: 0 16px 0 2px; }
.open time { text-align: right; min-width: 96px; }
.starred :deep(svg) { color: var(--accent-ink); fill: currentColor; }
@media (hover: hover) {
  .entry:not(:hover, :focus-within) :deep(.icon-btn:not(.starred)) { opacity: 0; }
}
@container home (max-width: 1024px) {
  .gallery { width: calc(100% - 64px); }
  .templates { gap: 12px; }
}
@container home (max-width: 660px) {
  .gallery { width: calc(100% - 32px); margin-top: 24px; }
  .launch { display: none; }
  .pl-template span { padding-top: 8px; }
  .open { grid-template-columns: 16px minmax(0, 1fr) auto; gap: 8px; padding-right: 4px; }
  .open time { min-width: 0; }
  .folder { display: none; }
}
@container home (max-height: 640px) {
  .gallery { margin-top: 24px; }
  .recent { margin-top: 20px; }
  .templates { margin-top: 16px; }
}
@container home (max-width: 495px) {
  .templates { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 12px; }
}
@container home (max-width: 360px) or (496px <= width <= 580px) {
  .pl-template span { gap: 4px; font-size: var(--text-sm); }
}
@container home (max-width: 260px) {
  .templates { grid-template-columns: minmax(0, 1fr); }
}
</style>
