import type { VoiceModel, VoiceModelId } from '~/types/ipc'

/** Which speech model dictation uses, and what each can hear. Plain-Node testable. */

/** Best first: what a computer without a choice gets, and what it falls back to. */
export const MODEL_IDS: VoiceModelId[] = ['parakeet', 'small', 'base', 'tiny']

/** Languages offered in Settings that Parakeet doesn't know (it has 25 European ones; `LANGUAGES` in `voice/parakeet.rs`). */
const NOT_PARAKEET = ['tr', 'ja', 'zh', 'ko', 'hi']

export function knowsLanguage(model: VoiceModelId, language: string | null): boolean {
  return model !== 'parakeet' || !language || !NOT_PARAKEET.includes(language)
}

/**
 * The model to use while the person has picked none: the best one already here that knows their language, so an update
 * that brings a better default never leaves dictation asking for a download. With nothing here, the best one to download.
 */
export function defaultModel(models: VoiceModel[], language: string | null): VoiceModelId {
  const fitting = MODEL_IDS.filter(id => knowsLanguage(id, language))
  return fitting.find(id => models.some(m => m.id === id && m.downloaded)) ?? fitting[0]!
}
