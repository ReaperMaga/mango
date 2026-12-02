<script setup lang="ts">
import { ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleX } from 'lucide-vue-next'
import type { GhItem } from '~/types/ipc'
import { checkSummary } from '~/utils/linkChecks'
import { providerOf } from '~/utils/forge'

/**
 * A pull request's state at a glance, as one row of quiet chips: its checks (a GitLab pipeline), its
 * size and its review (GitLab: approval), the status on the words only. In the open pull request the
 * checks chip opens the list of checks (`list` given); in the window's list it is only a label.
 */
const props = defineProps<{
  item: GhItem
  /** The checks list it opens and closes, by element id; absent where the chip is only a label. */
  list?: { id: string; open: boolean }
  /** Show the size (+added −removed in files) too. */
  diff?: boolean
}>()
const emit = defineEmits<{ toggle: [] }>()

const { t } = useI18n()
const provider = computed(() => providerOf(props.item))
const summary = computed(() => checkSummary(props.item, t))
const review = computed(() => props.item.reviewDecision)
const size = computed(() => (props.diff && props.item.changedFiles !== null ? props.item : null))
const ICON = { success: CircleCheck, failure: CircleX, pending: CircleDashed }
</script>

<template>
  <span v-if="summary || review || size" class="lc">
    <template v-if="summary">
      <button
        v-if="list && item.checkRuns.length"
        type="button"
        class="lc__chip lc__chip--btn"
        :class="`is-${summary.tone}`"
        :aria-expanded="list.open"
        :aria-controls="list.id"
        :aria-label="`${t(`links.item.checks.${provider}`)}: ${summary.text}`"
        @click="emit('toggle')"
      >
        <component :is="ICON[summary.tone]" class="lc__icon" aria-hidden="true" />
        <span class="lc__text">{{ summary.text }}</span>
        <component :is="list.open ? ChevronDown : ChevronRight" class="lc__chev" aria-hidden="true" />
      </button>
      <span v-else class="lc__chip" :class="`is-${summary.tone}`" :title="t(`links.item.checks.${provider}`)">
        <component :is="ICON[summary.tone]" class="lc__icon" aria-hidden="true" />
        <span class="sr-only">{{ t(`links.item.checks.${provider}`) }}:</span>
        <span class="lc__text">{{ summary.text }}</span>
      </span>
    </template>
    <span v-if="size" class="lc__chip tabular" :title="`${t('links.item.changes')}: ${t('links.item.inFiles', size.changedFiles ?? 0)}`">
      <span class="lc__add">+{{ size.additions }}</span>
      <span class="lc__del">−{{ size.deletions }}</span>
      <span class="sr-only">{{ t('links.item.inFiles', size.changedFiles ?? 0) }}</span>
    </span>
    <span v-if="review" class="lc__chip" :class="`is-${review}`" :title="t(`links.item.review.${provider}`)">
      <span :class="review === 'review_required' ? 'lc__key' : 'sr-only'">{{ t(`links.item.review.${provider}`) }}<span class="sr-only">:</span></span>
      <span class="lc__text">{{ t(`links.item.decision.${review}`) }}</span>
    </span>
  </span>
</template>

<style scoped>
.lc { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; }
/* A quiet chip: a soft hairline round it, no fill; the status colours its words. All the same height. */
.lc__chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  max-width: 100%;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: var(--text-xs);
  font-weight: 540;
  line-height: 1.4;
  color: var(--fg-muted);
  white-space: nowrap;
}
.lc__chip--btn { cursor: pointer; transition: background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out); }
.lc__chip--btn:hover { background: var(--bg-hover); box-shadow: inset 0 0 0 1px var(--line); }
.lc__chip--btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.lc__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.lc__key { flex: none; font-weight: 450; color: var(--fg-faint); }
.lc__icon { flex: none; width: 12px; height: 12px; stroke-width: 2.1; }
.lc__chev { flex: none; width: 12px; height: 12px; margin-right: -2px; color: var(--fg-faint); }
.lc__add { color: var(--diff-add-fg); }
.lc__del { color: var(--diff-del-fg); }
.is-success, .is-approved { color: var(--ripe-done-fg); }
.is-failure, .is-changes_requested { color: var(--ripe-error-fg); }
.is-pending { color: var(--ripe-running-fg); }
.is-review_required { color: var(--fg-subtle); }
.is-pending .lc__icon { animation: lc-turn 2.4s linear infinite; }
@keyframes lc-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .is-pending .lc__icon { animation: none; } }
</style>
