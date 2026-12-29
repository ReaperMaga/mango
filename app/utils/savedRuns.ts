import { call } from '~/composables/useBackend'

/** The runs of both Orchestrator stores are rows of one table. At the start each of them reads it, and it is read once. */
type Reader = 'runs' | 'slices'
const had = new Set<Reader>()
let first: Promise<string[]> | null = null

/** Every saved row. Whoever asks again gets them as they are now. */
export async function readSavedRuns(who: Reader): Promise<string[]> {
  if (had.has(who)) return call('orchestrations_load', {})
  had.add(who)
  first ??= call('orchestrations_load', {})
  const rows = first
  try { return await rows } finally { if (had.size > 1) first = null }
}
