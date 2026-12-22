<script setup lang="ts">
import { ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleSlash, CircleX, ExternalLink, MoreHorizontal, RefreshCw, Tag } from 'lucide-vue-next'
import LinksHead from '~/components/links/LinksHead.vue'
import type { GhRunAction, GhRunJob } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { useWorkspace } from '~/stores/workspace'
import { useReleases, PAGE } from '~/stores/releases'
import { useLinks } from '~/stores/links'
import { openExternal } from '~/composables/useBackend'
import { useForge } from '~/stores/forge'
import { forgeName, siteName } from '~/utils/forge'
import { formatDuration, longAgo, useNow } from '~/utils/time'
import {
  entryState, groupAssets, isActive, isBad, latestRelease, type ReleaseEntry,
} from '~/utils/releaseRuns'
import { vcsTerms } from '~/utils/vcs'

/**
 * The Releases tab of the forge window: the project's GitHub or GitLab releases, newest first, with the builds
 * that run (and drafts whose build failed) on top. A release opens to its workflow run (GitLab: its
 * pipeline), files and notes; a job of the run opens its log (LinksCheckLog, as in the Pull requests
 * window). Read through the GitHub or GitLab CLI; useReleaseWatch keeps the list current, this keeps
 * the open entry's run current.
 */

const { t } = useI18n()
const ws = useWorkspace()
const releases = useReleases()
const links = useLinks()
const now = useNow(1000)

/** A project with no GitHub or GitLab behind it (Unity VCS, Lore): what to say instead of a list. */
const forge = useForge()
watch(() => ws.activeProjectPath, p => forge.ensure(p), { immediate: true })
const noForge = computed(() => {
  const vcs = ws.activeProject?.vcs
  const p = ws.activeProjectPath
  if (!vcsTerms(vcs).forge) return vcs === 'lore' ? t('releases.lore') : t('releases.plastic')
  // A git project whose remotes name no GitHub or GitLab repository has no releases to read.
  return p && p in forge.links && !forge.connected(p) ? t('releases.noRemote') : null
})
const path = computed(() => (noForge.value || !forge.connected(ws.activeProjectPath) ? null : ws.activeProjectPath))
const list = computed(() => (path.value ? releases.lists[path.value] : undefined))
const data = computed(() => list.value?.data ?? null)
const sorted = computed(() => releases.sorted(path.value))
const latestTag = computed(() => (data.value ? latestRelease(data.value.releases)?.tag ?? null : null))
const webBase = computed(() => (data.value ? `https://${data.value.host}/${data.value.owner}/${data.value.repo}` : null))
/** GitHub or GitLab: from the list once read, from the project's remotes before. */
const provider = computed(() => data.value?.provider ?? forge.providerOf(path.value))
const gitlab = computed(() => provider.value === 'gitlab')
const site = computed(() => siteName(provider.value, data.value?.host))
/** The releases pages: GitLab keeps them under `/-/`. */
const releasesUrl = computed(() => (webBase.value ? `${webBase.value}${gitlab.value ? '/-' : ''}/releases` : null))
/** A run's actions: GitLab retries a pipeline's failed jobs, or runs the ref again. */
const rerunLabel = (failed: boolean) => (failed ? t(`releases.rerunFailed.${provider.value}`) : t(`releases.rerun.${provider.value}`))

/* ---------- the open entry ---------- */
const focusedKey = computed(() => (releases.focused && releases.focused.path === path.value ? releases.focused.key : null))
const read = computed(() => (path.value && focusedKey.value ? releases.run(path.value, focusedKey.value) : undefined))
/** The entry open: from the list, or for a finished trial build that left the list, from its own read. */
const entry = computed<ReleaseEntry | null>(() => {
  const key = focusedKey.value
  const s = sorted.value
  if (!key) return null
  const found = s && [...s.inProgress, ...s.releases].find(e => e.key === key)
  if (found) return found
  const run = read.value?.detail?.run
  return key.startsWith('run:') && run ? { kind: 'run', key, run, why: run.event === 'workflow_dispatch' ? 'trial' : 'tag' } : null
})
const run = computed(() => read.value?.detail?.run ?? entry.value?.run ?? null)

function open(e: ReleaseEntry) { if (path.value) releases.open(path.value, e.key) }
function back() { releases.back() }

// Read the open entry's run when it opens, and again when the list sees it change. (Watched as one
// string: an array would count as changed on every read, and reading changes what is read here.)
watch(() => `${path.value}|${focusedKey.value}|${entry.value?.run?.id}|${entry.value?.run?.state}|${entry.value?.run?.attempt}`, () => {
  if (path.value && focusedKey.value) void releases.loadRun(path.value, focusedKey.value)
}, { immediate: true })
// Another project: its own list.
watch(path, () => { if (releases.focused && releases.focused.path !== path.value) releases.back() })

/** While its run builds, read it every 10 seconds; when it ends, read the list too (files, published). */
let poller: ReturnType<typeof setTimeout> | undefined
function schedule() {
  clearTimeout(poller)
  const r = read.value
  if (!path.value || !focusedKey.value || !r || r.loading || !r.detail || !isActive(r.detail.run.state)) return
  const p = path.value
  const key = focusedKey.value
  poller = setTimeout(() => {
    if (document.hidden) { schedule(); return }
    void releases.loadRun(p, key)
  }, Math.max(0, 10_000 - (Date.now() - r.fetchedAt)))
}
watch(() => `${read.value?.loading}|${read.value?.fetchedAt}`, schedule, { immediate: true })
watch(() => read.value?.detail?.run.state, (state, was) => {
  if (path.value && was && isActive(was) && state && !isActive(state)) void releases.load(path.value, { force: true, quiet: true })
})
onBeforeUnmount(() => clearTimeout(poller))

/* ---------- the rows' builds: their jobs, for the steps under each ---------- */
watch(() => `${path.value}|${list.value?.fetchedAt}|${sorted.value?.inProgress.map(e => `${e.key}:${e.run?.state}`).join()}`, () => {
  const p = path.value
  if (!p || focusedKey.value) return
  for (const e of sorted.value?.inProgress ?? []) {
    const r = releases.run(p, e.key)
    if (!r?.loading) void releases.loadRun(p, e.key)
  }
}, { immediate: true })

/* ---------- a job's log, over the entry ---------- */
const head = ref<{ focus: () => void } | null>(null)
async function openJob(j: GhRunJob) {
  releases.openJob(j, run.value?.workflow ?? t('releases.workflow'))
  await nextTick()
  head.value?.focus()
}
function closeJob() { releases.closeJob() }
const jobDetail = computed(() => (releases.job ? links.jobs[releases.job.url] : undefined))
const jobRefreshing = computed(() => !!(jobDetail.value?.loading && jobDetail.value.job))
function refreshJob() { if (releases.job) void links.loadJob(releases.job.url, path.value) }

/* ---------- actions ---------- */
const refreshing = computed(() => !!(list.value?.loading && !list.value.quiet && data.value))
function refresh() {
  if (!path.value) return
  void releases.load(path.value, { force: true })
  if (focusedKey.value) void releases.loadRun(path.value, focusedKey.value)
}
const actionError = ref<string | null>(null)
watch(focusedKey, () => { actionError.value = null; confirmCancel.value = false })
const acting = computed(() => (run.value ? releases.acting[run.value.id] ?? null : null))
async function act(action: GhRunAction) {
  if (!path.value || !focusedKey.value || !run.value) return
  actionError.value = null
  try {
    await releases.act(path.value, focusedKey.value, run.value.id, action)
  } catch (e) {
    actionError.value = e instanceof Error ? e.message : String(e)
  }
}
/** Cancelling stops work: the button asks once more first. */
const confirmCancel = ref(false)
let confirmTimer: ReturnType<typeof setTimeout> | undefined
function cancelRun() {
  if (!confirmCancel.value) {
    confirmCancel.value = true
    clearTimeout(confirmTimer)
    confirmTimer = setTimeout(() => { confirmCancel.value = false }, 4000)
    return
  }
  confirmCancel.value = false
  void act('cancel')
}
onBeforeUnmount(() => clearTimeout(confirmTimer))
const runActive = computed(() => !!run.value && isActive(run.value.state))
const runBad = computed(() => !!run.value && isBad(run.value.state))
const pageUrl = computed(() => (entry.value?.kind === 'release' ? entry.value.release.url : run.value?.url ?? null))

/* ---------- rows ---------- */
const MARK = { running: CircleDashed, failed: CircleX, cancelled: CircleSlash, passed: CircleCheck, tag: Tag }
const shown = reactive({ inProgress: true, releases: true })

const TONE = { running: 'is-run', queued: '', done: 'is-done', error: 'is-fail', idle: '' }
function rowTone(e: ReleaseEntry) {
  const s = entryState(e)
  // A column of green tags would say nothing: only the latest is green.
  if (s.mark === 'tag') return e.kind === 'release' && e.release.tag === latestTag.value ? 'is-done' : ''
  return TONE[s.tone]
}
function rowTitle(e: ReleaseEntry) {
  if (e.kind === 'release') return e.release.name
  return e.why === 'trial' ? t('releases.trialBuild') : (e.run.headBranch ?? t('releases.releaseBuild'))
}
/** The state's word of a row in progress. */
function stateWord(e: ReleaseEntry) {
  const { mark } = entryState(e)
  return mark === 'tag' ? t('releases.draft') : t(`releases.state.${mark}`)
}
function jobsOf(e: ReleaseEntry) { return path.value ? releases.run(path.value, e.key)?.detail?.jobs ?? null : null }
function jobsLine(e: ReleaseEntry) {
  const jobs = jobsOf(e)
  if (!jobs?.length) return null
  const done = jobs.filter(j => !isActive(j.state)).length
  return t('releases.jobsDone', { done, total: jobs.length })
}
function elapsed(e: ReleaseEntry) {
  const r = e.run
  if (!r) return null
  const start = Date.parse(r.startedAt ?? r.createdAt)
  if (!Number.isFinite(start)) return null
  return isActive(r.state) ? formatDuration(Math.max(0, now.value - start)) : longAgo(Date.parse(r.updatedAt), now.value)
}
function filesLine(e: ReleaseEntry) {
  if (e.kind !== 'release') return null
  const n = groupAssets(e.release.assets).files
  return n ? t('releases.files', n) : null
}
/** A build's state and how far it is; a release's name in short: what it is, its tag when that is not its title, its files and when. */
function metaOf(e: ReleaseEntry): Array<{ text: string; tone?: string }> {
  const out: Array<{ text: string | null | undefined; tone?: string }> = []
  const going = entryState(e).mark !== 'tag'
  if (going) out.push({ text: stateWord(e), tone: rowTone(e) })
  if (e.kind === 'release') {
    const r = e.release
    if (r.tag === latestTag.value) out.push({ text: t('releases.latest') })
    if (r.prerelease) out.push({ text: t('releases.prerelease') })
    if (r.draft) out.push({ text: t('releases.draft') })
    else if (!r.publishedAt) out.push({ text: t('releases.upcoming') })
    if (r.tag !== r.name) out.push({ text: r.tag })
    if (going) out.push({ text: jobsLine(e) }, { text: elapsed(e) })
    else out.push({ text: filesLine(e) }, { text: longAgo(Date.parse(r.publishedAt ?? r.createdAt), now.value) })
  } else {
    if (e.why === 'trial') out.push({ text: e.run.headBranch }, { text: jobsLine(e) ?? t('releases.byHand') })
    else out.push({ text: jobsLine(e) })
    out.push({ text: elapsed(e) })
  }
  return out.filter((x): x is { text: string; tone?: string } => !!x.text)
}
/** The search goes over names, tags and branches. */
const query = ref('')
const groups = computed(() => {
  const want = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (e: ReleaseEntry) => {
    const hay = `${rowTitle(e)} ${e.kind === 'release' ? e.release.tag : e.run.headBranch ?? ''}`.toLowerCase()
    return want.every(w => hay.includes(w))
  }
  return (['inProgress', 'releases'] as const)
    .map(id => ({ id, label: id === 'inProgress' ? t('releases.inProgress') : t('releases.title'), rows: (sorted.value?.[id] ?? []).filter(hit) }))
    .filter(g => g.rows.length)
})
const more = computed<MenuItem[]>(() => {
  const url = releases.job ? jobDetail.value?.job?.url || releases.job.url : entry.value ? pageUrl.value : releasesUrl.value
  return url ? [{ label: entry.value ? t('links.openOn', { site: site.value }) : t('releases.onSite', { site: site.value }), icon: ExternalLink, onSelect: () => { void openExternal(url) } }] : []
})
const canShowOlder = computed(() => !!data.value && !!list.value && data.value.releases.length >= list.value.count && list.value.count < 100)
const loadingOlder = computed(() => !!(list.value?.loading && data.value && data.value.releases.length < list.value.count && list.value.count > PAGE))
function showOlder() { if (path.value) void releases.more(path.value) }
const empty = computed(() => !!sorted.value && !sorted.value.inProgress.length && !sorted.value.releases.length)
const backLabel = computed(() => {
  const e = entry.value
  if (!e) return ''
  return e.kind === 'release' ? e.release.tag : e.why === 'trial' ? t('releases.trialBuild') : e.run.headBranch ?? ''
})
</script>

<template>
  <!-- Under the forge window's first row (AppForgePanel). -->
  <section class="m-tool" :aria-label="t('releases.title')" @keydown.esc="releases.job ? closeJob() : undefined">
    <component
      :is="entry ? LinksHead : 'div'"
      v-if="path"
      ref="head"
      v-bind="entry ? {
        back: releases.job ? `${t('releases.back', { name: backLabel })} (Esc)` : t('releases.all'),
        label: releases.job ? backLabel : rowTitle(entry),
      } : { class: 'm-tool__r' }"
      @back="releases.job ? closeJob() : back()"
    >
      <UiSearch v-if="!entry" v-model="query" :label="t('releases.find')" />
      <UiIconButton :label="t('releases.readAgain')" :disabled="(releases.job ? jobRefreshing : refreshing) || undefined" @click="releases.job ? refreshJob() : refresh()">
        <span v-if="releases.job ? jobRefreshing : refreshing" class="btn__spin" aria-hidden="true" /><RefreshCw v-else />
      </UiIconButton>
      <UiMenu v-if="more.length" :items="more" placement="bottom-end" :width="232" :max-width="360" :label="t('common.actions.more')">
        <template #default="{ toggle, open: menuOpen }">
          <UiIconButton :label="t('common.actions.more')" :active="menuOpen" @click="toggle"><MoreHorizontal /></UiIconButton>
        </template>
      </UiMenu>
    </component>

    <div class="m-tool__b" :class="{ 'rp__b': path }">
      <p v-if="noForge || !path" class="m-note">{{ noForge ?? t('releases.noProject') }}</p>

      <LinksCheckLog v-else-if="releases.job && entry" :key="releases.job.url" :run="run" :check="releases.job" :project-path="path" />

      <ReleasesItem v-else-if="entry && data" :key="entry.key" :entry="entry" :read="read" :runs="data.runs" :provider="provider" :latest="entry.kind === 'release' && entry.release.tag === latestTag" @open-job="openJob" />

      <!-- Nothing read yet -->
      <template v-else-if="!data && list?.error">
        <p class="m-note is-fail selectable" role="alert">{{ list.error }}</p>
        <LinksHostingButton :error="list.error" />
        <div class="rp__act"><UiButton size="sm" @click="refresh">{{ t('common.actions.retry') }}</UiButton></div>
      </template>
      <p v-else-if="!data" class="m-note" role="status">{{ t('links.reading', { forge: forgeName(provider) }) }}</p>

      <!-- No releases -->
      <template v-else-if="empty">
        <p class="m-note" :title="t(`releases.noneHint.${provider}`, { site })">{{ t('releases.none', { site }) }}</p>
        <div class="m-code m-code--in rp__cmd selectable">git tag v1.0.0 &amp;&amp; git push origin v1.0.0</div>
        <div v-if="releasesUrl" class="rp__act"><UiButton @click="openExternal(`${releasesUrl}/new`)">{{ t('releases.new', { site }) }}</UiButton></div>
      </template>

      <!-- The list -->
      <template v-else>
        <p v-if="list?.error" class="m-note is-fail" role="alert">{{ t('links.couldNotRefresh', { error: list.error }) }}</p>
        <p v-if="!groups.length" class="m-note" role="status">{{ t('shell.menu.noMatches') }}</p>
        <section v-for="g in groups" :key="g.id" class="rp__sec">
          <!-- Named only when there is something going on beside the releases. -->
          <button v-if="g.id === 'inProgress' || groups.length > 1" type="button" class="m-head" :aria-expanded="shown[g.id]" @click="shown[g.id] = !shown[g.id]">
            <b>{{ g.label }}</b><span class="tabular">{{ g.rows.length }}</span>
            <component :is="shown[g.id] ? ChevronDown : ChevronRight" aria-hidden="true" />
          </button>
          <ul v-if="shown[g.id] || groups.length === 1" class="rp__rows" :aria-label="g.label">
            <li v-for="e in g.rows" :key="e.key">
              <button type="button" class="m-row m-row--end0 is-two" @click="open(e)">
                <component :is="MARK[entryState(e).mark]" :class="rowTone(e)" aria-hidden="true" />
                <span class="m-row__m">
                  <span class="rp__name">{{ rowTitle(e) }}</span>
                  <span class="m-row__s tabular"><template v-for="(m, i) in metaOf(e)" :key="i"><template v-if="i"> · </template><span :class="m.tone">{{ m.text }}</span></template></span>
                </span>
              </button>
            </li>
          </ul>
        </section>
        <UiButton v-if="canShowOlder && !query.trim()" variant="ghost" size="sm" :loading="loadingOlder" @click="showOlder">{{ t('releases.showOlder') }}</UiButton>
      </template>
    </div>

    <footer v-if="entry && !releases.job && (actionError || (run && (runBad || runActive)))" class="m-tool__f">
      <p v-if="actionError" class="m-note is-fail rp__error selectable" role="alert">{{ actionError }}</p>
      <div class="m-acts m-acts--fill">
        <UiButton v-if="runBad && run" :loading="acting === 'rerun-failed' || acting === 'rerun'" @click="act(run.state === 'failure' ? 'rerun-failed' : 'rerun')">{{ rerunLabel(run.state === 'failure') }}</UiButton>
        <UiButton
          v-if="runActive"
          :variant="confirmCancel ? 'danger' : 'secondary'"
          :loading="acting === 'cancel'"
          :title="confirmCancel ? t(`releases.stopAgain.${provider}`, { site }) : t(`releases.stop.${provider}`, { site })"
          @click="cancelRun"
        >{{ confirmCancel ? t(`releases.cancelAsk.${provider}`) : t(`releases.cancel.${provider}`) }}</UiButton>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.rp__b { padding-top: 0; }
.rp__sec + .rp__sec { margin-top: 8px; }
.rp__rows { margin: 0; padding: 0; list-style: none; }
.rp__name { display: block; color: var(--fg); overflow-wrap: anywhere; }
.m-row > svg.is-run { color: var(--ripe-running-fg); }
.m-row > svg.is-fail { color: var(--ripe-error-fg); }
.m-row > svg.is-done { color: var(--ripe-done-fg); }
.m-note { margin: 0; }
.m-note.is-fail { color: var(--ripe-error-fg); }
.rp__act { padding: 4px 8px 8px; }
.rp__cmd { margin: 4px 8px 8px; }
.rp__error { padding: 0 8px; }
</style>
