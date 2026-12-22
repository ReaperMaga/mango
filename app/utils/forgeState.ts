import { CircleCheck, CircleDashed, CircleMinus, CircleSlash, CircleX, Clock } from 'lucide-vue-next'
import type { GhRunState } from '~/types/ipc'
import type { LinkTone } from '~/utils/linkState'

/**
 * How the states of the forge window's three tabs look, once for all of them: one icon and one colour
 * class (`parts.css`: is-run, is-wait, is-fail, is-done; none is plain grey) per state.
 */
export const RUN_ICON = {
  failure: CircleX, cancelled: CircleSlash, pending: CircleDashed, queued: Clock, success: CircleCheck, neutral: CircleMinus, skipped: CircleSlash,
}
export const runTone = (s: GhRunState | null | undefined): string => (s === 'pending' ? 'is-run' : s === 'success' ? 'is-done' : s === 'failure' ? 'is-fail' : '')

/** A pull request or issue: open and merged are good news, a draft or one set aside is plain, closed unmerged is not. */
export const linkTone = (tone: LinkTone): string => (tone === 'running' || tone === 'done' ? 'is-done' : tone === 'error' ? 'is-fail' : '')
