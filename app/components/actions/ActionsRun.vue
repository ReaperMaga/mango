<script setup lang="ts">
import { useLinks } from '~/stores/links'
import { importCI } from '~/composables/orchestratorImport'
import type { ForgeProvider, GhRun, GhRunJob, GhRunState } from '~/types/ipc'
import type { RunRead } from '~/stores/releases'
import { formatLocale } from '~/i18n'
import { formatDuration, shortAgo, useNow } from '~/utils/time'
import { firstFailure, isActive, runDuration, sortJobs, typicalDuration } from '~/utils/releaseRuns'
import { knownEvent } from '~/utils/actionRuns'
import { RUN_ICON, runTone } from '~/utils/forgeState'

/**
 * One workflow run (GitLab: pipeline) in the Actions tool window: its state, title, branch and commit,
 * what started it and how long it took, then its jobs (a job opens its log). Actions sit in the
 * window's foot.
 */
const props = defineProps<{
  projectPath: string | null
  run: GhRun
  /** Its jobs, as last read. */
  read: RunRead | undefined
  /** The runs listed, to tell how long a run of this workflow usually takes. */
  runs: GhRun[]
  provider: ForgeProvider
}>()
const emit = defineEmits<{ openJob: [job: GhRunJob] }>()

const { t } = useI18n()
const now = useNow(1000)
const gitlab = computed(() => props.provider === 'gitlab')
const jobs = computed(() => sortJobs(props.read?.detail?.jobs ?? []))
const active = computed(() => isActive(props.run.state))

const title = computed(() => props.run.title || (gitlab.value && props.run.workflow === 'Pipeline' ? t('actions.noTitle', { n: props.run.number }) : props.run.workflow))
const eventWord = computed(() => {
  const e = knownEvent(props.run.event)
  return e ? t(`actions.event.${e}`) : props.run.event
})
const ago = computed(() => {
  const at = Date.parse(props.run.createdAt)
  if (!Number.isFinite(at)) return ''
  const s = Math.max(0, Math.round((now.value - at) / 1000))
  if (s < 45) return t('common.time.justNow')
  const m = Math.round(s / 60)
  if (m < 60) return t('common.time.minAgo', { n: m })
  const h = Math.round(m / 60)
  if (h < 24) return t('releases.hoursAgo', h)
  const d = Math.round(h / 24)
  return d < 7 ? t('common.time.daysAgo', d) : t('releases.onDate', { date: shortAgo(at, now.value) })
})
/** How long it has gone on, or took. */
const took = computed(() => {
  const r = props.run
  if (!active.value) {
    const d = runDuration(r)
    return d === null ? null : formatDuration(d)
  }
  const start = Date.parse(r.startedAt ?? r.createdAt)
  return Number.isFinite(start) ? formatDuration(Math.max(0, now.value - start)) : null
})
/** About when a running run ends, from how long the last good ones of its workflow took. */
const eta = computed(() => {
  const r = props.run
  if (!active.value) return null
  const usual = typicalDuration(props.runs, r.workflowId, r.id)
  if (usual === null) return null
  const start = Date.parse(r.startedAt ?? r.createdAt)
  const minutes = Math.max(1, Math.round(usual / 60_000))
  if (now.value - start > usual) return t('releases.etaLonger', { minutes })
  const at = new Date(start + usual).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })
  return t('releases.eta', { minutes, time: at })
})
const failed = computed(() => (active.value ? null : firstFailure(jobs.value)))

const links = useLinks()
const reading = ref(false)
async function openDraft() {
  const { projectPath, run } = props
  const job = failed.value
  if (!job) return importCI(projectPath, run)
  reading.value = true
  try {
    if (!links.jobs[job.url]?.job?.logReady) await links.loadJob(job.url, projectPath)
    if (props.run.id === run.id && props.projectPath === projectPath) importCI(projectPath, run, links.jobs[job.url]?.job ?? job)
  } finally { reading.value = false }
}

function jobTook(j: GhRunJob): string | null {
  if (j.state === 'queued' || j.state === 'skipped') return t(`actions.state.${j.state}`)
  if (!j.startedAt) return null
  const start = Date.parse(j.startedAt)
  const end = j.completedAt ? Date.parse(j.completedAt) : now.value
  return Number.isFinite(start) && Number.isFinite(end) ? formatDuration(Math.max(0, end - start)) : null
}
</script>

<template>
  <article :aria-label="title">
    <header class="m-row m-row--end0 is-two">
      <component :is="RUN_ICON[run.state]" :class="runTone(run.state)" aria-hidden="true" />
      <div class="m-row__m">
        <h3 class="ar__title selectable">{{ title }}</h3>
        <p class="ar__by tabular">{{ t(`actions.state.${run.state}`) }} · <template v-if="run.workflow !== title">{{ run.workflow }}{{ ' ' }}</template>#{{ run.number }}<template v-if="run.attempt > 1"> · {{ t('actions.attempt', { n: run.attempt }) }}</template></p>
      </div>
    </header>

    <div class="ar__facts">
      <div v-if="run.headBranch" class="m-kv"><span>{{ t('releases.fact.branch') }}</span><span :title="run.headBranch">{{ run.headBranch }}</span></div>
      <div v-if="run.headSha" class="m-kv"><span>{{ t('releases.fact.commit') }}</span><span class="m-mono" :title="run.headSha">{{ run.headSha.slice(0, 7) }}</span></div>
      <div class="m-kv"><span>{{ t('actions.fact.started') }}</span><span>{{ ago }}, {{ eventWord }}</span></div>
      <div v-if="took" class="m-kv"><span>{{ active ? t('actions.fact.running') : t('actions.fact.took') }}</span><span class="tabular">{{ took }}</span></div>
    </div>
    <p v-if="eta" class="m-note">{{ eta }}</p>
    <p v-if="failed && run.state === 'failure'" class="m-note selectable">
      <i18n-t keypath="releases.jobFailed" scope="global"><template #job>{{ failed.name }}</template></i18n-t>
      {{ ' ' }}{{ t(`releases.rerunHint.${gitlab ? 'gitlab' : 'github'}`) }}
    </p>
    <div v-if="run.state === 'failure'" class="ar__act"><UiButton :loading="reading" @click="openDraft">{{ t('setupUI.open') }}</UiButton></div>

    <div class="m-head"><h4>{{ t('actions.jobs') }}</h4><span v-if="jobs.length" class="tabular">{{ jobs.length }}</span></div>
    <p v-if="read?.error" class="m-note is-fail selectable" role="alert">{{ t('releases.runError', { error: read.error }) }}</p>
    <ul v-if="jobs.length" class="ar__jobs" :aria-label="t('actions.jobs')">
      <li v-for="j in jobs" :key="j.id">
        <button type="button" class="m-row" :title="t('releases.showLog')" @click="emit('openJob', j)">
          <component :is="RUN_ICON[j.state]" :class="runTone(j.state)" aria-hidden="true" />
          <span class="m-row__t"><span class="sr-only">{{ t(`actions.state.${j.state}`) }}:</span><span class="m-cut">{{ j.name }}</span></span>
          <span class="m-row__e tabular">{{ jobTook(j) }}</span>
        </button>
      </li>
    </ul>
    <p v-else-if="!read?.detail && !read?.error" class="m-note" role="status">{{ t('actions.reading') }}</p>
    <p v-else-if="!read?.error" class="m-note">{{ t('actions.noJobs') }}</p>
  </article>
</template>

<style scoped>
.ar__title { margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); color: var(--fg); overflow-wrap: anywhere; }
.ar__by { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.ar__facts { padding: 4px 0 8px; }
.ar__act { padding: 4px 8px 12px; }
.ar__jobs { margin: 0; padding: 0; list-style: none; }
.m-row > svg.is-run { color: var(--ripe-running-fg); }
.m-row > svg.is-fail { color: var(--ripe-error-fg); }
.m-row > svg.is-done { color: var(--ripe-done-fg); }
.m-note { margin: 0; }
.m-note.is-fail { color: var(--ripe-error-fg); }
</style>
