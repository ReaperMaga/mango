<script setup lang="ts">
import { importIssue } from '~/composables/orchestratorImport'
import { ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleMinus, CircleSlash, CircleX, ExternalLink, MessageSquare } from 'lucide-vue-next'
import type { LinkedItem } from '~/types/chat'
import type { GhCheck } from '~/types/ipc'
import { isJobUrl, type LinkDetail } from '~/stores/links'
import { openExternal } from '~/composables/useBackend'
import { safeHtml } from '~/utils/safeHtml'
import { shortAgo, useNow } from '~/utils/time'
import { stateOf } from '~/utils/linkState'
import { forgeName, itemNumber, providerOf } from '~/utils/forge'
import { checkSummary, sortChecks } from '~/utils/linkChecks'

/**
 * One pull request (GitLab: merge request) or issue in the Pull requests tab: title and byline,
 * the pull request's verdict band (LinksVerdict), labels, the description, then its checks as a
 * section of their own. The actions that are not about merging (open, refresh, unlink) are the
 * window's pinned foot (LinksPanel).
 */
const props = defineProps<{
  link: LinkedItem
  detail: LinkDetail | undefined
  projectPath: string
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
const comments = computed(() => {
  const n = item.value?.comments ?? 0
  return n ? t('links.item.comments', { n }, n) : ''
})
const authorInitials = computed(() => (item.value?.author?.login ?? '').slice(0, 2).toUpperCase())

/* ---------- the checks, one by one ---------- */
const CHECK_ICON = { failure: CircleX, cancelled: CircleSlash, pending: CircleDashed, success: CircleCheck, neutral: CircleMinus, skipped: CircleSlash }
const SUMMARY_ICON = { success: CircleCheck, failure: CircleX, pending: CircleDashed }
const runs = computed(() => sortChecks(item.value?.checkRuns ?? []))
const summary = computed(() => (item.value ? checkSummary(item.value, t) : null))
/** The list is open by default; the user's own choice sticks. */
const listChoice = ref<boolean | null>(null)
const listOpen = computed(() => listChoice.value ?? true)
function toggleList() { listChoice.value = !listOpen.value }
const listId = `li-checks-${useId()}`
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
    <header class="li__head">
      <h3 class="li__title selectable" :title="title">{{ title }}</h3>
      <p v-if="item" class="li__byline">
        <img v-if="item.author?.avatarUrl" class="li__avatar" :src="item.author.avatarUrl" alt="" referrerpolicy="no-referrer">
        <span v-else-if="item.author" class="li__avatar li__avatar--fallback" aria-hidden="true">{{ authorInitials }}</span>
        <i18n-t :keypath="opened.justNow ? 'links.item.openedNow' : 'links.item.openedAgo'" tag="span" scope="global" class="li__opened">
          <template #who><strong class="li__who">{{ item.author?.login ?? t('links.item.someone') }}</strong></template>
          <template #time><span class="tabular">{{ opened.time }}</span></template>
        </i18n-t>
        <span v-if="comments" class="li__comments">
          <span class="li__sep" aria-hidden="true">·</span><MessageSquare aria-hidden="true" />{{ comments }}
        </span>
        <span v-if="showRepo" class="li__repo-wrap">
          <span class="li__sep" aria-hidden="true">·</span>
          <span class="li__repo" :title="link.url">{{ link.owner }}/{{ link.repo }}</span>
        </span>
      </p>
      <p v-if="item?.kind === 'issue'" class="li__issue" :class="`is-${state.tone}`">
        <component :is="state.icon" class="li__state-icon" :class="`is-${state.tone}`" aria-hidden="true" />{{ state.word }}
      </p>
      <UiButton v-if="item?.kind === 'issue'" size="sm" @click="importIssue(projectPath, item)">{{ t('setupUI.open') }}</UiButton>
    </header>

    <LinksVerdict
      v-if="item?.kind === 'pr' && projectPath"
      :link="link"
      :item="item"
      :project-path="projectPath"
      :foreign="showRepo"
      @open-check="openCheck"
    />

    <div class="li__body-pad">
      <ul v-if="item?.labels.length" class="li__labels" :aria-label="t('links.item.labels')">
        <li v-for="l in item.labels" :key="l.name" class="li__label">
          <span class="li__label-dot" :style="{ background: labelColor(l.color) }" aria-hidden="true" />{{ l.name }}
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

    <!-- The checks under the description: enough room to read them, and one control to fold them away. -->
    <section v-if="item && runs.length" class="li__checks" :aria-label="t('links.item.checkList')">
      <button
        type="button"
        class="li__checks-head"
        :aria-expanded="listOpen"
        :aria-controls="listId"
        @click="toggleList"
      >
        <span class="li__checks-title">{{ t(`links.item.checks.${provider}`) }}</span>
        <span v-if="summary" class="li__checks-summary" :class="`is-${summary.tone}`">
          <component :is="SUMMARY_ICON[summary.tone]" class="li__checks-summary-icon" :class="{ 'is-spinning': summary.tone === 'pending' }" aria-hidden="true" />
          <span class="li__checks-summary-text">{{ summary.text }}</span>
        </span>
        <component :is="listOpen ? ChevronDown : ChevronRight" class="li__checks-chev" aria-hidden="true" />
      </button>

      <ul v-if="listOpen" :id="listId" class="li__checks-list" :aria-label="t('links.item.checkList')">
        <li v-for="(c, i) in runs" :key="`${c.workflow}/${c.name}/${i}`">
          <button
            type="button"
            class="li__check"
            :class="{ 'is-skipped': c.state === 'skipped' }"
            :disabled="!c.url || undefined"
            :title="c.description ?? (isJobUrl(c.url) ? t('links.item.showLog') : c.url ? t('links.item.openDetails', { forge }) : undefined)"
            @click="openCheck(c)"
          >
            <component :is="CHECK_ICON[c.state]" class="li__check-icon" :class="`is-${c.state}`" aria-hidden="true" />
            <span class="sr-only">{{ t(`links.run.${c.state}`) }}:</span>
            <span class="li__check-name">{{ c.name }}</span>
            <span v-if="c.required" class="li__check-req">{{ t('links.item.required') }}</span>
            <span v-if="c.workflow || c.description" class="li__check-workflow">{{ c.workflow ?? c.description }}</span>
            <ChevronRight v-if="isJobUrl(c.url)" class="li__check-go" aria-hidden="true" />
            <ExternalLink v-else-if="c.url" class="li__check-go" aria-hidden="true" />
          </button>
        </li>
      </ul>
    </section>
  </article>
</template>

<style scoped>
.li { padding: 0 0 var(--space-6); }
.li__head { padding: 4px 14px 12px; }
.li__title {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 620;
  line-height: 1.28;
  letter-spacing: -0.01em;
  color: var(--fg);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
}
.li__byline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  margin: 8px 0 0;
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--fg-subtle);
}
.li__avatar {
  width: 16px;
  height: 16px;
  flex: none;
  border-radius: 50%;
  object-fit: cover;
  background: var(--bg-hover);
}
.li__avatar--fallback {
  display: inline-grid;
  place-items: center;
  box-shadow: inset 0 0 0 1px var(--line-soft);
  color: var(--fg-muted);
  font-size: var(--text-2xs);
  font-weight: 600;
  letter-spacing: -0.02em;
}
.li__opened { min-width: 0; }
.li__who { color: var(--fg-muted); font-weight: 540; }
.li__sep { color: var(--fg-faint); }
.li__comments { display: inline-flex; align-items: center; gap: 3px; }
.li__comments svg { width: 11px; height: 11px; color: var(--fg-faint); }
.li__repo-wrap { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
.li__repo { min-width: 0; max-width: 30ch; overflow: hidden; text-overflow: ellipsis; color: var(--fg-faint); white-space: nowrap; }

.li__issue { display: flex; align-items: center; gap: 5px; margin: 9px 0 0; font-size: var(--text-sm); font-weight: 560; line-height: 1.45; }
.li__state-icon { flex: none; width: 14px; height: 14px; stroke-width: 1.9; }
.li__issue.is-running { color: var(--ripe-running-fg); }
.li__issue.is-running .li__state-icon { color: var(--ripe-running); }
.li__issue.is-queued { color: var(--ripe-queued-fg); }
.li__issue.is-queued .li__state-icon { color: var(--ripe-queued); }
.li__issue.is-done { color: var(--ripe-done-fg); }
.li__issue.is-done .li__state-icon { color: var(--ripe-done); }
.li__issue.is-error { color: var(--ripe-error-fg); }
.li__issue.is-error .li__state-icon { color: var(--ripe-error); }
.li__issue.is-idle { color: var(--fg-subtle); }
.li__issue.is-idle .li__state-icon { color: var(--fg-subtle); }

/* The description is a document on the island: one left edge, a reading measure, the checks below. */
.li__body-pad { padding: 16px 14px 0; }
.li__labels { display: flex; flex-wrap: wrap; gap: 4px; margin: 0 0 10px; padding: 0; list-style: none; }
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

.li__error { margin: 0 0 8px; font-size: var(--text-xs); line-height: 1.5; color: var(--ripe-error-fg); overflow-wrap: anywhere; }
.li__skeleton { display: grid; gap: 12px; padding-top: var(--space-1); }
.li__skeleton span { height: 10px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.li__empty { margin: 0; font-size: var(--text-xs); color: var(--fg-faint); }

/* The description, as GitHub or GitLab renders it: the chat's prose styles, a step smaller for a side panel. */
.li__body { max-width: 62ch; margin: 0; font-size: var(--text-sm); line-height: var(--leading-chat); color: var(--fg); overflow-wrap: anywhere; }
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
.li__body :deep(input[type='checkbox']:checked) { border-color: var(--accent); background: var(--paint-accent); }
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

/* The checks: a section under the description, with one line to fold it. */
.li__checks { border-top: 1px solid var(--line-soft); margin-top: 18px; }
.li__checks-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 10px 14px 9px;
  text-align: left;
  transition: background var(--dur-fast) var(--ease-out);
}
.li__checks-head:hover { background: var(--bg-hover); }
.li__checks-head:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.li__checks-title { flex: none; font-size: var(--text-sm); font-weight: 600; color: var(--fg); }
.li__checks-summary {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  margin-left: auto;
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  white-space: nowrap;
}
.li__checks-summary-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.li__checks-summary-icon { flex: none; width: 12px; height: 12px; stroke-width: 2.1; }
.li__checks-summary.is-success .li__checks-summary-icon { color: var(--ripe-done); }
.li__checks-summary.is-failure .li__checks-summary-icon { color: var(--ripe-error); }
.li__checks-summary.is-pending .li__checks-summary-icon { color: var(--ripe-running); animation: li-turn 2.4s linear infinite; }
.li__checks-chev { flex: none; width: 13px; height: 13px; color: var(--fg-faint); }
.li__checks-list { display: grid; margin: 0; padding: 0 8px 11px; list-style: none; }
.li__check {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-width: 0;
  min-height: 26px;
  padding: 3px 6px;
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  line-height: 1.4;
  text-align: left;
  color: var(--fg-muted);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.li__check:not(:disabled):hover { background: var(--bg-hover); color: var(--fg); }
.li__check:disabled { cursor: default; }
.li__check.is-skipped { color: var(--fg-faint); }
.li__check:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.li__check-icon { flex: none; width: 12px; height: 12px; stroke-width: 2.1; }
.li__check-icon.is-success { color: var(--ripe-done); }
.li__check-icon.is-failure { color: var(--ripe-error); }
.li__check-icon.is-pending { color: var(--ripe-running); animation: li-turn 2.4s linear infinite; }
.li__check-icon.is-cancelled, .li__check-icon.is-skipped, .li__check-icon.is-neutral { color: var(--fg-faint); }
@keyframes li-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .li__check-icon.is-pending, .li__checks-summary-icon.is-spinning { animation: none; } }
.li__check-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.li__check-req { flex: none; margin-left: 2px; font-size: var(--text-2xs); color: var(--fg-subtle); }
.li__check-workflow { flex: none; max-width: 40%; margin-left: auto; padding-left: 8px; overflow: hidden; text-overflow: ellipsis; font-size: var(--text-2xs); color: var(--fg-faint); white-space: nowrap; }
.li__check-go { flex: none; width: 12px; height: 12px; color: var(--fg-faint); opacity: 0; transition: opacity var(--dur-fast) var(--ease-out); }
.li__check:hover .li__check-go, .li__check:focus-visible .li__check-go { opacity: 1; }

@container (max-width: 420px) {
  .li__check-workflow { display: none; }
  .li__check-name { flex: 1; }
}
</style>
