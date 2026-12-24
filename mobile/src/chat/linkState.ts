import type { LinkedItem } from '~/types/chat'
import type { ForgeProvider } from '~/types/ipc'
import { t } from '@/i18n'

/**
 * How a pull request's (a GitLab merge request's) or issue's state reads, in the ripening scale: the desktop's
 * `app/utils/linkState.ts` without its icons (those are Vue components; `ChatLinks` picks the
 * React ones by `icon`). Open is ripening, a draft not ripe yet, merged or completed is ripe,
 * closed without merging is bruised, an issue closed as not planned (or a duplicate) stops in grey.
 * The words are in the language shown when this is called.
 */
export type LinkTone = 'running' | 'queued' | 'done' | 'error' | 'idle'
export type LinkIcon = 'pr' | 'pr-draft' | 'pr-merged' | 'pr-closed' | 'issue' | 'issue-done' | 'issue-skipped'

export interface LinkLook { noun: string; word: string; tone: LinkTone; icon: LinkIcon }

export function linkState(kind: LinkedItem['kind'], state: LinkedItem['state'] | undefined, reason?: string | null, provider?: ForgeProvider | null): LinkLook {
  const noun = kind === 'pr' ? t(provider === 'gitlab' ? 'links.noun.mergeRequest' : 'links.noun.pullRequest') : t('links.noun.issue')
  if (kind === 'pr') {
    switch (state) {
      case 'draft': return { noun, word: t('links.state.draft'), tone: 'queued', icon: 'pr-draft' }
      case 'merged': return { noun, word: t('links.state.merged'), tone: 'done', icon: 'pr-merged' }
      case 'closed': return { noun, word: t('links.state.closed'), tone: 'error', icon: 'pr-closed' }
      case 'open': return { noun, word: t('links.state.open'), tone: 'running', icon: 'pr' }
      default: return { noun, word: noun, tone: 'idle', icon: 'pr' }
    }
  }
  switch (state) {
    case 'closed':
      return reason === 'not_planned' || reason === 'duplicate'
        ? { noun, word: t(reason === 'duplicate' ? 'links.state.duplicate' : 'links.state.notPlanned'), tone: 'idle', icon: 'issue-skipped' }
        : { noun, word: t('links.state.closed'), tone: 'done', icon: 'issue-done' }
    case 'open': return { noun, word: t('links.state.open'), tone: 'running', icon: 'issue' }
    default: return { noun, word: noun, tone: 'idle', icon: 'issue' }
  }
}
