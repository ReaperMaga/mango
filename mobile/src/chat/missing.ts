/** What is known of a chat that this phone does not have. */
export interface MissingFacts {
  /** The saved environments and chats were read from this phone, and every environment was asked once since. */
  caughtUp: boolean
  offline: boolean
  /** It was on this phone a moment ago: whatever else is out of reach, it was taken away. */
  had: boolean
  /** The state of each saved environment. */
  envs: ReadonlyArray<string | undefined>
  /** How the first read of the chats went, for each place that runs. */
  reads: ReadonlyArray<'reading' | 'read' | 'failed' | undefined>
}

/**
 * Why a chat is not here: it may still come (`reading`), nobody could say (`unread`), or it is `gone`, which is only
 * said once every environment has answered without it.
 */
export function whyMissing({ caughtUp, offline, had, envs, reads }: MissingFacts): 'reading' | 'unread' | 'gone' {
  if (had || (caughtUp && !envs.length)) return 'gone'
  if (offline) return 'unread'
  if (!caughtUp || envs.includes('checking') || reads.includes('reading')) return 'reading'
  if (!reads.length || envs.some(e => e === 'error' || e === 'reconnecting') || reads.some(r => r !== 'read')) return 'unread'
  return 'gone'
}
