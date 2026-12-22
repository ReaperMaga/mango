<script setup lang="ts">
import { Cloud, GitBranch, GitCommitHorizontal, Tag } from 'lucide-vue-next'
import type { GitRef } from '~/types/ipc'
import { sortGitRefs } from '~/utils/gitLog'

/** The branches, remote branches and tags on a commit, as quiet marks beside its subject. `max`: the rest become "+2". */
const props = defineProps<{ refs: GitRef[]; max?: number; wrap?: boolean }>()

const { t } = useI18n()
const ICONS = { head: GitCommitHorizontal, branch: GitBranch, remote: Cloud, tag: Tag }

const sorted = computed(() => sortGitRefs(props.refs))
const chips = computed(() => (props.max ? sorted.value.slice(0, props.max) : sorted.value))
const rest = computed(() => sorted.value.slice(chips.value.length))

function title(r: GitRef) {
  if (r.kind === 'head') return t('git.refs.head')
  if (r.kind === 'tag') return t('git.refs.tag', { name: r.name })
  if (r.kind === 'remote') return t('git.refs.remote', { name: r.name })
  return r.current ? t('git.refs.current', { name: r.name }) : t('git.refs.branch', { name: r.name })
}
</script>

<template>
  <span class="refs" :class="{ 'is-wrap': wrap }">
    <span v-for="r in chips" :key="`${r.kind}:${r.name}`" class="refs__one" :class="{ 'is-current': r.current || r.kind === 'head' }" :title="title(r)">
      <component :is="ICONS[r.kind]" aria-hidden="true" />
      <span class="m-cut">{{ r.name }}</span>
    </span>
    <span v-if="rest.length" class="refs__more" :title="rest.map(r => r.name).join(', ')">+{{ rest.length }}</span>
  </span>
</template>

<style scoped>
/* A long subject gives way before the first mark (the checked-out branch) becomes a sliver. */
.refs { flex: 0 3 auto; display: inline-flex; align-items: center; gap: 8px; min-width: min(50%, 72px); overflow: hidden; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.refs.is-wrap { flex-wrap: wrap; gap: 4px 12px; overflow: visible; }
.refs__one { display: inline-flex; flex: 0 5 auto; align-items: center; gap: 4px; min-width: 0; max-width: 176px; }
.refs:not(.is-wrap) .refs__one:first-child:not(.is-current) { flex-shrink: 1; }
.refs__one svg { flex: none; width: 14px; height: 14px; stroke-width: 1.75; }
.refs__one.is-current { flex-shrink: 0; color: var(--fg); }
.refs__more { flex: none; }
</style>
