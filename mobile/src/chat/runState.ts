import type { GhRunState } from '~/types/ipc'
import { entryState, type EntryMark, type ReleaseEntry } from '~/utils/releaseRuns'
import { t } from '@/i18n'
import type { StatusTone } from '@/ui'

/** A workflow run's, job's or release's state as a dot and a word (`Status`), in the language shown when it is asked for. */

const RUN_TONE: Record<GhRunState, StatusTone> = {
  pending: 'busy', queued: 'idle', success: 'good', failure: 'bad', cancelled: 'idle', skipped: 'idle', neutral: 'idle',
}

/** The desktop's words for a run, a job or a step (`ActionsRun.vue`). */
export const runState = (state: GhRunState): { word: string; tone: StatusTone } => ({ word: t(`actions.state.${state}`), tone: RUN_TONE[state] })

const MARK_TONE: Record<Exclude<EntryMark, 'tag'>, StatusTone> = { running: 'busy', failed: 'bad', cancelled: 'idle', passed: 'good' }

/** The desktop's words for a release or its build (`ReleasesItem.vue`). The mark `tag` alone is a published release; `release` tells more. */
export function markState(mark: EntryMark, release?: { draft: boolean; prerelease: boolean; publishedAt: string | null }): { word: string; tone: StatusTone } {
  if (mark !== 'tag') return { word: t(`releases.state.${mark}`), tone: MARK_TONE[mark] }
  if (release?.draft) return { word: t('releases.draft'), tone: 'idle' }
  if (release && !release.publishedAt) return { word: t('releases.upcoming'), tone: 'idle' }
  if (release?.prerelease) return { word: t('releases.prerelease'), tone: 'idle' }
  return { word: t('releases.state.published'), tone: 'good' }
}

/** The same for an entry of the Releases list. */
export const releaseState = (entry: ReleaseEntry): { word: string; tone: StatusTone } =>
  markState(entryState(entry).mark, entry.kind === 'release' ? entry.release : undefined)
