<script setup lang="ts">
import { importCI } from '~/composables/orchestratorImport'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import type { GhRun, GhItem, GhJobStep, GhRunState } from '~/types/ipc'
import { jobProvider, useLinks, type OpenCheck } from '~/stores/links'
import { formatLocale } from '~/i18n'
import { forgeName } from '~/utils/forge'
import { RUN_ICON, runTone } from '~/utils/forgeState'
import { parseStepLog, type LogEntry, type LogLine, type LogSpan } from '~/utils/actionsLog'
import { formatDuration, useNow } from '~/utils/time'

/**
 * A GitHub Actions job's (or GitLab pipeline job's) log in the Pull requests tool window, laid out
 * like GitHub's own job page: the job's steps in order (GitLab: its sections), each opening to its
 * log, where `##[group]` sections fold and errors stand out. A failed step opens by itself and the
 * first error scrolls into view. While the job runs, its steps update every few seconds; the forge
 * hands out the log once the job has finished.
 */
const props = defineProps<{ check: OpenCheck; run?: GhRun | null; head?: GhItem | null; projectPath?: string | null }>()

const { t } = useI18n()
const links = useLinks()
const now = useNow(1000)
const detail = computed(() => links.jobs[props.check.url])
const job = computed(() => detail.value?.job ?? null)
const running = (s: GhRunState) => s === 'pending' || s === 'queued'
const finished = computed(() => !!job.value && !running(job.value.state))
/** Where the job runs, known from its link before it is read. */
const forge = computed(() => forgeName(job.value?.provider ?? jobProvider(props.check.url)))

/* ---------- reading, and keeping a running job current ---------- */
const POLL_MS = 5_000
/** Just after a job ends GitHub may not have its log yet: ask again for this long. */
const LOG_GRACE_MS = 120_000
let poller: ReturnType<typeof setTimeout> | undefined

function wantsMore(): boolean {
  const j = job.value
  if (!j) return false
  if (running(j.state)) return true
  if (j.logReady) return false
  const ended = j.completedAt ? Date.parse(j.completedAt) : 0
  return Date.now() - ended < LOG_GRACE_MS
}
function schedule() {
  clearTimeout(poller)
  const d = detail.value
  if (!d || d.loading || !wantsMore()) return
  poller = setTimeout(() => {
    if (document.hidden) { schedule(); return }
    void links.loadJob(props.check.url, props.projectPath)
  }, d.error ? POLL_MS * 3 : POLL_MS)
}
onMounted(() => {
  // A finished job's log never changes (a re-run is another job), so what was read stays good.
  if (!(job.value?.logReady && finished.value)) void links.loadJob(props.check.url, props.projectPath)
})
watch(() => [detail.value?.loading, detail.value?.fetchedAt], schedule, { immediate: true })
onBeforeUnmount(() => clearTimeout(poller))

/* ---------- states and times ---------- */
const word = (s: GhRunState) => t(`links.run.${s}`)

function took(from: string | null, to: string | null): string | null {
  if (!from) return null
  const start = Date.parse(from)
  const end = to ? Date.parse(to) : now.value
  return Number.isFinite(start) && Number.isFinite(end) ? formatDuration(Math.max(0, end - start)) : null
}
const jobTook = computed(() => (job.value ? took(job.value.startedAt, job.value.completedAt) : null))
const state = computed<GhRunState | null>(() => job.value?.state ?? null)

/* ---------- steps and their logs ---------- */
/** Parsed once per read: the arrays only change when the job is read again. */
const parsed = computed(() => {
  const out = new Map<number, LogEntry[]>()
  for (const s of job.value?.steps ?? []) if (s.lines.length) out.set(s.number, parseStepLog(s.lines, s.omitted + 1))
  return out
})

/** The user's own open/closed choice per step and per group; otherwise failures open by themselves. */
const stepChoice = ref(new Map<number, boolean>())
const groupChoice = ref(new Map<string, boolean>())
const hasLog = (s: GhJobStep) => s.lines.length > 0 || s.omitted > 0
const stepOpen = (s: GhJobStep) => hasLog(s) && (stepChoice.value.get(s.number) ?? s.state === 'failure')
function toggleStep(s: GhJobStep) {
  if (hasLog(s)) stepChoice.value.set(s.number, !stepOpen(s))
}
const groupKey = (s: GhJobStep, head: LogLine) => `${s.number}:${head.n}`
const groupHasError = (lines: LogLine[]) => lines.some(l => l.level === 'error')
function groupOpen(s: GhJobStep, e: Extract<LogEntry, { kind: 'group' }>) {
  return groupChoice.value.get(groupKey(s, e.head)) ?? groupHasError(e.lines)
}
function toggleGroup(s: GhJobStep, e: Extract<LogEntry, { kind: 'group' }>) {
  groupChoice.value.set(groupKey(s, e.head), !groupOpen(s, e))
}
/** The gutter fits the step's largest line number. */
const gutter = (s: GhJobStep) => `${String(s.omitted + s.lines.length).length + 1}ch`

const spanClass = (s: LogSpan) => [
  s.fg && `fg-${s.fg}`,
  { 'is-bold': s.bold, 'is-dim': s.dim, 'is-italic': s.italic, 'is-underline': s.underline },
]

/* ---------- the first error, in view once the log arrives ---------- */
const root = ref<HTMLElement | null>(null)
let scrolled = false
watch(() => job.value?.logReady, async (ready) => {
  if (!ready || scrolled) return
  scrolled = true
  await nextTick()
  const line = root.value?.querySelector<HTMLElement>('.cl__line.is-error')
  // Only the tool window's own scroll area moves: scrollIntoView would also scroll the window's frame.
  let box = line?.parentElement ?? null
  while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
  if (line && box) box.scrollTop += line.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2
}, { immediate: true })
</script>

<template>
  <article ref="root" :aria-label="t('links.log.label', { name: check.name })" :aria-busy="detail?.loading || undefined">
    <header class="m-row m-row--end0 is-two">
      <component :is="RUN_ICON[state ?? 'pending']" :class="runTone(state)" aria-hidden="true" />
      <div class="m-row__m">
        <h3 class="cl__title selectable">{{ job?.name || check.name }}</h3>
        <p class="m-row__s">{{ [state ? word(state) : '', job?.workflow ?? check.workflow, jobTook].filter(Boolean).join(' · ') }}</p>
      </div>
    </header>

    <p v-if="detail?.error" class="m-note is-fail selectable" role="alert">
      {{ job ? t('links.couldNotRefresh', { error: detail.error }) : detail.error }}
    </p>
    <LinksHostingButton :error="detail?.error" />
    <p v-if="!job && detail?.loading !== false && !detail?.error" class="m-note" role="status">{{ t('links.reading', { forge }) }}</p>

    <template v-if="job">
      <p v-if="!finished" class="m-note">{{ t('links.log.running') }}</p>
      <p v-else-if="job.logError" class="m-note">{{ job.logError }}</p>
      <div v-if="job.state === 'failure'" class="cl__act"><UiButton @click="importCI(projectPath, run, job, head)">{{ t('setupUI.open') }}</UiButton></div>

      <ol class="cl__steps" :aria-label="t('links.log.steps')">
        <li v-for="s in job.steps" :key="s.number">
          <button
            type="button"
            class="m-row"
            :class="{ 'is-new': stepOpen(s) }"
            :disabled="!hasLog(s) || undefined"
            :aria-expanded="hasLog(s) ? stepOpen(s) : undefined"
            @click="toggleStep(s)"
          >
            <component :is="RUN_ICON[s.state]" :class="runTone(s.state)" aria-hidden="true" />
            <span class="m-row__t">
              <span class="sr-only">{{ word(s.state) }}:</span>
              <span class="m-cut">{{ s.name }}</span>
            </span>
            <span class="m-row__e">
              <span v-if="s.state !== 'skipped' && took(s.startedAt, s.completedAt)" class="tabular">{{ took(s.startedAt, s.completedAt) }}</span>
              <component :is="stepOpen(s) ? ChevronDown : ChevronRight" v-if="hasLog(s)" aria-hidden="true" />
            </span>
          </button>

          <div v-if="stepOpen(s)" class="cl__log selectable" :style="{ '--gutter': gutter(s) }">
            <p v-if="s.omitted" class="cl__omitted">
              {{ t('links.log.omitted', { lines: s.omitted.toLocaleString(formatLocale()), forge }, s.omitted) }}
            </p>
            <template v-for="e in parsed.get(s.number) ?? []" :key="e.kind === 'line' ? e.line.n : e.head.n">
              <div v-if="e.kind === 'line'" class="cl__line" :class="e.line.level && `is-${e.line.level}`">
                <span class="cl__n" aria-hidden="true">{{ e.line.n }}</span>
                <span class="cl__t"><span v-for="(sp, i) in e.line.spans" :key="i" :class="spanClass(sp)">{{ sp.text }}</span></span>
              </div>
              <template v-else>
                <div class="cl__line">
                  <span class="cl__n" aria-hidden="true">{{ e.head.n }}</span>
                  <button type="button" class="cl__t cl__fold" :aria-expanded="groupOpen(s, e)" @click="toggleGroup(s, e)">
                    <component :is="groupOpen(s, e) ? ChevronDown : ChevronRight" aria-hidden="true" />
                    <span><span v-for="(sp, i) in e.head.spans" :key="i" :class="spanClass(sp)">{{ sp.text }}</span></span>
                  </button>
                </div>
                <template v-if="groupOpen(s, e)">
                  <div v-for="l in e.lines" :key="l.n" class="cl__line is-inner" :class="l.level && `is-${l.level}`">
                    <span class="cl__n" aria-hidden="true">{{ l.n }}</span>
                    <span class="cl__t"><span v-for="(sp, i) in l.spans" :key="i" :class="spanClass(sp)">{{ sp.text }}</span></span>
                  </div>
                </template>
              </template>
            </template>
          </div>
        </li>
      </ol>

      <p v-if="job.logTruncated" class="m-note">{{ t('links.log.truncated', { forge }) }}</p>
    </template>
  </article>
</template>

<style scoped>
.cl__title { margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); color: var(--fg); overflow-wrap: anywhere; }
.m-row > svg.is-run { color: var(--ripe-running-fg); }
.m-row > svg.is-fail { color: var(--ripe-error-fg); }
.m-row > svg.is-done { color: var(--ripe-done-fg); }
.m-note { margin: 0; }
.m-note.is-fail { color: var(--ripe-error-fg); }
.m-row__s { margin: 0; }
/* A step with no log yet is not off: its state is what matters. */
.m-row:disabled { opacity: 1; }
.cl__act { padding: 4px 8px 8px; }
.cl__steps { margin: 4px 0 0; padding: 0; list-style: none; }
.cl__log { margin: 4px 0 8px; padding: 7px 0; border: 1px solid var(--line-soft); border-radius: var(--radius-sm); background: var(--bg-inset); font: 400 var(--text-code)/18px var(--font-mono); font-variant-ligatures: none; color: var(--fg-muted); }
.cl__omitted { margin: 0; padding: 0 8px 4px; font: 400 var(--text-xs)/var(--lh-xs) var(--font-ui); color: var(--fg-subtle); }
.cl__line { display: grid; grid-template-columns: var(--gutter) minmax(0, 1fr); gap: 8px; padding: 0 8px; }
.cl__n { color: var(--fg-subtle); text-align: right; user-select: none; -webkit-user-select: none; }
.cl__t { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.cl__line.is-inner .cl__t { padding-left: 16px; }
.cl__line.is-error { background: var(--diff-del-bg); color: var(--fg); }
.cl__line.is-warning .cl__t { color: var(--ripe-waiting-fg); }
.cl__line:is(.is-notice, .is-command) .cl__t { color: var(--fg); }
.cl__line.is-debug .cl__t { color: var(--fg-subtle); }
.cl__fold { display: flex; gap: 4px; font: inherit; color: var(--fg); text-align: left; }
.cl__fold svg { flex: none; width: 14px; height: 14px; margin-top: 2px; stroke-width: 1.75; color: var(--fg-subtle); }
.fg-black, .fg-gray { color: var(--term-bright-black); }
.fg-red { color: var(--term-red); }
.fg-green { color: var(--term-green); }
.fg-yellow { color: var(--term-yellow); }
.fg-blue { color: var(--term-blue); }
.fg-magenta { color: var(--term-magenta); }
.fg-cyan { color: var(--term-cyan); }
.fg-white { color: var(--fg); }
.is-bold { font-weight: var(--strong); }
.is-dim { color: var(--fg-subtle); }
.is-italic { font-style: italic; }
.is-underline { text-decoration: underline; text-underline-offset: 2px; }
</style>
