import type { RunLookup } from '~/utils/runWords'
import type { Key, Translate } from '@/i18n'

/** The phone's `t` as the desktop's shared run texts look a message up. */
export const lookupOf = (t: Translate): RunLookup => (key, values, count) => t(key as Key, values, count)
