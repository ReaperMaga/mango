<script setup>
import { computed, ref } from 'vue'
import { ChevronRight, ChevronDown } from 'lucide-vue-next'
import { run, slices, blockedBy, state, duration, select } from './run.js'

const search = ref('')
const folded = ref([])
const groups = computed(() => [
  ['waiting', 'Needs you'], ['running', 'In progress'], ['idle', 'Paused'], ['queued', 'Queued'], ['done', 'Landed']
].map(([key, title]) => ({
  key, title, rows: slices.filter(s => state(s) === key && s.name.toLowerCase().includes(search.value.trim().toLowerCase()))
})).filter(g => g.rows.length))
function toggle(key) {
  folded.value = folded.value.includes(key) ? folded.value.filter(k => k !== key) : [...folded.value, key]
}
function hint(s) {
  if (s.end) return s.commit
  if (s.start === null) {
    const deps = blockedBy(s)
    return deps.length > 1 ? 'Waiting for ' + deps.length + ' slices' : 'After ' + deps[0].name
  }
  if (state(s) === 'waiting') return 'Show expired cards?'
  if (run.paused) return 'Waiting to resume'
  return { 3: 'Claude Code · In review', 4: 'Testing duplicate events', 5: 'Codex · Building' }[s.id]
}
</script>

<template>
  <nav class="inbox-list" aria-label="Slices by status">
    <UiSearch v-model="search" label="Find a slice" />
    <div v-if="!groups.length" class="empty m-second">
      No matching slices.
      <UiButton variant="ghost" @click="search = ''">Clear search</UiButton>
    </div>
    <div v-for="group in groups" :key="group.key" class="group">
      <button class="m-head" :aria-expanded="!folded.includes(group.key)" @click="toggle(group.key)">
        <component :is="folded.includes(group.key) ? ChevronRight : ChevronDown" />
        <b :class="{ 'is-wait': group.key === 'waiting' }">{{ group.title }}</b>{{ group.rows.length }}
      </button>
      <template v-if="!folded.includes(group.key)">
        <button v-for="s in group.rows" :key="s.id" class="m-row is-two"
          :aria-current="s.id === run.selected" :title="s.name + ' · ' + hint(s)" @click="select(s.id)">
          <RipenessDot :status="state(s)" />
          <span class="m-row__m">
            <span class="m-row__t">{{ s.name }}</span>
            <span class="m-row__s" :class="{ 'm-mono': s.end }">{{ hint(s) }}</span>
          </span>
          <span class="m-row__e">{{ group.key === 'waiting' ? '2m' : duration(s) }}</span>
        </button>
      </template>
    </div>
  </nav>
</template>

<style scoped>
.inbox-list { padding: var(--space-4) var(--space-2); overflow: auto; }
.inbox-list > .m-box { width: calc(100% - 16px); margin: 0 var(--space-2); }
.group, .empty { margin-top: var(--space-4); }
.empty { padding-left: var(--space-2); }
.m-head { margin-bottom: var(--space-1); }
.m-row.is-two { padding: 9px var(--space-2); }
.m-row__t { color: var(--fg); }
.m-row[aria-current="true"] .m-row__t { font-weight: var(--strong); }
.m-row__s { margin-top: var(--space-1); }
@media (max-height: 740px) {
  .group { margin-top: var(--space-2); }
  .m-row.is-two { padding-block: 4px; }
}
</style>
