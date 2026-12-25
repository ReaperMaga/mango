import type { ForgeProvider, GhRelease, GhRun, GhRunAction, GhRunJob, GhRunState } from '~/types/ipc'
import { knownEvent, rerunOf } from '~/utils/actionRuns'
import { entryState, formatSize, groupAssets, isActive, runDuration, typicalDuration, type ReleaseEntry } from '~/utils/releaseRuns'
import { timeTexts } from '~/utils/timeText'
import { formatLocale, lookup, t } from '@/i18n'
import { GITHUB_HOST } from '@/remote/github'
import { formatDuration, shortAgo } from './time'

/**
 * What the Actions and Releases screens say, as plain functions in the phone's language (tested in releases.test.ts).
 * Which run belongs to which release, how runs are grouped and what files are for is the desktop's own
 * (`~/utils/releaseRuns.ts`, `~/utils/actionRuns.ts`); the words follow `ReleasesPanel.vue`, `ReleasesItem.vue`,
 * `ActionsPanel.vue` and `ActionsRun.vue`.
 */

/** How often the list is read while a build runs, and an open build while it runs (the desktop's 15s and 10s). */
export const LIST_BUSY_MS = 15_000
export const RUN_BUSY_MS = 10_000
/** The list while nothing builds, as long as it is on screen. */
export const LIST_IDLE_MS = 120_000

const { longAgo } = timeTexts(lookup, formatLocale)
const joined = (parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(' · ')
const number = (n: number) => n.toLocaleString(formatLocale())

/**
 * Opened in the browser only when on the project's own server: github.com, or its GitLab server
 * (`host`, which may carry a port; a self-managed one may serve plain http). A link from the forge's
 * answer, never trusted further.
 */
export function githubLink(url: string | null | undefined, host: string = GITHUB_HOST): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    const on = host.toLowerCase()
    const ok = u.protocol === 'https:' || (u.protocol === 'http:' && on !== GITHUB_HOST)
    return ok && u.host.toLowerCase() === on ? u.toString() : null
  } catch { return null }
}

/** Every word of a search is somewhere in the text. */
export function matches(query: string, ...text: Array<string | null | undefined>): boolean {
  const hay = text.filter(Boolean).join(' ').toLowerCase()
  return query.trim().toLowerCase().split(/\s+/).every(word => hay.includes(word))
}

/** "just now", "6 min ago", "3 hours ago", "2 days ago", "on 12 Mar". */
export function agoWords(iso: string | null | undefined, now = Date.now()): string | null {
  const at = iso ? Date.parse(iso) : Number.NaN
  if (!Number.isFinite(at)) return null
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 45) return t('common.time.justNow')
  const m = Math.round(s / 60)
  if (m < 60) return t('common.time.minAgo', { n: m })
  const h = Math.round(m / 60)
  if (h < 24) return t('releases.hoursAgo', undefined, h)
  const d = Math.round(h / 24)
  return d < 7 ? t('common.time.daysAgo', undefined, d) : t('releases.onDate', { date: shortAgo(at, now) })
}

/** A row's age. */
function age(iso: string | null | undefined, now: number): string | null {
  const at = iso ? Date.parse(iso) : Number.NaN
  return Number.isFinite(at) ? longAgo(at, now) : null
}

/* ---------- runs ---------- */

/** "CI #141"; a GitLab pipeline has no name of its own. */
export const runName = (run: GhRun): string => `${run.workflow || t('releases.workflow')} #${run.number}`

/** What a run is about: its commit or pull request, else its workflow. */
export const runTitle = (run: GhRun, provider: ForgeProvider): string =>
  run.title || (provider === 'gitlab' && run.workflow === 'Pipeline' ? t('actions.noTitle', { n: run.number }) : run.workflow)

/** Under a run's row: its branch, when it started or ended, and what it is about, last, so that a long title cuts off neither. */
export function runLine(run: GhRun, now = Date.now()): string {
  return joined([run.headBranch, age(isActive(run.state) ? run.createdAt : run.updatedAt, now), run.title === run.workflow ? null : run.title])
}

/** What started a run: "push", "by hand". */
export function eventWord(event: string): string {
  const known = knownEvent(event)
  return known ? t(`actions.event.${known}`) : event
}

/** How long the run has gone on, or took. */
export function runTook(run: GhRun, now = Date.now()): string | null {
  if (!isActive(run.state)) {
    const took = runDuration(run)
    return took === null ? null : formatDuration(took)
  }
  const start = Date.parse(run.startedAt ?? run.createdAt)
  return Number.isFinite(start) ? formatDuration(Math.max(0, now - start)) : null
}

const clock = (at: number) => new Date(at).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })

/** About when a running build ends, from how long the last good ones took. */
export function runEta(run: GhRun, runs: GhRun[], now = Date.now(), time = clock): string | null {
  if (!isActive(run.state)) return null
  const usual = typicalDuration(runs, run.workflowId, run.id)
  if (usual === null) return null
  const start = Date.parse(run.startedAt ?? run.createdAt)
  if (!Number.isFinite(start)) return null
  const minutes = Math.max(1, Math.round(usual / 60_000))
  return now - start > usual ? t('releases.etaLonger', { minutes }) : t('releases.eta', { minutes, time: time(start + usual) })
}

/** A job's time; null for one that waits or was skipped, whose state says it all. */
export function jobTook(j: GhRunJob, now = Date.now()): string | null {
  if (j.state === 'queued' || j.state === 'skipped' || !j.startedAt) return null
  const start = Date.parse(j.startedAt)
  const end = j.completedAt ? Date.parse(j.completedAt) : now
  return Number.isFinite(start) && Number.isFinite(end) ? formatDuration(Math.max(0, end - start)) : null
}

/** What a run's jobs add up to (`jobSummary`'s line, in the phone's language). */
export function jobsLine(jobs: GhRunJob[]): string {
  const n = (...states: GhRunState[]) => jobs.filter(j => states.includes(j.state)).length
  const failed = n('failure')
  const active = n('pending', 'queued')
  const passed = n('success')
  const skipped = n('skipped', 'neutral')
  if (active) {
    return failed
      ? t('releases.summary.failedRunning', { failed, active })
      : t('releases.summary.done', { finished: jobs.length - active, total: jobs.length })
  }
  if (failed) return passed ? t('releases.summary.failedPassed', { failed, passed }) : t('releases.summary.failed', { failed })
  if (n('cancelled')) return t('releases.summary.cancelled')
  return skipped ? t('releases.summary.passedSkipped', { skipped }) : t('releases.summary.passed')
}

/**
 * What a run offers: cancel while it goes; its failed jobs again, or all of it. A run that ended well is only run again
 * where runs are the subject (`any`, the Actions list): for a release it would build what is out already.
 */
export function runActions(run: GhRun | null, any = false): GhRunAction[] {
  if (!run) return []
  if (isActive(run.state)) return ['cancel']
  const again = rerunOf(run)
  if (again === 'rerun-failed') return ['rerun-failed', 'rerun']
  return again || any ? ['rerun'] : []
}

export interface RunQuestion {
  /** The button that asks. */
  label: string
  title: string
  message: string
  /** The button that does it, and the one that does not. */
  action: string
  keep: string
}

/** The words of an action and of the question before it: each changes something on GitHub or GitLab. */
export function runQuestion(action: GhRunAction, run: GhRun, provider: ForgeProvider, site: string): RunQuestion {
  const gitlab = provider === 'gitlab'
  if (action === 'cancel') {
    const label = t(`releases.cancel.${provider}`)
    return { label, title: t(`releases.cancelAsk.${provider}`), message: t('m.builds.cancelBody', { site }), action: label, keep: t('m.builds.keepRunning') }
  }
  const keep = t('common.actions.cancel')
  if (action === 'rerun-failed') {
    const label = t(`releases.rerunFailed.${provider}`)
    return { label, title: t('m.builds.rerunFailedAsk'), message: t(`releases.rerunHint.${provider}`), action: label, keep }
  }
  // Beside "Re-run failed jobs" a bare "Re-run" would not say what it does.
  const label = !gitlab && run.state === 'failure' ? t('m.builds.rerunAll') : t(`releases.rerun.${provider}`)
  return {
    label, keep, action: label,
    title: gitlab ? t('m.builds.rerunAskGitlab') : t('m.builds.rerunAskGithub'),
    message: gitlab ? t('m.builds.rerunBodyGitlab', { ref: run.headBranch ?? '', site }) : t('m.builds.rerunBodyGithub', { site }),
  }
}

/* ---------- releases ---------- */

/** An entry's title: the release's, or what its run is. */
export function entryTitle(e: ReleaseEntry): string {
  if (e.kind === 'release') return e.release.name
  return e.why === 'trial' ? t('releases.trialBuild') : (e.run.headBranch ?? t('releases.releaseBuild'))
}

/** What a release is besides out: the latest, a pre-release, a draft, one to come. */
export function releaseMarks(r: GhRelease, latest: boolean): string[] {
  return [
    ...(latest ? [t('releases.latest')] : []),
    ...(r.prerelease ? [t('releases.prerelease')] : []),
    ...(r.draft ? [t('releases.draft')] : r.publishedAt ? [] : [t('releases.upcoming')]),
  ]
}

/** A running time that wraps as one piece, never between a number and its unit. */
const unbroken = (took: string | null) => took?.replace(/ /g, '\u00a0') ?? null

/** Under an entry's row: its tag when that is not its name, then how far its build is, or its files and age. */
export function entryLine(e: ReleaseEntry, jobs: GhRunJob[] | null, now = Date.now()): string {
  const done = jobs?.length ? t('releases.jobsDone', { done: jobs.filter(j => !isActive(j.state)).length, total: jobs.length }) : null
  const since = e.run ? (isActive(e.run.state) ? unbroken(runTook(e.run, now)) : age(e.run.updatedAt, now)) : null
  if (e.kind === 'run') return e.why === 'trial' ? joined([e.run.headBranch, done ?? t('releases.byHand'), since]) : joined([done, since])
  const r = e.release
  const tag = r.tag === r.name ? null : r.tag
  if (entryState(e).mark !== 'tag') return joined([tag, done, since])
  const files = groupAssets(r.assets).files
  return joined([tag, files > 0 && t('releases.files', undefined, files), age(r.publishedAt ?? r.createdAt, now)])
}

/** Who did what, and when ("github-actions published 6 min ago"). */
export function byline(e: ReleaseEntry, now = Date.now()): string {
  if (e.kind === 'run') return t(`releases.byline.${e.why}`, { who: e.run.workflow || t('releases.workflow'), ago: agoWords(e.run.createdAt, now) ?? '' })
  const r = e.release
  const who = r.author?.login.replace(/\[bot\]$/, '') ?? t('releases.someone')
  if (r.publishedAt) return t('releases.byline.published', { who, ago: agoWords(r.publishedAt, now) ?? '' })
  // GitLab has no drafts: a release without a publishing date is one set to come out later.
  return t(r.draft ? 'releases.byline.drafted' : 'releases.byline.created', { who, ago: agoWords(r.createdAt, now) ?? '' })
}

/** "10.5 MB", with the decimal sign of the phone's language. */
export function sizeText(bytes: number): string {
  const [value = '', unit = ''] = formatSize(bytes).split(' ')
  const digits = value.split('.')[1]?.length ?? 0
  return `${Number(value).toLocaleString(formatLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${unit}`
}

/** "1,204 downloads". */
export const downloadsText = (n: number): string => t('releases.downloads', { n: number(n) }, n)

/** A platform of `groupAssets`: only its two groups that are none have words. */
export const platformText = (platform: string): string =>
  platform === 'Updater' ? t('releases.platform.updater') : platform === 'Other' ? t('releases.platform.other') : platform
