<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next'
import type { VoiceModelId } from '~/types/ipc'
import { useVoice, VOICE_LANGUAGES } from '~/stores/voice'
import { modLabel } from '~/composables/useShortcuts'
import { formatLocale } from '~/i18n'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsRow from './SettingsRow.vue'

const { t } = useI18n()
const voice = useVoice()

const oneDigit: Intl.NumberFormatOptions = { minimumFractionDigits: 1, maximumFractionDigits: 1 }
const size = (bytes: number) => bytes >= 1e9
  ? t('agents.voice.gb', { n: (bytes / 1e9).toLocaleString(formatLocale(), oneDigit) })
  : t('agents.voice.mb', { n: Math.round(bytes / 1e6) })
const percent = (id: VoiceModelId) => Math.round((voice.fraction(id) ?? 0) * 100)

/** What choosing a language does depends on the model: Parakeet only ever detects it, and knows fewer. */
const languageHint = computed(() => {
  if (!voice.fits) return t('agents.voice.languageUnknown', { language: languageName(voice.language) })
  return voice.model === 'parakeet' ? t('agents.voice.languageHeard') : t('agents.voice.languageHint')
})

const languageName = (code: string | null) => t(`agents.voice.languages.${code ?? 'auto'}`)
/** The choices as UiSelect takes them: '' detects the language. */
const languageOptions = computed(() => VOICE_LANGUAGES.map(code => ({ value: code ?? '', label: languageName(code) })))

/* ---------- microphone ---------- */

/** '' follows the system default; a saved microphone that is gone stays on the list, named as unavailable. */
const micOptions = computed(() => [
  { value: '', label: t('agents.voice.micDefault') },
  ...voice.mics.map(m => ({ value: m.id, label: m.label })),
  ...(voice.micId && !voice.mics.some(m => m.id === voice.micId) ? [{ value: voice.micId, label: t('agents.voice.micUnavailable') }] : []),
])

/** A live level meter so the chosen microphone can be checked without dictating. */
const testing = ref(false)
const testLevel = ref(0)
const testError = ref<string | null>(null)
let testStream: MediaStream | null = null
let testCtx: AudioContext | null = null
let testFrame = 0

async function startTest() {
  stopTest()
  testError.value = null
  try {
    const base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    testStream = await navigator.mediaDevices.getUserMedia({
      audio: voice.micId ? { ...base, deviceId: { exact: voice.micId } } : base,
    })
    testCtx = new AudioContext()
    const analyser = testCtx.createAnalyser()
    analyser.fftSize = 1024
    testCtx.createMediaStreamSource(testStream).connect(analyser)
    const data = new Float32Array(analyser.fftSize)
    testing.value = true
    const tick = () => {
      analyser.getFloatTimeDomainData(data)
      let sum = 0
      for (const x of data) sum += x * x
      const target = Math.min(1, Math.sqrt(sum / data.length) * 6)
      testLevel.value = target > testLevel.value ? target : testLevel.value * 0.85 + target * 0.15
      testFrame = requestAnimationFrame(tick)
    }
    tick()
    void voice.loadMics() // names become readable once recording is allowed
  } catch (e) {
    stopTest()
    testError.value = e instanceof DOMException && e.name === 'NotAllowedError'
      ? t('agents.voice.micDenied')
      : t('agents.voice.micFailed')
  }
}

function stopTest() {
  cancelAnimationFrame(testFrame)
  testStream?.getTracks().forEach(track => track.stop())
  testStream = null
  void testCtx?.close().catch(() => {})
  testCtx = null
  testing.value = false
  testLevel.value = 0
}

function pickMic(id: string | null) {
  voice.setMic(id)
  if (testing.value) void startTest()
}

const onDeviceChange = () => void voice.loadMics()

onMounted(() => {
  voice.refresh()
  void voice.loadMics()
  navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange)
})
onBeforeUnmount(() => {
  stopTest()
  navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
})
</script>

<template>
  <SettingsSection
    :title="t('settings.nav.voice')"
    :description="t('agents.voice.description')"
  >
    <SettingsGroup :title="t('agents.voice.model')" :note="t('agents.voice.modelHint')">
      <template v-if="voice.models.length">
        <SettingsItem
          v-for="m in voice.models"
          :key="m.id"
          :name="m.name"
          :meta="[t(`agents.voice.about.${m.id}`)]"
          :keywords="size(m.sizeBytes)"
        >
          <template #name>{{ m.name }} <span class="m-second tabular">{{ size(m.sizeBytes) }}</span></template>

          <template v-if="m.downloading">
            <span class="track" role="progressbar" :aria-valuenow="percent(m.id)" aria-valuemin="0" aria-valuemax="100" :aria-label="t('agents.voice.downloading', { name: m.name })">
              <span class="track__fill" :style="{ transform: `scaleX(${voice.fraction(m.id) ?? 0})` }" />
            </span>
            <span class="model__pct tabular">{{ t('agents.voice.percent', { n: percent(m.id) }) }}</span>
            <UiButton size="sm" variant="ghost" @click="voice.cancel(m.id)">{{ t('common.actions.cancel') }}</UiButton>
          </template>
          <template v-else-if="m.downloaded">
            <UiStatus v-if="voice.model === m.id" tone="good">{{ t('agents.voice.inUse') }}</UiStatus>
            <UiButton v-else :aria-label="t('agents.voice.useModel', { name: m.name })" @click="voice.setModel(m.id)">{{ t('agents.voice.use') }}</UiButton>
            <UiIconButton size="sm" :label="t('agents.voice.deleteModel', { name: m.name })" @click="voice.remove(m.id)"><Trash2 /></UiIconButton>
          </template>
          <template v-else>
            <UiButton :aria-label="t('agents.voice.downloadModel', { name: m.name })" @click="voice.download(m.id)">{{ t('agents.voice.download') }}</UiButton>
          </template>

          <template v-if="voice.errors[m.id]" #below>
            <p class="bad selectable" role="alert">{{ voice.errors[m.id] }}</p>
          </template>
        </SettingsItem>
      </template>
      <SettingsRow v-else :label="t('agents.voice.looking')" role="status" />
    </SettingsGroup>

    <SettingsGroup :title="t('agents.voice.dictation')">
      <SettingsRow :label="t('agents.voice.mic')" :keywords="t('agents.voice.test')">
        <template v-if="testError || testing" #hint>
          <span v-if="testError" class="bad">{{ testError }}</span>
          <template v-else>{{ t('agents.voice.micHint') }}</template>
        </template>
        <template #default="{ labelId: id }">
          <span v-if="testing" class="track" role="meter" :aria-label="t('agents.voice.level')" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(testLevel * 100)">
            <span class="track__fill is-level" :style="{ transform: `scaleX(${testLevel})` }" />
          </span>
          <UiButton size="sm" variant="ghost" :aria-pressed="testing" @click="testing ? stopTest() : startTest()">
            {{ testing ? t('agents.voice.stop') : t('agents.voice.test') }}
          </UiButton>
          <UiSelect :model-value="voice.micId ?? ''" :options="micOptions" :labelledby="id" :label="t('agents.voice.mic')" @update:model-value="v => pickMic(v || null)" />
        </template>
      </SettingsRow>

      <SettingsRow :label="t('agents.voice.language')" :hint="languageHint">
        <template #default="{ labelId: id }">
          <UiSelect :model-value="voice.language ?? ''" :options="languageOptions" :labelledby="id" :label="t('agents.voice.language')" @update:model-value="v => voice.setLanguage(v || null)" />
        </template>
      </SettingsRow>

      <SettingsRow :label="t('agents.voice.sendAfter')" :hint="t('agents.voice.sendAfterHint')">
        <template #default="{ labelId: id }">
          <UiSwitch :model-value="voice.sendAfter" :labelledby="id" @update:model-value="voice.setSendAfter" />
        </template>
      </SettingsRow>

      <SettingsRow :label="t('agents.voice.dictate')" :hint="t('agents.voice.dictateHint')">
        <span class="m-second">{{ modLabel() }} Shift Space</span>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.model__pct { min-width: 4ch; text-align: right; color: var(--fg-muted); }
.bad { margin: 0; color: var(--ripe-error-fg); text-wrap: pretty; }
.track { position: relative; width: 96px; height: 4px; overflow: hidden; border-radius: var(--radius-xs); background: var(--bg-active); }
.track__fill { position: absolute; inset: 0; background: var(--fg-muted); transform-origin: left center; transition: transform var(--dur-med) var(--ease-out); }
.track__fill.is-level { transition: none; }
@media (prefers-reduced-motion: reduce) { .track__fill { transition: none; } }
</style>
