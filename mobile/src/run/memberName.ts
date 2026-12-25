import type { Persona } from '~/types/orchestration'
import { runWords, type RunLookup } from '~/utils/runWords'
import type { Key, Translate } from '@/i18n/translate'

/** A worker nobody named, counted from one ("Worker 2"), in the language shown. */
export const workerName = (t: Translate) => (n: number) => t('teamUI.set.worker', { n })

/** What a member of a run is called where nothing else of its run is shown. */
export function memberName(member: Pick<Persona, 'name' | 'template'>, t: Translate): string {
  const lookup: RunLookup = (key, values, count) => t(key as Key, values, count)
  return runWords({ t: lookup, modelLabel: (_, model) => model, workerName: workerName(t) }).personaName(member)
}
