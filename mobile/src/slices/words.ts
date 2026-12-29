import { sliceWords } from '~/slices/words'
import type { Choice } from '~/types/slices'
import { EFFORT_LABELS } from '~/types/chat'
import { modelLabel, useModelsAcross } from '@/agents/models'
import { formatLocale, useT, type Key } from '@/i18n'

/** What a run says in the phone's language: the desktop's own sentences (`~/slices/words`), with the model's name for a choice. */
export function useSliceWords(path: string) {
  const t = useT()
  // Only what is known already: nothing here asks a CLI for its models.
  const models = useModelsAcross('claude', [path], false)
  const called = ({ agent, model: id }: Choice) => models.of(agent).models.find(m => m.id === id)?.label ?? modelLabel(id)
  return {
    t,
    ...sliceWords({ t: (key, values, count) => t(key as Key, values, count), locale: formatLocale, model: called }),
    /** With whose it is and its effort: "Codex · Default · High". */
    full: (c: Choice, agent: string) => [agent, called(c), c.effort && (c.effort in EFFORT_LABELS ? t(`chat.effort.levels.${c.effort}` as Key) : c.effort)].filter(Boolean).join(' · '),
  }
}
export type PhoneSliceWords = ReturnType<typeof useSliceWords>
