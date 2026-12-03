<script setup lang="ts">
import { ArrowRight, ChevronRight, CircleCheck, CircleDashed, CircleMinus, CircleSlash, CircleX, ExternalLink } from 'lucide-vue-next'
import type { LinkedItem } from '~/types/chat'
import type { GhCheck } from '~/types/ipc'
import { isJobUrl, type LinkDetail } from '~/stores/links'
import { openExternal } from '~/composables/useBackend'
import { safeHtml } from '~/utils/safeHtml'
import { shortAgo, useNow } from '~/utils/time'
import { stateOf } from '~/utils/linkState'
import { forgeName, itemNumber, providerOf } from '~/utils/forge'
import { sortChecks } from '~/utils/linkChecks'

/**
 * One pull request (GitLab: merge request) or issue in the Pull requests tab, kept minimal: its
 * number and title flush left, one faint line (state mark and word, branches, who
 * and when), one row of quiet chips (checks, size, review), labels, then the description. The merge
 * controls are the window's bar (LinksPanel). All of it on one left edge, on the island itself.
 */
const props = defineProps<{
  link: LinkedItem
  detail: LinkDetail | undefined
  /** Name the repository: the item lives in another one than the project's. */
  showRepo?: boolean
}>()
const emit = defineEmits<{ openCheck: [check: GhCheck] }>()

const { t } = useI18n()
const now = useNow()
const item = computed(() => props.detail?.item ?? null)
const provider = computed(() => providerOf(item.value ?? props.link))
const forge = computed(() => forgeName(provider.value))
const number = computed(() => itemNumber({ kind: item.value?.kind ?? props.link.kind, number: props.link.number, provider: provider.value }))
const state = computed(() => stateOf(item.value?.kind ?? props.link.kind, item.value?.state ?? props.link.state, item.value?.stateReason, provider.value))
const title = computed(() => item.value?.title ?? props.link.title ?? number.value)
/** GitLab's links and uploads from the server's root are read against the item's own server. */
const body = computed(() => safeHtml(item.value?.bodyHtml ?? '', item.value?.url))
const opened = computed(() => {
  const at = item.value?.createdAt ? Date.parse(item.value.createdAt) : Number.NaN
  return { justNow: Math.round((now.value - at) / 1000) < 45, time: Number.isNaN(at) ? '' : shortAgo(at, now.value) }
})

/* ---------- the checks, one by one ---------- */
const CHECK_ICON = { failure: CircleX, cancelled: CircleSlash, pending: CircleDashed, success: CircleCheck, neutral: CircleMinus, skipped: CircleSlash }
const runs = computed(() => sortChecks(item.value?.checkRuns ?? []))
/** The list opens by itself while a check failed; the user's own choice sticks. */
const listChoice = ref<boolean | null>(null)
const listOpen = computed(() => listChoice.value ?? runs.value.some(c => c.state === 'failure' || c.state === 'cancelled'))
function toggleList() { listChoice.value = !listOpen.value }
const uid = useId()
const listId = `li-checks-${uid}`
/** A GitHub Actions job or a GitLab pipeline job opens its log here; any other check opens its details on its own site. */
function openCheck(c: GhCheck) {
  if (isJobUrl(c.url)) emit('openCheck', c)
  else if (c.url) openExternal(c.url).catch(() => {})
}

const labelColor = (hex: string) => (/^[0-9a-f]{6}$/i.test(hex) ? `#${hex}` : 'var(--fg-faint)')

/** Links in the description open in the browser, never inside Mango's window. */
function onBodyClick(e: MouseEvent) {
  const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!a) return
  e.preventDefault()
  if (/^(https?:|mailto:)/i.test(a.href)) openExternal(a.href).catch(() => {})
}
</script>

<template>
  <article class="li" :aria-label="t('links.item.label', { noun: state.noun, number })">
    <div class="li__main">
      <h3 class="li__title selectable" :title="title"><span class="li__num tabular">{{ number }}</span> {{ title }}</h3>
      <p class="li__meta">
        <span class="li__state" :class="`is-${state.tone}`"><component :is="state.icon" class="li__icon" :class="`is-${state.tone}`" aria-hidden="true" />{{ state.word }}</span>
        <span v-if="item?.kind === 'pr' && item.headRef && item.baseRef" class="li__branches" :title="`${item.headRef} → ${item.baseRef}`">
          <code class="li__branch">{{ item.headRef }}</code>
          <ArrowRight class="li__into" :aria-label="t('links.item.into')" />
          <code class="li__branch li__branch--base">{{ item.baseRef }}</code>
        </span>
        <span v-if="showRepo" class="li__repo" :title="link.url">{{ link.owner }}/{{ link.repo }}</span>
        <span v-if="item" class="li__who" :title="opened.justNow ? t('links.item.openedNow', { who: item.author?.login ?? t('links.item.someone'), time: '' }) : t('links.item.openedAgo', { who: item.author?.login ?? t('links.item.someone'), time: opened.time })">{{ item.author?.login ?? t('links.item.someone') }} · <span class="tabular">{{ opened.time }}</span></span>
      </p>

      <LinksChips v-if="item?.kind === 'pr'" class="li__chips" :item="item" :list="runs.length ? { id: listId, open: listOpen } : undefined" diff @toggle="toggleList" />

      <ul v-if="item?.labels.length" class="li__labels" :aria-label="t('links.item.labels')">
        <li v-for="l in item.labels" :key="l.name" class="li__label">
          <span class="li__label-dot" :style="{ background: labelColor(l.color) }" aria-hidden="true" />{{ l.name }}
        </li>
      </ul>

      <!-- The checks, the ones that need a look first: rows on the island, parted by hairlines. -->
      <ul v-if="item && runs.length && listOpen" :id="listId" class="li__checks" :aria-label="t('links.item.checkList')">
        <li v-for="(c, i) in runs" :key="`${c.workflow}/${c.name}/${i}`">
          <button
            type="button"
            class="li__check"
            :disabled="!c.url || undefined"
            :title="c.description ?? (isJobUrl(c.url) ? t('links.item.showLog') : c.url ? t('links.item.openDetails', { forge }) : undefined)"
            @click="openCheck(c)"
          >
            <component :is="CHECK_ICON[c.state]" class="li__check-icon" :class="`is-${c.state}`" aria-hidden="true" />
            <span class="sr-only">{{ t(`links.run.${c.state}`) }}:</span>
            <span class="li__check-name">{{ c.name }}</span>
            <span v-if="c.workflow || c.description" class="li__check-sub">{{ c.workflow ?? c.description }}</span>
            <span v-if="c.required" class="li__check-req">{{ t('links.item.required') }}</span>
            <ChevronRight v-if="isJobUrl(c.url)" class="li__check-go" aria-hidden="true" />
            <ExternalLink v-else-if="c.url" class="li__check-go" aria-hidden="true" />
          </button>
        </li>
      </ul>

      <p v-if="detail?.error" class="li__error selectable" role="alert">
        {{ item ? t('links.couldNotRefresh', { error: detail.error }) : detail.error }}
      </p>
      <LinksHostingButton :error="detail?.error" />

      <div v-if="!item && detail?.loading" class="li__skeleton" aria-busy="true" :aria-label="t('links.reading', { forge })">
        <span v-for="w in [62, 88, 74, 40]" :key="w" :style="{ width: `${w}%` }" />
      </div>
      <template v-else-if="item">
        <!-- eslint-disable-next-line vue/no-v-html -- sanitised by safeHtml: allow-listed tags, https links and pictures only -->
        <div v-if="body" class="li__body selectable" @click="onBodyClick" v-html="body" />
        <p v-if="!body" class="li__empty">{{ t('links.item.noDescription') }}</p>
      </template>
    </div>
  </article>
</template>

<style scoped>
/* The title flush left at the island's padding; the state mark sits inline, before its word on the meta line. */
.li { padding: var(--space-2) 14px var(--space-6); }
.li__icon { flex: none; width: 14px; height: 14px; stroke-width: 1.9; }
.li__main { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-2); }
.li__main > * { max-width: 100%; }
.li__title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
  line-height: var(--leading-tight);
  letter-spacing: -0.01em;
  color: var(--fg);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}
.li__num { font-weight: 500; color: var(--fg-subtle); }
/* One faint line: state, branches, who and when. It never wraps; the branches give way first. */
.li__meta { align-self: stretch; display: flex; align-items: center; gap: var(--space-2); min-width: 0; margin: -4px 0 0; font-size: var(--text-xs); line-height: 1.5; color: var(--fg-subtle); white-space: nowrap; }
.li__state { flex: none; display: inline-flex; align-items: center; gap: 4px; font-weight: 560; }
.li__branches { display: inline-flex; align-items: center; gap: 3px; min-width: 0; flex: 0 1 auto; overflow: hidden; }
.li__branch { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--fg-muted); }
.li__branch--base { flex: none; max-width: 40%; }
.li__into { flex: none; width: 11px; height: 11px; color: var(--fg-faint); }
.li__repo, .li__who { min-width: 0; flex: 0 1000 auto; overflow: hidden; text-overflow: ellipsis; color: var(--fg-faint); }
.li__repo { flex-shrink: 100; }

/* Ripeness: an open item is ripening, a draft not yet ripe, merged or done is ripe, closed unmerged is bruised. */
.li__icon.is-running { color: var(--ripe-running); }
.li__icon.is-queued { color: var(--ripe-queued); }
.li__icon.is-done { color: var(--ripe-done); }
.li__icon.is-error { color: var(--ripe-error); }
.li__icon.is-idle { color: var(--fg-subtle); }
.li__state.is-running { color: var(--ripe-running-fg); }
.li__state.is-queued { color: var(--ripe-queued-fg); }
.li__state.is-done { color: var(--ripe-done-fg); }
.li__state.is-error { color: var(--ripe-error-fg); }
.li__state.is-idle { color: var(--fg-subtle); }

.li__checks { align-self: stretch; display: grid; margin: -4px 0 0; padding: 0; list-style: none; }
/* Lined up with the checks chip above: the same 7px inset, 12px icon and 5px gap, so icons and words share its columns. No dividers. */
.li__check {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  min-width: 0;
  min-height: 26px;
  padding: 3px 7px;
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  line-height: 1.4;
  text-align: left;
  color: var(--fg-muted);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.li__check:not(:disabled):hover { background: var(--bg-hover); color: var(--fg); }
.li__check:disabled { cursor: default; }
.li__check:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.li__check-icon { flex: none; width: 12px; height: 12px; stroke-width: 2.1; }
.li__check-icon.is-success { color: var(--ripe-done); }
.li__check-icon.is-failure { color: var(--ripe-error); }
.li__check-icon.is-pending { color: var(--ripe-running); animation: li-turn 2.4s linear infinite; }
.li__check-icon.is-cancelled, .li__check-icon.is-skipped, .li__check-icon.is-neutral { color: var(--fg-faint); }
@keyframes li-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .li__check-icon.is-pending { animation: none; } }
.li__check-name { min-width: 0; flex: 0 1 auto; overflow-wrap: anywhere; }
.li__check-sub { min-width: 0; flex: 0 1 auto; color: var(--fg-faint); overflow-wrap: anywhere; }
.li__check-req { flex: none; font-size: var(--text-2xs); color: var(--fg-subtle); }
.li__check-go { flex: none; width: 12px; height: 12px; margin-left: auto; color: var(--fg-faint); opacity: 0; transition: opacity var(--dur-fast) var(--ease-out); }
.li__check:hover .li__check-go, .li__check:focus-visible .li__check-go { opacity: 1; }

.li__labels { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; padding: 0; list-style: none; }
.li__label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: var(--text-2xs);
  font-weight: 540;
  line-height: 1.4;
  color: var(--fg-muted);
}
.li__label-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }

.li__error { margin: 0; font-size: var(--text-xs); line-height: 1.5; color: var(--ripe-error-fg); overflow-wrap: anywhere; }


.li__skeleton { align-self: stretch; display: grid; gap: 12px; padding-top: var(--space-1); }
.li__skeleton span { height: 10px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.li__empty { margin: 0; font-size: var(--text-xs); color: var(--fg-faint); }

/* The description, as GitHub or GitLab renders it: the chat's prose styles, a step smaller for a side panel. */
.li__body { align-self: stretch; margin-top: 2px; font-size: var(--text-sm); line-height: var(--leading-chat); color: var(--fg); overflow-wrap: anywhere; }
.li__body :deep(> *:first-child) { margin-top: 0; }
.li__body :deep(> *:last-child) { margin-bottom: 0; }
.li__body :deep(p) { margin: 0 0 0.7em; }
.li__body :deep(ul), .li__body :deep(ol) { margin: 0 0 0.8em; padding-left: 1.3em; }
.li__body :deep(li) { margin: 0.2em 0; }
.li__body :deep(li::marker) { color: var(--fg-faint); }
.li__body :deep(li:has(> input[type='checkbox'])) { list-style: none; margin-left: -1.3em; }
.li__body :deep(input[type='checkbox']) {
  appearance: none;
  position: relative;
  width: 13px;
  height: 13px;
  margin: 0 7px 0 0;
  vertical-align: -2px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-xs);
  background: var(--bg-inset);
  opacity: 1;
}
.li__body :deep(input[type='checkbox']:checked) { border-color: var(--accent); background: var(--accent); }
/* The tick: two borders of a small box, turned. */
.li__body :deep(input[type='checkbox']:checked::after) {
  content: '';
  position: absolute;
  left: 3.5px;
  top: 0.5px;
  width: 3.5px;
  height: 7px;
  border: solid var(--accent-fg);
  border-width: 0 1.75px 1.75px 0;
  transform: rotate(45deg);
}
.li__body :deep(h1), .li__body :deep(h2), .li__body :deep(h3), .li__body :deep(h4) { font-size: var(--text-md); font-weight: 640; margin: 1.2em 0 0.4em; letter-spacing: -0.01em; }
.li__body :deep(h5), .li__body :deep(h6) { font-size: var(--text-sm); font-weight: 640; margin: 1em 0 0.3em; }
.li__body :deep(strong), .li__body :deep(b) { font-weight: 640; }
.li__body :deep(a) { color: var(--accent-ink); }
.li__body :deep(code) { font-size: 0.9em; padding: 0.1em 0.35em; border-radius: var(--radius-xs); background: var(--bg-hover); border: 1px solid var(--line-soft); }
.li__body :deep(pre) {
  margin: 0 0 0.8em;
  padding: var(--space-3);
  background: var(--bg-inset);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-md);
  overflow-x: auto;
  font-size: var(--text-xs);
  line-height: 1.55;
}
.li__body :deep(pre code) { padding: 0; border: 0; background: none; font-size: inherit; }
.li__body :deep(blockquote) { margin: 0 0 0.8em; padding-left: var(--space-3); border-left: 1px solid var(--line-strong); color: var(--fg-muted); }
.li__body :deep(hr) { border: 0; height: 1px; background: var(--line-soft); margin: 1.2em 0; }
.li__body :deep(table) { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; margin: 0 0 0.8em; font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
.li__body :deep(th), .li__body :deep(td) { padding: 4px 8px; border-bottom: 1px solid var(--line-soft); text-align: left; }
.li__body :deep(th) { color: var(--fg-muted); font-weight: 600; }
.li__body :deep(img), .li__body :deep(video) {
  display: block;
  max-width: 100%;
  height: auto;
  margin: var(--space-1) 0;
  border-radius: var(--radius-md);
}
.li__body :deep(a:has(img)) { display: inline-block; max-width: 100%; }
.li__body :deep(a:hover img) { opacity: 0.85; }
.li__body :deep(details) { margin: 0 0 0.8em; }
.li__body :deep(summary) { cursor: default; color: var(--fg-muted); }
.li__body :deep(kbd) { font-family: var(--font-mono); font-size: var(--text-2xs); padding: 1px 5px; border: 1px solid var(--line-soft); border-radius: var(--radius-xs); background: var(--bg-hover); }
</style>
