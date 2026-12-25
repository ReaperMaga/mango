import type { GhCheck, GhJob, GhMergeMethod, GhRunState } from '~/types/ipc'
import { GITHUB_HOST, type GhDetail } from '@/remote/github'
import { lookup, t } from '@/i18n'
import { forgeName, itemNumber, providerOf } from '~/utils/forge'
import { checkSummary as summaryOf, type CheckSummary } from '~/utils/linkChecks'
import type { StatusTone, TextTone } from '@/ui'
import { shortAgo } from './time'

/**
 * What the pull request screen works out from a read: the logic of the desktop's `LinksItem.vue`, `LinksVerdict.vue`
 * and `LinksCheckLog.vue`, as plain TypeScript (tested in `pulls.test.ts`). The words are the desktop's, in the language
 * shown when they are asked for, for GitHub's pull requests and GitLab's merge requests alike.
 */

/* ---------- checks ---------- */

export { sortChecks, type CheckSummary } from '~/utils/linkChecks'

/** One line for all the checks: what failed first, then what runs, then what passed. */
export const checkSummary = (item: Pick<GhDetail, 'checkRuns' | 'checks'>): CheckSummary | null => summaryOf(item, lookup)

/**
 * A check's details link that `ghJob` can read: a GitHub Actions job on github.com, or a GitLab CI
 * job (`https://host/group/project/-/jobs/12`; the backend checks the server is a known GitLab one).
 */
export const isJobUrl = (url: string | null | undefined): url is string =>
  !!url && (/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+\/job\/\d+(?:[?#].*)?$/.test(url)
    || /^https?:\/\/[A-Za-z0-9.:-]+\/(?:[\w.-]+\/){2,}-\/jobs\/\d+(?:[/?#].*)?$/.test(url))

/**
 * Where tapping a check that is not an Actions job goes: its details link, only when that is an
 * https address (the check's own site, or github.com). Anything else stays unopened.
 */
export function checkLink(url: string | null | undefined): string | null {
  if (!url) return null
  let parsed: URL
  try { parsed = new URL(url) } catch { return null }
  return parsed.protocol === 'https:' && !!parsed.hostname ? parsed.href : null
}

/* ---------- facts ---------- */

type Decision = NonNullable<GhDetail['reviewDecision']>
const REVIEW_TONE: Record<Decision, TextTone> = { approved: 'done', changes_requested: 'waiting', review_required: 'subtle' }

/** What the reviewers said, in a word or two, and its ink. */
export const reviewWord = (decision: Decision): { word: string; tone: TextTone } =>
  ({ word: t(`links.item.decision.${decision}`), tone: REVIEW_TONE[decision] })

/** `shortAgo` gives a date from seven days on, in whole hours and days rounded as it rounds them. */
const dated = (ms: number): boolean => Math.round(Math.round(ms / 3_600_000) / 24) >= 7

/** "ana opened 3h ago"; the name alone when the time can't be read. */
export function openedText(who: string, createdAt: string, now = Date.now()): string {
  const at = Date.parse(createdAt)
  if (Number.isNaN(at)) return who
  const time = shortAgo(at, now)
  if (now - at < 45_000) return t('links.item.openedNow', { who })
  return dated(now - at) ? t('m.github.openedOn', { who, date: time }) : t('links.item.openedAgo', { who, time })
}

/* ---------- merging ---------- */

const METHODS: readonly GhMergeMethod[] = ['squash', 'merge', 'rebase']

/** The merge methods offered: what the repository allows (GitLab merges or squashes; rebasing is a project setting there). */
export function mergeMethodsOf(item: Pick<GhDetail, 'mergeMethods'> & Partial<Pick<GhDetail, 'provider'>>): GhMergeMethod[] {
  return item.mergeMethods.filter(m => METHODS.includes(m) && (providerOf(item) !== 'gitlab' || m !== 'rebase'))
}

/** The method picked first: the repository's default when it is allowed, else the first allowed. */
export function defaultMethod(item: Pick<GhDetail, 'mergeMethods' | 'defaultMergeMethod'> & Partial<Pick<GhDetail, 'provider'>>): GhMergeMethod {
  const allowed = mergeMethodsOf(item)
  return item.defaultMergeMethod && allowed.includes(item.defaultMergeMethod)
    ? item.defaultMergeMethod
    : allowed[0] ?? 'squash'
}

export interface MergeStatus {
  tone: StatusTone
  title: string
  detail: string
  /** The merge button may be pressed. */
  ready: boolean
}

type OnForge = Partial<Pick<GhDetail, 'provider'>>
type MergeFacts = Pick<GhDetail, 'state' | 'baseRef' | 'checkRuns' | 'checks' | 'mergeable' | 'mergeState'> & OnForge

/** What GitHub or GitLab says about merging it now: a short title, the detail under it, and whether the button may be pressed. */
export function mergeStatus(it: MergeFacts): MergeStatus {
  const base = it.baseRef
  const provider = providerOf(it)
  const forge = forgeName(provider)
  const running = it.checkRuns.some(c => c.state === 'pending') || (!it.checkRuns.length && it.checks === 'pending')
  if (it.state === 'draft') return { tone: 'idle', title: t('links.merge.draft'), detail: t('links.merge.draftDetail', { forge }), ready: false }
  if (it.mergeable === 'conflicting' || it.mergeState === 'dirty') {
    return { tone: 'bad', title: base ? t('links.merge.conflicts', { base }) : t('links.merge.conflictsBase'), detail: t('links.merge.conflictsDetail'), ready: false }
  }
  if (!it.mergeState || it.mergeState === 'unknown' || it.mergeable === 'unknown') {
    return { tone: 'busy', title: t('links.merge.checking'), detail: t('links.merge.checkingDetail', { forge }), ready: false }
  }
  if (it.mergeState === 'blocked') {
    return { tone: 'bad', title: t('links.merge.notReady'), detail: running ? t('links.merge.blockedRunning') : t(`links.merge.blockedDetail.${provider}`), ready: true }
  }
  if (it.mergeState === 'behind') {
    return { tone: 'warn', title: base ? t('links.merge.behind', { base }) : t('links.merge.behindBase'), detail: t(`links.merge.behindDetail.${provider}`), ready: true }
  }
  if (it.mergeState === 'unstable') {
    return running
      ? { tone: 'busy', title: t('links.merge.running'), detail: t('links.merge.runningDetail'), ready: true }
      : { tone: 'bad', title: t('links.merge.failed'), detail: t('links.merge.failedDetail'), ready: true }
  }
  return { tone: 'good', title: t('links.merge.ready'), detail: base ? t('links.merge.readyDetail', { base }) : t('links.merge.readyDetailBase'), ready: true }
}

/** Checks that did not pass (failed or cancelled), for the merge question. */
export const failingChecks = (runs: readonly GhCheck[]): number =>
  runs.filter(c => c.state === 'failure' || c.state === 'cancelled').length

/** The merge question: "Squash and merge #42 into main on GitHub?" (GitLab: `!42`, "on GitLab"). */
export const mergeQuestion = (item: Pick<GhDetail, 'number' | 'baseRef'> & OnForge, method: GhMergeMethod): string =>
  t(`links.merge.ask.${method}`, {
    number: itemNumber({ kind: 'pr', number: item.number, provider: providerOf(item) }),
    base: item.baseRef ?? t('links.merge.baseBranch'),
    forge: forgeName(providerOf(item)),
  })

/** What to know before answering it: whom it reaches, and how many checks have not passed. */
export function mergeWarning(item: Pick<GhDetail, 'baseRef' | 'checkRuns'>): string {
  const failing = failingChecks(item.checkRuns)
  return [
    t('m.github.mergeReach', { base: item.baseRef ?? t('links.merge.baseBranch') }),
    failing ? t('links.merge.notPassed', undefined, failing) : '',
  ].filter(Boolean).join(' ')
}

/** Why the merge button is missing, when the account or the repository rules merging out. */
export function mergeUnavailable(item: Pick<GhDetail, 'canMerge' | 'mergeMethods' | 'owner' | 'repo'> & OnForge): string | null {
  const provider = providerOf(item)
  if (!item.canMerge) return t(`links.merge.cannot.${provider}`, { repo: `${item.owner}/${item.repo}` })
  if (!mergeMethodsOf(item).length) return t('links.merge.noMethods', { forge: forgeName(provider) })
  return null
}

/* ---------- keeping it current ---------- */

/** While checks run or GitHub works out mergeability, look often; otherwise now and then. */
export const POLL_BUSY_MS = 10_000
export const POLL_IDLE_MS = 60_000

/** How often an open item is read again; null: never (an issue, or a merged or closed pull request). */
export function pollDelay(it: Pick<GhDetail, 'kind' | 'state' | 'checkRuns' | 'checks' | 'mergeable' | 'mergeState'> | null | undefined): number | null {
  if (!it || it.kind !== 'pr' || it.state === 'merged' || it.state === 'closed') return null
  const busy = it.checkRuns.some(c => c.state === 'pending') || it.checks === 'pending'
    || it.mergeable === 'unknown' || it.mergeState === 'unknown'
  return busy ? POLL_BUSY_MS : POLL_IDLE_MS
}

/**
 * How long until the next read: counted from the last good one, so an item opened again catches up
 * at once; after a failed read, the whole interval rather than straight away.
 */
export function pollWait(delay: number, fetchedAt: number, failed: boolean, now = Date.now()): number {
  return failed ? delay : Math.max(0, delay - (now - fetchedAt))
}

/** A running job's steps are read again this often. */
export const JOB_POLL_MS = 5_000
/** Just after a job ends GitHub may not have its log yet: ask again for this long. */
export const LOG_GRACE_MS = 120_000

export const jobRunning = (s: GhRunState): boolean => s === 'pending' || s === 'queued'

/** The job is worth reading again: it runs, or it just ended and its log is not there yet. */
export function jobWantsMore(job: Pick<GhJob, 'state' | 'logReady' | 'completedAt'> | null | undefined, now = Date.now()): boolean {
  if (!job) return false
  if (jobRunning(job.state)) return true
  if (job.logReady) return false
  const ended = job.completedAt ? Date.parse(job.completedAt) : 0
  return now - ended < LOG_GRACE_MS
}

/* ---------- linking by hand ---------- */

/**
 * What the person typed, tidied for `ghResolve`: a github.com link, a GitLab merge request or issue
 * link (any server: the environment's glab must know it), `owner/repo#12`, `group/sub/project!12`,
 * `#12`, `!12` or `12`. Null when it is none of these (the field then says so rather than asking).
 */
export function tidyReference(input: string): string | null {
  const s = input.trim()
  if (!s || s.length > 300 || /\s/.test(s)) return null
  if (/^[#!]?\d{1,9}$/.test(s)) return s
  if (/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}#\d{1,9}$/.test(s)) return s
  if (/^[A-Za-z0-9_][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*)+[#!]\d{1,9}$/.test(s)) return s
  let url: URL
  try { url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`) } catch { return null }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.host.toLowerCase().replace(/^www\./, '')
  if (/^(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*){2,}\/-\/(?:merge_requests|issues|work_items)\/\d+(?:\/.*)?$/.test(url.pathname)) {
    return `https://${host}${url.pathname}`
  }
  if (host !== GITHUB_HOST) return null
  return /^\/[^/]+\/[^/]+\/(?:pull|issues)\/\d+(?:\/.*)?$/.test(url.pathname) ? `https://${GITHUB_HOST}${url.pathname}` : null
}

/* ---------- times ---------- */

/** How long from `from` to `to` (or now): null when either is not a time. */
export function tookMs(from: string | null, to: string | null, now = Date.now()): number | null {
  if (!from) return null
  const start = Date.parse(from)
  const end = to ? Date.parse(to) : now
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : null
}
