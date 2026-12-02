<script setup lang="ts">
import { Cloud, GitBranch, GitCommitHorizontal, Tag } from 'lucide-vue-next'
import type { GitRef } from '~/types/ipc'
import { sortGitRefs } from '~/utils/gitLog'

/** The branches, remote branches and tags on a commit, as chips. `max`: the rest become "+2". */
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
    <span v-for="r in chips" :key="`${r.kind}:${r.name}`" class="refs__chip" :class="[`is-${r.kind}`, { 'is-current': r.current }]" :title="title(r)">
      <component :is="ICONS[r.kind]" class="refs__icon" aria-hidden="true" />
      <span class="refs__name">{{ r.name }}</span>
    </span>
    <span v-if="rest.length" class="refs__chip is-more" :title="rest.map(r => r.name).join(', ')">+{{ rest.length }}</span>
  </span>
</template>

<style scoped>
.refs {
  flex: 0 10 auto;
  /* A long subject gives way before the first chip (the checked-out branch) becomes a sliver. */
  min-width: min(40%, 60px);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  overflow: hidden;
}
.refs.is-wrap { flex-wrap: wrap; gap: var(--space-1); overflow: visible; }
.refs:not(.is-wrap) .refs__chip:first-child { flex-shrink: 1; }
/* Outlined chips, no fill: the branch in view in the accent, tags in the done grade, the rest quiet. */
.refs__chip {
  flex: 0 5 auto;
  min-width: 0;
  max-width: 160px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 18px;
  padding: 0 6px 0 5px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  color: var(--fg-muted);
  font-size: var(--text-2xs);
  font-weight: 600;
  line-height: 1;
}
.refs__icon { flex: none; width: 11px; height: 11px; stroke-width: 1.9; color: currentColor; opacity: 0.8; }
.refs__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.refs__chip.is-remote { border-style: dashed; color: var(--fg-subtle); }
.refs__chip.is-tag { border-color: color-mix(in oklch, var(--ripe-done) 40%, transparent); color: var(--ripe-done-fg); }
.refs__chip.is-current, .refs__chip.is-head { border-color: var(--accent-line); color: var(--accent-ink); }
.refs__chip.is-more { flex: none; border-color: transparent; font-weight: 500; color: var(--fg-subtle); }
</style>
