<script setup lang="ts">
import { ref } from 'vue'
import { usePlanner } from '../context.ts'
import type { Collection, Scope } from '../model.ts'
import { TEMPLATES, type TemplateId } from '../templates.ts'
import Icon from '../ui/Icon.vue'
import { importAsCollection } from './collectionMenu.ts'
import ScopeChoice from './ScopeChoice.vue'
import { scopeOf } from './repository.ts'
import { shell } from './strings.ts'

/** Nothing here yet: what the planner is, and what to start with. */
const emit = defineEmits<{ made: [collection: Collection] }>()
const planner = usePlanner()
const { store } = planner
const where = ref<'project' | 'everywhere'>(store.projectPath.value ? 'project' : 'everywhere')
const scope = (): Scope => scopeOf(planner, where.value)

function newPage() {
  const page = store.createCollection({ workspace: { kind: 'page' }, scope: scope() })
  if (page) emit('made', page)
}
function create(template: TemplateId) {
  const made = store.createCollection({ template, scope: scope() })
  if (made) emit('made', made)
}
async function load() {
  const made = await importAsCollection(planner, scope())
  if (made) emit('made', made)
}
</script>

<template>
  <div class="pl-start">
    <div class="m-page m-col">
      <header class="m-page__h"><div><h2 class="m-h1">{{ shell.start }}</h2><p>{{ shell.startBody }}</p></div></header>
      <h3 class="m-h2">{{ shell.startList }}<span class="m-h2__e"><ScopeChoice v-model="where" /></span></h3>
      <button class="m-it is-go" @click="newPage()">
        <Icon name="file-text" /><span class="m-name">Blank page</span>
        <span class="m-it__d">Write a document with headings, checklists and live database views.</span>
      </button>
      <button v-for="t in TEMPLATES" :key="t.id" type="button" class="m-it is-go" @click="create(t.id)">
        <Icon :name="t.icon" />
        <span class="m-name">{{ t.name }}</span>
        <span class="m-it__d">{{ t.description }}</span>
      </button>
      <button type="button" class="m-it is-go" @click="load">
        <Icon name="file-input" />
        <span class="m-name">{{ shell.importCsv }}</span>
        <span class="m-it__d">{{ shell.importCsvHint }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.pl-start { flex: 1; min-height: 0; overflow: auto; }
.m-h2 { min-height: var(--h-ctl); }
.m-it { padding-block: 8px; }
.m-it__d { text-wrap: pretty; }
.m-it:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
@container planner (max-width: 560px) {
  .m-it { grid-template-columns: 16px minmax(0, 1fr); }
  .m-it__d { grid-column: 2; }
}
</style>
