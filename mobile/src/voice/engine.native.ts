import { requireOptionalNativeModule, type EventSubscription } from 'expo'
import { Platform } from 'react-native'
import type { ExpoSpeechRecognitionModuleType } from 'expo-speech-recognition/build/ExpoSpeechRecognitionModule.types'
import { t } from '@/i18n'
import { messageOf } from '@/screens/names'
import { CONTEXT_WORDS, type VoiceEngine, type VoiceHandlers, type VoicePermission } from './types'

/**
 * The system's speech recognizer through expo-speech-recognition: Apple's (SFSpeechRecognizer) on
 * iOS, where on-device recognition is required wherever the recognizer offers it for the language,
 * and Android's (SpeechRecognizer). Loaded optionally, so a build made before the module was added
 * still runs (and says why it cannot dictate) instead of crashing on import.
 *
 * On Android the on-device recognizer (Android 13 and later) only knows the languages downloaded for
 * it: a language that is downloaded stays on the phone, any other goes to the phone's speech
 * service (usually Google's), as a language iOS cannot recognize offline goes to Apple. Below
 * Android 13 the service is asked to prefer offline recognition.
 */
const mod = requireOptionalNativeModule<ExpoSpeechRecognitionModuleType>('ExpoSpeechRecognition')

const android = Platform.OS === 'android'
/** Android 13 (API 33): where expo-speech-recognition can use the on-device recognizer. */
const androidOnDevice = android && Number(Platform.Version) >= 33
/** Languages the Android on-device recognizer has downloaded, as of the last `locales()`. */
let offline: string[] = []
const tag = (s: string) => s.replace(/_/g, '-').toLowerCase()

function deviceLocales(): string[] {
  try {
    const tag = Intl.DateTimeFormat().resolvedOptions().locale
    return tag ? [tag] : []
  } catch {
    return []
  }
}

export const engine: VoiceEngine = {
  kind: mod ? 'device' : 'none',
  levels: true,

  available: () => {
    try { return !!mod?.isRecognitionAvailable() } catch { return false }
  },

  onDevice: () => {
    if (android && !androidOnDevice) return false
    try { return !!mod?.supportsOnDeviceRecognition() } catch { return false }
  },

  async permission(): Promise<VoicePermission> {
    if (!mod) return 'denied'
    const r = await mod.requestPermissionsAsync()
    if (r.granted) return 'granted'
    return r.restricted ? 'restricted' : 'denied'
  },

  async locales() {
    if (!mod) return []
    if (android) {
      // Android lists only what its on-device recognizer knows; the speech service may know more,
      // so the language is not narrowed here (an empty list leaves the choice to the phone's).
      try { offline = androidOnDevice ? (await mod.getSupportedLocales({})).installedLocales : [] } catch { offline = [] }
      return []
    }
    try { return (await mod.getSupportedLocales({})).locales } catch { return [] }
  },

  deviceLocales,

  start(locale: string, h: VoiceHandlers) {
    if (!mod) throw new Error(t('m.composer.voiceNoModule'))
    const subs: EventSubscription[] = []
    let ended = false
    const end = () => {
      if (ended) return
      ended = true
      subs.forEach(s => s.remove())
      h.onEnd()
    }
    subs.push(
      mod.addListener('result', (e) => {
        const text = e.results[0]?.transcript ?? ''
        if (!ended) h.onResult(e.isFinal, text)
      }),
      mod.addListener('error', e => { if (!ended) h.onError(e.error, e.message) }),
      mod.addListener('volumechange', (e) => {
        // -2 to 10, below 0 is silence.
        if (!ended) h.onLevel?.(Math.max(0, Math.min(1, e.value / 10)))
      }),
      mod.addListener('end', end),
    )
    try {
      mod.start({
        lang: locale,
        interimResults: true,
        continuous: true,
        requiresOnDeviceRecognition: !android || !androidOnDevice || offline.some(l => tag(l) === tag(locale)),
        addsPunctuation: true,
        maxAlternatives: 1,
        iosTaskHint: 'dictation',
        contextualStrings: CONTEXT_WORDS,
        volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
      })
    } catch (e) {
      h.onError('other', messageOf(e))
      end()
    }
    return {
      stop: () => { try { mod.stop() } catch { end() } },
      abort: () => { try { mod.abort() } catch { /* ends below */ } end() },
    }
  },
}
