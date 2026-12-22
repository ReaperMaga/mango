<script setup lang="ts">
import { ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleSlash, CircleX, Download, Tag } from 'lucide-vue-next'
import type { ForgeProvider, GhRun, GhRunJob, GhRunState } from '~/types/ipc'
import type { RunRead } from '~/stores/releases'
import { openExternal } from '~/composables/useBackend'
import { formatLocale } from '~/i18n'
import { capital } from '~/utils/forge'
import { RUN_ICON, runTone } from '~/utils/forgeState'
import { formatDuration, shortAgo, useNow } from '~/utils/time'
import {
  entryState, firstFailure, formatSize, groupAssets, isActive, jobSummary, runDuration, sortJobs, totalDownloads, typicalDuration,
  type ReleaseEntry,
} from '~/utils/releaseRuns'

/**
 * One release in the Releases tool window, or a release workflow run that has no release: its state,
 * tag and commit, the workflow run (GitLab: pipeline) that builds it with its jobs (a job opens its
 * log), then its files by platform and its notes as GitHub or GitLab renders them. Actions sit in the
 * window's foot.
 */
const props = defineProps<{
  entry: ReleaseEntry
  /** Its run with jobs, as last read. */
  read: RunRead | undefined
  /** The repository's recent runs, to tell how long a build usually takes. */
  runs: GhRun[]
  latest: boolean
  /** Where it lives; GitHub unless said. */
  provider?: ForgeProvider
}>()
const gitlab = computed(() => props.provider === 'gitlab')
/** The run's name before its summary; a GitLab pipeline without a name of its own goes without ("Pipeline" is the label already). */
const flowName = computed(() => (run.value && !(gitlab.value && run.value.workflow === 'Pipeline') ? `${run.value.workflow} · ` : ''))
const emit = defineEmits<{ openJob: [job: GhRunJob] }>()

const { t } = useI18n()
const now = useNow(1000)
const release = computed(() => (props.entry.kind === 'release' ? props.entry.release : null))
/** The run as read with its jobs, else as the list knows it. */
const run = computed<GhRun | null>(() => props.read?.detail?.run ?? props.entry.run)
const jobs = computed(() => sortJobs(props.read?.detail?.jobs ?? []))
const state = computed(() => entryState({ ...props.entry, run: run.value } as ReleaseEntry))
const summary = computed(() => (jobs.value.length ? { tone: jobSummary(jobs.value).tone, text: summaryText(jobs.value) } : null))
/** `jobSummary`'s line, in the interface's language. */
function summaryText(all: GhRunJob[]): string {
  const n = (...s: GhRunState[]) => all.filter(j => s.includes(j.state)).length
  const [failedJobs, activeJobs, passed, skipped] = [n('failure'), n('pending', 'queued'), n('success'), n('skipped', 'neutral')]
  if (activeJobs) {
    return failedJobs
      ? t('releases.summary.failedRunning', { failed: failedJobs, active: activeJobs })
      : t('releases.summary.done', { finished: all.length - activeJobs, total: all.length })
  }
  if (failedJobs) return passed ? t('releases.summary.failedPassed', { failed: failedJobs, passed }) : t('releases.summary.failed', { failed: failedJobs })
  if (n('cancelled')) return t('releases.summary.cancelled')
  return skipped ? t('releases.summary.passedSkipped', { skipped }) : t('releases.summary.passed')
}
/** The toggle's words: the run's name, what its jobs add up to, and how long a finished run took. */
const summaryLine = computed(() => {
  const text = summary.value?.text ?? ''
  const line = flowName.value ? `${flowName.value}${text}` : capital(text)
  return took.value && !active.value ? t('releases.summary.took', { summary: line, took: took.value }) : line
})
const stateWord = computed(() => {
  const r = release.value
  if (state.value.mark !== 'tag' || !r) return t(`releases.state.${state.value.mark}`)
  if (r.draft) return t('releases.draft')
  if (!r.publishedAt) return t('releases.upcoming')
  return r.prerelease ? t('releases.prerelease') : t('releases.state.published')
})
const active = computed(() => !!run.value && isActive(run.value.state))

const title = computed(() => {
  const e = props.entry
  if (e.kind === 'release') return e.release.name
  return e.why === 'trial' ? t('releases.trialBuild') : (e.run.headBranch ?? t('releases.releaseBuild'))
})

const ago = (iso: string | null | undefined) => {
  const at = iso ? Date.parse(iso) : Number.NaN
  if (!Number.isFinite(at)) return null
  const s = Math.max(0, Math.round((now.value - at) / 1000))
  if (s < 45) return t('common.time.justNow')
  const m = Math.round(s / 60)
  if (m < 60) return t('common.time.minAgo', { n: m })
  const h = Math.round(m / 60)
  if (h < 24) return t('releases.hoursAgo', h)
  const d = Math.round(h / 24)
  return d < 7 ? t('common.time.daysAgo', d) : t('releases.onDate', { date: shortAgo(at, now.value) })
}
const byline = computed(() => {
  const r = release.value
  if (r) {
    const who = r.author?.login.replace(/\[bot\]$/, '') ?? t('releases.someone')
    if (r.publishedAt) return { who, key: 'published', ago: ago(r.publishedAt) }
    // GitLab has no drafts: a release without a date gone by is one set to come out later.
    return { who, key: r.draft || !gitlab.value ? 'drafted' : 'created', ago: ago(r.createdAt) }
  }
  const e = props.entry as Extract<ReleaseEntry, { kind: 'run' }>
  return { who: e.run.workflow, key: e.why, ago: ago(e.run.createdAt) }
})
const downloads = computed(() => (release.value ? totalDownloads(release.value.assets) : 0))

/* ---------- the run ---------- */
/** How long the run has gone on, or took. */
const took = computed(() => {
  const r = run.value
  if (!r) return null
  if (!active.value) {
    const d = runDuration(r)
    return d === null ? null : formatDuration(d)
  }
  const start = Date.parse(r.startedAt ?? r.createdAt)
  return Number.isFinite(start) ? formatDuration(Math.max(0, now.value - start)) : null
})
/** About when a running build ends, from how long the last good ones took. */
const eta = computed(() => {
  const r = run.value
  if (!r || !active.value) return null
  const usual = typicalDuration(props.runs, r.workflowId, r.id)
  if (usual === null) return null
  const start = Date.parse(r.startedAt ?? r.createdAt)
  const minutes = Math.max(1, Math.round(usual / 60_000))
  if (now.value - start > usual) return t('releases.etaLonger', { minutes })
  const at = new Date(start + usual).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })
  return t('releases.eta', { minutes, time: at })
})
const failed = computed(() => (active.value ? null : firstFailure(jobs.value)))

/** The jobs open by themselves while anything is not green; the user's own choice sticks. */
const listChoice = ref<boolean | null>(null)
const listOpen = computed(() => listChoice.value ?? (!!summary.value && summary.value.tone !== 'done'))
watch(() => props.entry.key, () => { listChoice.value = null })

const word = (s: GhRunState) => (s === 'queued' ? t('releases.waiting') : t(`links.run.${s}`))
const TONE = { running: 'is-run', queued: '', done: 'is-done', error: 'is-fail', idle: '' }
const STATE_ICON = { running: CircleDashed, failed: CircleX, cancelled: CircleSlash, passed: CircleCheck, tag: Tag }

function jobTook(j: GhRunJob): string | null {
  if (j.state === 'queued' || j.state === 'skipped') return word(j.state)
  if (!j.startedAt) return null
  const start = Date.parse(j.startedAt)
  const end = j.completedAt ? Date.parse(j.completedAt) : now.value
  return Number.isFinite(start) && Number.isFinite(end) ? formatDuration(Math.max(0, end - start)) : null
}

/* ---------- files and notes ---------- */
/** `groupAssets`' groups: the platforms keep their names. */
const platformLabel = (p: string) => (p === 'Updater' ? t('releases.platform.updater') : p === 'Other' ? t('releases.platform.other') : p)
const assets = computed(() => (release.value ? groupAssets(release.value.assets) : null))
function download(url: string) { openExternal(url).catch(() => {}) }
</script>

<template>
  <article :aria-label="title">
    <header class="m-row m-row--end0 is-two">
      <component :is="STATE_ICON[state.mark]" :class="state.mark === 'tag' ? (latest ? 'is-done' : '') : TONE[state.tone]" aria-hidden="true" />
      <div class="m-row__m">
        <h3 class="ri__title selectable">{{ title }}</h3>
        <p class="ri__by">
          {{ stateWord }}<template v-if="latest"> · {{ t('releases.latest') }}</template><template v-if="release?.prerelease && state.mark !== 'tag'"> · {{ t('releases.prerelease') }}</template><template v-if="release?.draft && state.word !== 'Draft'"> · {{ t('releases.draft') }}</template> · <i18n-t :keypath="`releases.byline.${byline.key}`" tag="span" scope="global"><template #who>{{ byline.who }}</template><template #ago>{{ byline.ago }}</template></i18n-t>
        </p>
      </div>
    </header>

    <div class="ri__facts">
      <div v-if="release" class="m-kv"><span>{{ t('releases.fact.tag') }}</span><span :title="release.tag">{{ release.tag }}<template v-if="release.target">{{ ' ' }}{{ t('releases.from', { target: release.target }) }}</template></span></div>
      <div v-else-if="run?.headBranch" class="m-kv"><span>{{ entry.kind === 'run' && entry.why === 'trial' ? t('releases.fact.branch') : t('releases.fact.tag') }}</span><span :title="run.headBranch">{{ run.headBranch }}</span></div>
      <div v-if="run?.headSha" class="m-kv"><span>{{ t('releases.fact.commit') }}</span><span :title="`${run.headSha}\n${run.title ?? ''}`"><span class="m-mono">{{ run.headSha.slice(0, 7) }}</span><template v-if="run.title">{{ ' ' }}{{ run.title }}</template></span></div>
    </div>
    <p v-if="read?.error" class="m-note is-fail selectable" role="alert">{{ t('releases.runError', { error: read.error }) }}</p>
    <p v-if="eta" class="m-note">{{ eta }}</p>
    <p v-if="failed && state.tone === 'error'" class="m-note selectable">
      <i18n-t keypath="releases.jobFailed" scope="global"><template #job>{{ failed.name }}</template></i18n-t>
      <template v-if="release?.draft">{{ ' ' }}{{ t('releases.stillDraft') }}</template>
      {{ ' ' }}{{ t(`releases.rerunHint.${gitlab ? 'gitlab' : 'github'}`) }}
    </p>

    <!-- The run that builds it, opening to its jobs. -->
    <section v-if="run" class="ri__sec">
      <button v-if="summary" type="button" class="m-head" :aria-expanded="listOpen" aria-controls="ri-jobs" @click="listChoice = !listOpen">
        <b>{{ gitlab ? t('releases.fact.pipeline') : t('releases.fact.workflow') }}</b>
        <span class="m-cut" :class="summary.tone === 'done' ? '' : TONE[summary.tone]">{{ summaryLine }}</span>
        <component :is="listOpen ? ChevronDown : ChevronRight" aria-hidden="true" />
      </button>
      <div v-else class="m-head"><b>{{ gitlab ? t('releases.fact.pipeline') : t('releases.fact.workflow') }}</b><span class="m-cut">{{ read?.loading ? t('releases.reading', { workflow: run.workflow }) : run.workflow }}</span></div>
      <ul v-if="summary && listOpen" id="ri-jobs" class="ri__list" :aria-label="t('releases.jobs')">
        <li v-for="j in jobs" :key="j.id">
          <button type="button" class="m-row" :title="t('releases.showLog')" @click="emit('openJob', j)">
            <component :is="RUN_ICON[j.state]" :class="runTone(j.state)" aria-hidden="true" />
            <span class="m-row__t"><span class="sr-only">{{ word(j.state) }}:</span><span class="m-cut">{{ j.name }}</span></span>
            <span class="m-row__e tabular">{{ jobTook(j) }}</span>
          </button>
        </li>
      </ul>
    </section>

    <template v-if="release">
      <section class="ri__sec">
        <div class="m-head">
          <h4>{{ t('releases.filesTitle') }}</h4>
          <span v-if="assets && assets.files" class="tabular" :title="[assets.signatures ? t('releases.signatures', assets.signatures) : '', downloads ? t('releases.downloads', downloads) : ''].filter(Boolean).join(', ') || undefined">{{ assets.files }}<template v-if="downloads"> · {{ t('releases.downloads', downloads) }}</template></span>
        </div>
        <ul v-if="assets && assets.groups.length" class="ri__list" :aria-label="t('releases.filesTitle')">
          <template v-for="g in assets.groups" :key="g.platform">
            <li v-for="r in g.rows" :key="r.asset.name">
              <button
                type="button"
                class="m-row"
                :title="r.asset.downloads ? t('releases.downloadCounted', { name: r.asset.name }, r.asset.downloads) : t('releases.download', { name: r.asset.name })"
                :disabled="r.asset.state !== 'uploaded' || undefined"
                @click="download(r.asset.url)"
              >
                <Download aria-hidden="true" />
                <span class="m-row__t"><span class="m-cut">{{ r.asset.name }}</span></span>
                <span class="m-row__e tabular" :title="r.signature ? t('releases.signed') : undefined">{{ platformLabel(g.platform) }}<template v-if="r.asset.state !== 'uploaded' || r.asset.size"> · {{ r.asset.state !== 'uploaded' ? t('releases.uploading') : formatSize(r.asset.size) }}</template></span>
              </button>
            </li>
          </template>
        </ul>
        <p v-else class="m-note">{{ active ? t('releases.filesComing') : t('releases.noFiles') }}</p>
      </section>

      <section class="ri__sec">
        <div class="m-head"><h4>{{ t('releases.notes') }}</h4></div>
        <LinksBody :html="release.bodyHtml" :base="release.url" :empty="release.draft ? t('releases.noNotesYet') : t('releases.noNotes')" />
      </section>
    </template>
    <p v-else class="m-note">
      {{ entry.kind === 'run' && entry.why === 'trial'
        ? t('releases.trialNote')
        : t(`releases.soonNote.${gitlab ? 'gitlab' : 'github'}`) }}
    </p>
  </article>
</template>

<style scoped>
.ri__title { margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); color: var(--fg); overflow-wrap: anywhere; }
.ri__by { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
.ri__facts { padding: 4px 0; }
.ri__sec { margin-top: 8px; }
.ri__sec .m-head .is-run { color: var(--ripe-running-fg); }
.ri__sec .m-head .is-fail { color: var(--ripe-error-fg); }
.ri__list { margin: 0; padding: 0; list-style: none; }
.m-row > svg.is-run { color: var(--ripe-running-fg); }
.m-row > svg.is-fail { color: var(--ripe-error-fg); }
.m-row > svg.is-done { color: var(--ripe-done-fg); }
.m-note { margin: 0; }
.m-note.is-fail { color: var(--ripe-error-fg); }
</style>
