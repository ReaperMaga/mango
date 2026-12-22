<script setup lang="ts">
import { importIssue } from '~/composables/orchestratorImport'
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-vue-next'
import type { LinkedItem } from '~/types/chat'
import type { GhCheck } from '~/types/ipc'
import { isJobUrl, type LinkDetail } from '~/stores/links'
import { openExternal } from '~/composables/useBackend'
import { shortAgo, useNow } from '~/utils/time'
import { stateOf } from '~/utils/linkState'
import { RUN_ICON, linkTone, runTone } from '~/utils/forgeState'
import { forgeName, itemNumber, providerOf } from '~/utils/forge'
import { checkSummary, sortChecks } from '~/utils/linkChecks'

/**
 * One pull request (GitLab: merge request) or issue in the Pull requests tab: its title, who opened it,
 * its branches, size and labels, the description, then its checks. Whether it can merge is the window's
 * foot (LinksVerdict), its other actions the row on top (LinksPanel).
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
const opened = computed(() => {
  const at = item.value?.createdAt ? Date.parse(item.value.createdAt) : Number.NaN
  return { justNow: Math.round((now.value - at) / 1000) < 45, time: Number.isNaN(at) ? '' : shortAgo(at, now.value) }
})
const comments = computed(() => {
  const n = item.value?.comments ?? 0
  return n ? t('links.item.comments', { n }, n) : ''
})
const size = computed(() => {
  const it = item.value
  return it && (it.additions !== null || it.deletions !== null) ? it : null
})

/* ---------- the checks, one by one ---------- */
const runs = computed(() => sortChecks(item.value?.checkRuns ?? []))
const summary = computed(() => (item.value ? checkSummary(item.value, t) : null))
const SUMMARY_TONE = { success: '', failure: 'is-fail', pending: 'is-run' }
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

</script>

<template>
  <article :aria-label="t('links.item.label', { noun: state.noun, number })">
    <header class="m-row m-row--end0 is-two">
      <component :is="state.icon" :class="linkTone(state.tone)" aria-hidden="true" />
      <div class="m-row__m">
        <h3 class="li__title selectable">{{ title }}</h3>
        <p class="li__by">
          {{ state.word }}<template v-if="item"> · <i18n-t :keypath="opened.justNow ? 'links.item.openedNow' : 'links.item.openedAgo'" tag="span" scope="global"><template #who>{{ item.author?.login ?? t('links.item.someone') }}</template><template #time>{{ opened.time }}</template></i18n-t></template><template v-if="comments"> · {{ comments }}</template><span v-if="showRepo" :title="link.url"> · {{ link.owner }}/{{ link.repo }}</span>
        </p>
      </div>
    </header>

    <p v-if="detail?.error" class="m-note is-fail selectable" role="alert">
      {{ item ? t('links.couldNotRefresh', { error: detail.error }) : detail.error }}
    </p>
    <LinksHostingButton :error="detail?.error" />
    <p v-if="!item && detail?.loading" class="m-note" role="status">{{ t('links.reading', { forge }) }}</p>

    <template v-if="item">
      <div v-if="item.headRef || size || item.labels.length" class="li__facts">
        <div v-if="item.headRef" class="m-kv"><span>{{ t('links.item.branch') }}</span><span :title="item.headRef">{{ item.headRef }}</span></div>
        <div v-if="item.baseRef" class="m-kv"><span>{{ t('links.item.base') }}</span><span :title="item.baseRef">{{ item.baseRef }}</span></div>
        <div v-if="size" class="m-kv"><span>{{ t('links.item.changes') }}</span><span class="tabular"><span class="li__add">+{{ size.additions ?? 0 }}</span> <span class="li__del">−{{ size.deletions ?? 0 }}</span><template v-if="size.changedFiles !== null">{{ ' ' }}{{ t('links.item.inFiles', { n: size.changedFiles }, size.changedFiles) }}</template></span></div>
        <div v-if="item.labels.length" class="m-kv"><span>{{ t('links.item.labels') }}</span><span :title="item.labels.map(l => l.name).join(', ')">{{ item.labels.map(l => l.name).join(', ') }}</span></div>
      </div>
      <div v-if="item.kind === 'issue'" class="li__act"><UiButton @click="importIssue(projectPath, item)">{{ t('setupUI.open') }}</UiButton></div>
      <LinksBody :html="item.bodyHtml" :base="item.url" :empty="t('links.item.noDescription')" />

      <!-- The checks under the description, and one control to fold them away. -->
      <section v-if="runs.length" class="li__checks" :aria-label="t('links.item.checkList')">
        <button type="button" class="m-head" :aria-expanded="listOpen" :aria-controls="listId" @click="toggleList">
          <b>{{ t(`links.item.checks.${provider}`) }}</b>
          <span v-if="summary" class="m-cut" :class="SUMMARY_TONE[summary.tone]">{{ summary.text }}</span>
          <component :is="listOpen ? ChevronDown : ChevronRight" aria-hidden="true" />
        </button>
        <ul v-if="listOpen" :id="listId" class="li__list" :aria-label="t('links.item.checkList')">
          <li v-for="(c, i) in runs" :key="`${c.workflow}/${c.name}/${i}`">
            <button
              type="button"
              class="m-row"
              :disabled="!c.url || undefined"
              :title="c.description ?? (isJobUrl(c.url) ? t('links.item.showLog') : c.url ? t('links.item.openDetails', { forge }) : undefined)"
              @click="openCheck(c)"
            >
              <component :is="RUN_ICON[c.state]" :class="runTone(c.state)" aria-hidden="true" />
              <span class="m-row__t">
                <span class="sr-only">{{ t(`links.run.${c.state}`) }}:</span>
                <span class="m-cut li__name">{{ c.name }}</span>
                <span v-if="c.workflow || c.description" class="m-cut m-quiet m-small">{{ c.workflow ?? c.description }}</span>
              </span>
              <span class="m-row__e">
                <span v-if="c.required">{{ t('links.item.required') }}</span>
                <ExternalLink v-if="c.url && !isJobUrl(c.url)" aria-hidden="true" />
              </span>
            </button>
          </li>
        </ul>
      </section>
    </template>
  </article>
</template>

<style scoped>
.li__title { margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); color: var(--fg); overflow-wrap: anywhere; }
.li__by { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
.m-row > svg.is-run { color: var(--ripe-running-fg); }
.m-row > svg.is-fail { color: var(--ripe-error-fg); }
.m-row > svg.is-done { color: var(--ripe-done-fg); }
.m-note { margin: 0; }
.m-note.is-fail { color: var(--ripe-error-fg); }
.li__facts { padding: 4px 0; }
.li__act { padding: 4px 8px 8px; }
.li__add { color: var(--diff-add-fg); }
.li__del { color: var(--diff-del-fg); }
.li__checks { margin-top: 8px; }
.li__checks .m-head .is-run { color: var(--ripe-running-fg); }
.li__checks .m-head .is-fail { color: var(--ripe-error-fg); }
.li__list { margin: 0; padding: 0; list-style: none; }
.li__name { flex: none; max-width: 75%; }
</style>
