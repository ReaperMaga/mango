import type { GitCommitFile, GitRef } from '~/types/ipc'
import { sortGitRefs } from '~/utils/gitLog'
import { timeTexts } from '~/utils/timeText'
import { formatLocale, lookup, type Translate } from '@/i18n'

/** The desktop's words for a commit, in the phone's language. */
export const { longAgo, fullDateTime } = timeTexts(lookup, formatLocale)

/** What a mark is, read out: "Tag v1.2.0". */
export function refWords(r: GitRef, tr: Translate): string {
  if (r.kind === 'head') return tr('git.refs.head')
  if (r.kind === 'tag') return tr('git.refs.tag', { name: r.name })
  if (r.kind === 'remote') return tr('git.refs.remote', { name: r.name })
  return tr(r.current ? 'git.refs.current' : 'git.refs.branch', { name: r.name })
}

export const refsWords = (refs: readonly GitRef[], tr: Translate): string[] => sortGitRefs(refs).map(r => refWords(r, tr))

const STATES = {
  A: 'git.state.added', M: 'git.state.modified', D: 'git.state.deleted', R: 'git.state.renamed', C: 'git.state.copied', T: 'git.state.typeChanged',
} as const

export const fileState = (f: GitCommitFile, tr: Translate): string => (f.status in STATES ? tr(STATES[f.status as keyof typeof STATES]) : f.status)
