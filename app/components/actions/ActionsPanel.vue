<script setup lang="ts">
import { ExternalLink, MoreHorizontal, RefreshCw } from 'lucide-vue-next'
import LinksHead from '~/components/links/LinksHead.vue'
import type { GhRun, GhRunAction, GhRunJob } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { useWorkspace } from '~/stores/workspace'
import { useActions, RUN_PAGE } from '~/stores/actions'
import { useReleases } from '~/stores/releases'
import { useLinks } from '~/stores/links'
import { useGit } from '~/stores/git'
import { useThreads } from '~/stores/threads'
import { useForge } from '~/stores/forge'
import { openExternal } from '~/composables/useBackend'
import { forgeName, siteName } from '~/utils/forge'
import { RUN_ICON, runTone } from '~/utils/forgeState'
import { formatDuration, longAgo, useNow } from '~/utils/time'
import { isActive, runDuration, runKey } from '~/utils/releaseRuns'
import { groupRuns, knownEvent, rerunOf, workflowsOf } from '~/utils/actionRuns'
import { vcsTerms } from '~/utils/vcs'

/**
 * The Actions tab of the forge window: the project's recent GitHub Actions runs (GitLab: pipelines), all
 * branches' or the current branch's, those going on top. A run opens to its jobs (ActionsRun); a job opens
 * its log (LinksCheckLog). Which runs show is in the ⋯ menu, and said above the list when it is not all of
 * them. A run can be re-run or cancelled at the window's foot. useActionsWatch keeps the list current;
 * this keeps the open run current.
 */

const { t } = useI18n()
const ws = useWorkspace()
const actions = useActions()
const releases = useReleases()
const links = useLinks()
const git = useGit()
const threads = useThreads()
const now = useNow(1000)

const forge = useForge()
watch(() => ws.activeProjectPath, p => forge.ensure(p), { immediate: true })
/** Only a project whose remotes name a GitHub (or GitLab) repository has runs to show. */
const noForge = computed(() => {
  const p = ws.activeProjectPath
  if (!vcsTerms(ws.activeProject?.vcs).forge || (p && p in forge.links && !forge.connected(p))) return t('actions.noForge')
  return null
})
const path = computed(() => (noForge.value || !forge.connected(ws.activeProjectPath) ? null : ws.activeProjectPath))
const branch = computed(() => git.status(threads.workdir ?? ws.activeProjectPath)?.branch ?? null)
const shownBranch = computed(() => (actions.scope === 'branch' ? branch.value : null))
const needsBranch = computed(() => actions.scope === 'branch' && !branch.value)
const list = computed(() => (needsBranch.value ? undefined : actions.list(path.value, shownBranch.value)))
const data = computed(() => list.value?.data ?? null)

const provider = computed(() => data.value?.provider ?? forge.providerOf(path.value))
const site = computed(() => siteName(provider.value, data.value?.host))
const title = computed(() => t(`actions.title.${provider.value}`))
const webBase = computed(() => (data.value ? `https://${data.value.host}/${data.value.owner}/${data.value.repo}` : null))
const siteUrl = computed(() => (webBase.value ? `${webBase.value}${provider.value === 'gitlab' ? '/-/pipelines' : '/actions'}` : null))

/* ---------- filters ---------- */
const workflows = computed(() => workflowsOf(data.value?.runs ?? []))
// A workflow that is not in this list any more (another project, another branch) stops filtering.
watch(workflows, (w) => { if (actions.workflow !== null && data.value && !w.some(x => x.id === actions.workflow)) actions.setWorkflow(null) })
const workflowName = computed(() => workflows.value.find(w => w.id === actions.workflow)?.name ?? null)
/** What the list is narrowed to, in words; null for everything. */
const narrowed = computed(() => [actions.scope === 'branch' ? branch.value ?? t('actions.scope.branch') : null, workflowName.value].filter(Boolean).join(' · ') || null)
const more = computed<MenuItem[]>(() => {
  const url = actions.job ? jobDetail.value?.job?.url || actions.job.url : focusedId.value !== null ? run.value?.url : siteUrl.value
  const out: MenuItem[] = url ? [{ label: t('links.openOn', { site: site.value }), icon: ExternalLink, onSelect: () => { void openExternal(url) } }] : []
  if (focusedId.value !== null) return out
  for (const s of ['all', 'branch'] as const) {
    out.push({
      ...(s === 'all' ? { group: t('actions.scopeLabel') } : {}),
      label: t(`actions.scope.${s}`), aside: s === 'branch' ? branch.value ?? undefined : undefined,
      check: 'radio', checked: actions.scope === s, onSelect: () => actions.setScope(s),
    })
  }
  if (workflows.value.length > 1) {
    out.push({ group: t('actions.workflow'), label: t('actions.allWorkflows'), check: 'radio', checked: actions.workflow === null, onSelect: () => actions.setWorkflow(null) })
    for (const w of workflows.value) out.push({ label: w.name, aside: String(w.count), check: 'radio', checked: actions.workflow === w.id, onSelect: () => actions.setWorkflow(w.id) })
  }
  return out
})
const grouped = computed(() => groupRuns(data.value?.runs ?? [], actions.workflow))
/** The search goes over titles, workflows, branches and numbers. */
const query = ref('')
const groups = computed(() => {
  const want = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (r: GhRun) => {
    const hay = `${rowTitle(r)} ${r.workflow} ${r.headBranch ?? ''} #${r.number}`.toLowerCase()
    return want.every(w => hay.includes(w))
  }
  return (['active', 'done'] as const)
    .map(id => ({ id, label: id === 'active' ? t('actions.running') : t('actions.recent'), rows: grouped.value[id].filter(hit) }))
    .filter(g => g.rows.length)
})

/* ---------- the open run ---------- */
const focusedId = computed(() => (actions.focused && actions.focused.path === path.value ? actions.focused.id : null))
const read = computed(() => (path.value && focusedId.value !== null ? releases.run(path.value, runKey(focusedId.value)) : undefined))
/** The open run: as read with its jobs, else as the list knows it. */
const run = computed<GhRun | null>(() => {
  const id = focusedId.value
  if (id === null) return null
  return read.value?.detail?.run ?? data.value?.runs.find(r => r.id === id) ?? null
})

function open(r: GhRun) { if (path.value) actions.open(path.value, r.id) }
function back() { actions.back() }

// Read the open run when it opens, and again when the list sees it change.
const listed = computed(() => (focusedId.value !== null ? data.value?.runs.find(r => r.id === focusedId.value) : undefined))
watch(() => `${path.value}|${focusedId.value}|${listed.value?.state}|${listed.value?.attempt}`, () => {
  if (path.value && focusedId.value !== null) void actions.loadRun(path.value, focusedId.value)
}, { immediate: true })
watch(path, () => { if (actions.focused && actions.focused.path !== path.value) actions.back() })

/** While it runs, read it every 5 seconds; when it ends, read the list too. */
let poller: ReturnType<typeof setTimeout> | undefined
function schedule() {
  clearTimeout(poller)
  const r = read.value
  const p = path.value
  const id = focusedId.value
  if (!p || id === null || !r || r.loading || !r.detail || !isActive(r.detail.run.state)) return
  poller = setTimeout(() => {
    if (document.hidden) { schedule(); return }
    void actions.loadRun(p, id)
  }, Math.max(0, 5_000 - (Date.now() - r.fetchedAt)))
}
watch(() => `${read.value?.loading}|${read.value?.fetchedAt}`, schedule, { immediate: true })
watch(() => read.value?.detail?.run.state, (state, was) => {
  if (path.value && was && isActive(was) && state && !isActive(state)) void actions.load(path.value, shownBranch.value, { force: true, quiet: true })
})
onBeforeUnmount(() => clearTimeout(poller))

/* ---------- the jobs of the runs going, for the steps under each row ---------- */
watch(() => `${path.value}|${list.value?.fetchedAt}|${grouped.value.active.map(r => `${r.id}:${r.state}`).join()}`, () => {
  const p = path.value
  if (!p || focusedId.value !== null) return
  for (const r of grouped.value.active.slice(0, 6)) {
    if (!releases.run(p, runKey(r.id))?.loading) void actions.loadRun(p, r.id)
  }
}, { immediate: true })
function jobsOf(r: GhRun) { return path.value ? releases.run(path.value, runKey(r.id))?.detail?.jobs ?? null : null }

/* ---------- a job's log, over the run ---------- */
const head = ref<{ focus: () => void } | null>(null)
async function openJob(j: GhRunJob) {
  actions.openJob(j, run.value?.workflow ?? t('actions.workflow'))
  await nextTick()
  head.value?.focus()
}
function closeJob() { actions.closeJob() }
const jobDetail = computed(() => (actions.job ? links.jobs[actions.job.url] : undefined))
const jobRefreshing = computed(() => !!(jobDetail.value?.loading && jobDetail.value.job))
function refreshJob() { if (actions.job) void links.loadJob(actions.job.url, path.value) }

/* ---------- actions on the open run ---------- */
const refreshing = computed(() => !!(list.value?.loading && !list.value.quiet && data.value))
function refresh() {
  if (!path.value || needsBranch.value) return
  void actions.load(path.value, shownBranch.value, { force: true })
  if (focusedId.value !== null) void actions.loadRun(path.value, focusedId.value)
}
const actionError = ref<string | null>(null)
watch(focusedId, () => { actionError.value = null; confirmCancel.value = false })
const acting = computed(() => (run.value ? actions.acting[run.value.id] ?? null : null))
async function act(action: GhRunAction) {
  if (!path.value || !run.value) return
  actionError.value = null
  try {
    await actions.act(path.value, shownBranch.value, run.value.id, action)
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
const rerun = computed(() => (run.value ? rerunOf(run.value) : null))
const rerunLabel = computed(() => (rerun.value === 'rerun-failed' ? t(`releases.rerunFailed.${provider.value}`) : t(`releases.rerun.${provider.value}`)))
/** A finished run can also run again whole, even when it passed. */
const runAgain = computed(() => !!run.value && !isActive(run.value.state) && !rerun.value)

/* ---------- rows ---------- */
const rowTitle = (r: GhRun) => r.title || (provider.value === 'gitlab' && r.workflow === 'Pipeline' ? t('actions.noTitle', { n: r.number }) : r.workflow)
const eventWord = (r: GhRun) => { const e = knownEvent(r.event); return e ? t(`actions.event.${e}`) : r.event }
/** "CI · main · failed after 6m · 3 h ago": the workflow, the branch, how it stands, when. */
function metaOf(r: GhRun): Array<{ text: string; tone?: string }> {
  const out: Array<{ text: string | null | undefined; tone?: string }> = [{ text: r.workflow === rowTitle(r) ? null : r.workflow }]
  if (!shownBranch.value) out.push({ text: r.headBranch })
  if (isActive(r.state)) {
    const start = Date.parse(r.startedAt ?? r.createdAt)
    const time = Number.isFinite(start) ? formatDuration(Math.max(0, now.value - start)) : ''
    out.push({ text: r.state === 'queued' ? t('actions.state.queued') : t('actions.runningFor', { time }), tone: runTone(r.state) }, { text: jobsLine(r) })
  } else {
    const ms = runDuration(r)
    const time = ms === null ? '' : formatDuration(ms)
    out.push(r.state === 'success' ? { text: time } : { text: r.state === 'failure' && time ? t('actions.failedAfter', { time }) : t(`actions.state.${r.state}`), tone: runTone(r.state) })
    out.push({ text: longAgo(Date.parse(r.updatedAt), now.value) })
  }
  return out.filter((x): x is { text: string; tone?: string } => !!x.text)
}
function jobsLine(r: GhRun) {
  const jobs = jobsOf(r)
  return jobs?.length ? t('releases.jobsDone', { done: jobs.filter(j => !isActive(j.state)).length, total: jobs.length }) : null
}
const tooltip = (r: GhRun) => `${r.workflow} #${r.number} · ${eventWord(r)}`
const canShowMore = computed(() => !!data.value && !!list.value && data.value.runs.length >= list.value.count && list.value.count < 100)
const loadingMore = computed(() => !!(list.value?.loading && data.value && list.value.count > RUN_PAGE))
function showMore() { if (path.value) void actions.more(path.value, shownBranch.value) }
const empty = computed(() => !!data.value && !grouped.value.active.length && !grouped.value.done.length)
const backLabel = computed(() => (run.value ? `#${run.value.number}` : ''))
</script>

<template>
  <!-- Under the forge window's first row (AppForgePanel). -->
  <section class="m-tool" :aria-label="title" @keydown.esc="actions.job ? closeJob() : undefined">
    <component
      :is="focusedId !== null ? LinksHead : 'div'"
      v-if="path"
      ref="head"
      v-bind="focusedId !== null ? {
        back: actions.job ? `${t('actions.back', { name: backLabel })} (Esc)` : t('actions.all'),
        label: backLabel, name: actions.job && run ? rowTitle(run) : undefined,
      } : { class: 'm-tool__r' }"
      @back="actions.job ? closeJob() : back()"
    >
      <UiSearch v-if="focusedId === null" v-model="query" :label="t('actions.find')" />
      <UiIconButton :label="t('actions.readAgain')" :disabled="(actions.job ? jobRefreshing : refreshing) || needsBranch || undefined" @click="actions.job ? refreshJob() : refresh()">
        <span v-if="actions.job ? jobRefreshing : refreshing" class="btn__spin" aria-hidden="true" /><RefreshCw v-else />
      </UiIconButton>
      <UiMenu v-if="more.length" :items="more" placement="bottom-end" :width="232" :max-width="360" :label="t('common.actions.more')">
        <template #default="{ toggle, open: menuOpen }">
          <UiIconButton :label="t('common.actions.more')" :active="menuOpen" @click="toggle"><MoreHorizontal /></UiIconButton>
        </template>
      </UiMenu>
    </component>

    <div class="m-tool__b" :class="{ 'ap__b': path }">
      <p v-if="noForge || !path" class="m-note">{{ noForge ?? t('actions.noProject') }}</p>

      <LinksCheckLog v-else-if="actions.job && run" :key="actions.job.url" :run="run" :check="actions.job" :project-path="path" />

      <template v-else-if="focusedId !== null">
        <ActionsRun v-if="run" :key="run.id" :project-path="path" :run="run" :read="read" :runs="data?.runs ?? []" :provider="provider" @open-job="openJob" />
        <p v-else-if="read?.error" class="m-note is-fail selectable" role="alert">{{ read.error }}</p>
        <p v-else class="m-note" role="status">{{ t('links.reading', { forge: forgeName(provider) }) }}</p>
      </template>

      <template v-else>
        <!-- Not all of them: what the list is narrowed to, and the way back to everything. -->
        <div v-if="narrowed" class="m-head ap__narrowed">
          <b class="m-cut" :title="narrowed">{{ narrowed }}</b>
          <UiButton variant="ghost" size="sm" class="ap__all" @click="actions.setScope('all'); actions.setWorkflow(null)">{{ t('actions.showAll') }}</UiButton>
        </div>
        <p v-if="needsBranch" class="m-note">{{ t('actions.noBranch') }}</p>
        <!-- Nothing read yet -->
        <template v-else-if="!data && list?.error">
          <p class="m-note is-fail selectable" role="alert">{{ list.error }}</p>
          <LinksHostingButton :error="list.error" />
          <div class="ap__act"><UiButton size="sm" @click="refresh">{{ t('common.actions.retry') }}</UiButton></div>
        </template>
        <p v-else-if="!data" class="m-note" role="status">{{ t('links.reading', { forge: forgeName(provider) }) }}</p>
        <p v-else-if="empty" class="m-note">{{ shownBranch ? t(`actions.noneBranch.${provider}`, { branch: shownBranch }) : t(`actions.none.${provider}`) }} {{ t(`actions.noneHint.${provider}`) }}</p>

        <!-- The list -->
        <template v-else>
          <p v-if="list?.error" class="m-note is-fail" role="alert">{{ t('links.couldNotRefresh', { error: list.error }) }}</p>
          <p v-if="!groups.length" class="m-note" role="status">{{ t('shell.menu.noMatches') }}</p>
          <!-- Running ones stand on top; their colour says which they are, so the groups need no headings. -->
          <ul v-for="g in groups" :key="g.id" class="ap__rows" :aria-label="g.label">
            <li v-for="r in g.rows" :key="r.id">
              <button type="button" class="m-row m-row--end0 is-two" :title="tooltip(r)" @click="open(r)">
                <component :is="RUN_ICON[r.state]" :class="runTone(r.state)" aria-hidden="true" />
                <span class="m-row__m">
                  <span class="sr-only">{{ t(`actions.state.${r.state}`) }}:</span>
                  <span class="ap__name">{{ rowTitle(r) }}</span>
                  <span class="m-row__s tabular"><template v-for="(m, i) in metaOf(r)" :key="i"><template v-if="i"> · </template><span :class="m.tone">{{ m.text }}</span></template></span>
                </span>
              </button>
            </li>
          </ul>
          <UiButton v-if="canShowMore && !query.trim()" variant="ghost" size="sm" :loading="loadingMore" @click="showMore">{{ t('actions.showMore') }}</UiButton>
        </template>
      </template>
    </div>

    <footer v-if="run && !actions.job" class="m-tool__f">
      <p v-if="actionError" class="m-note is-fail ap__error selectable" role="alert">{{ actionError }}</p>
      <div class="m-acts m-acts--fill">
        <UiButton v-if="rerun || runAgain" :loading="acting === 'rerun-failed' || acting === 'rerun'" @click="act(rerun ?? 'rerun')">{{ rerun ? rerunLabel : t(`releases.rerun.${provider}`) }}</UiButton>
        <UiButton
          v-if="isActive(run.state)"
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
.ap__b { padding-top: 0; }
.ap__rows { margin: 0; padding: 0; list-style: none; }
.ap__name { display: block; color: var(--fg); overflow-wrap: anywhere; }
.m-row > svg.is-run { color: var(--ripe-running-fg); }
.m-row > svg.is-fail { color: var(--ripe-error-fg); }
.m-row > svg.is-done { color: var(--ripe-done-fg); }
.m-note { margin: 0; }
.m-note.is-fail { color: var(--ripe-error-fg); }
.ap__act { padding: 4px 8px 8px; }
.ap__all { margin-left: auto; }
.ap__error { padding: 0 8px; }
</style>
