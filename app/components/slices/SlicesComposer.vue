<script setup lang="ts">
import { Mic, Paperclip, Square, X } from 'lucide-vue-next'
import type { Attachment } from '~/types/chat'
import { formatLocale } from '~/i18n'
import { useWorkspace } from '~/stores/workspace'
import { useVoice } from '~/stores/voice'
import { useDictation } from '~/composables/useDictation'
import { isMod, modLabel } from '~/composables/useShortcuts'
import { useAttachmentInput } from '~/composables/useAttachmentInput'
import { call } from '~/composables/useBackend'
import { envOf } from '~/utils/envShared'

/**
 * The one box of a run's page, the same as the chat's: Enter sends as it does there, files are picked, pasted and
 * dropped, and speech becomes text. Where the run is sits above the text (`status`), whom or what it is for at the left
 * of the controls (`left`), what sends it at the right (`send`).
 */
const props = defineProps<{
  projectPath: string
  label: string
  placeholder: string
  /** While setting up, the goal is the main thing: more room for it. */
  tall?: boolean
  disabled?: boolean
  maxlength?: number
}>()
const text = defineModel<string>({ required: true })
const files = defineModel<Attachment[]>('attachments', { required: true })
/** Speech or files are still on their way into it. */
const busy = defineModel<boolean>('busy', { default: false })
const emit = defineEmits<{ submit: [] }>()
const { t } = useI18n()
const voice = useVoice()
const ws = useWorkspace()

const area = ref<{ el: HTMLTextAreaElement | null; focus(): void } | null>(null)
const field = computed(() => area.value?.el ?? null)
const zone = ref<HTMLElement | null>(null)
const remote = envOf(props.projectPath)
const { pending, failed, retry, attachError, fileInput, dropping, pick, onFileInput, onPaste, removeAttachment } =
  useAttachmentInput(files, field, zone, {
    retryable: true,
    disabled: () => !!props.disabled,
    async prepare(file) {
      if (!remote) return file
      return { ...file, path: await call('attachment_put_remote', { ...remote, path: file.path }) }
    },
  })
/* The browser preview's own file chooser: never shown, so it is not part of the page. */
onMounted(() => {
  const chooser = document.createElement('input')
  chooser.type = 'file'
  chooser.multiple = true
  chooser.addEventListener('change', onFileInput)
  fileInput.value = chooser
})

const focus = () => area.value?.focus()
defineExpose({ focus })

/* ---------- dictation ---------- */
const live = ref('')
const loading = ref(false)
function insert(words: string) {
  const el = field.value
  if (!el || props.disabled) return
  const before = el.value.slice(0, el.selectionStart)
  const after = el.value.slice(el.selectionEnd)
  const start = before && !/\s$/.test(before) ? `${before} ` : before
  const middle = words + (after && !/^\s/.test(after) ? ' ' : '')
  if (props.maxlength && start.length + middle.length + after.length > props.maxlength) {
    error.value = t('setupUI.tooLong')
    return
  }
  text.value = start + middle + after
  const caret = start.length + middle.length
  void nextTick(() => { focus(); field.value?.setSelectionRange(caret, caret) })
}
const { phase, seconds, level, error, toggle, cancel } = useDictation(insert, value => { live.value = value ?? '' })
const speaking = computed(() => phase.value !== 'idle' || loading.value)
const bars = computed(() => Array.from({ length: 5 }, (_, i) => level.value * 5 > i))
watch(phase, v => { if (v === 'idle') live.value = '' })
watch(() => speaking.value || !!pending.value.length, v => { busy.value = v }, { flush: 'sync' })
let request = 0
function leave() {
  request++
  loading.value = false
  cancel()
}
function discard() { leave(); focus() }
onBeforeUnmount(() => { request++; busy.value = false })
onDeactivated(leave)
async function dictate() {
  if (props.disabled || loading.value) return
  if (phase.value === 'idle') {
    const mine = ++request
    loading.value = true
    try { await voice.ensureLoaded() } finally { if (mine === request) loading.value = false }
    if (mine !== request || !field.value) return
    if (!voice.ready) { error.value = t('chat.composer.setUpVoice'); return }
  }
  toggle()
  focus()
}

function key(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Escape' && speaking.value) discard()
  else if (isMod(e) && e.shiftKey && e.code === 'Space') { if (!e.repeat) void dictate() }
  else if (e.key === 'Enter' && e.target === field.value && !e.shiftKey && !e.altKey && isMod(e) === (ws.sendKey === 'mod-enter')) {
    if (!e.repeat && !busy.value && !props.disabled) emit('submit')
  } else return
  e.preventDefault()
  e.stopPropagation()
}
</script>

<template>
  <div ref="zone" class="m-comp sc" :class="{ 'is-dropping': dropping, 'is-tall': tall }" :data-own-escape="speaking || undefined" @keydown="key">
    <slot name="status" />
    <ChatAttachmentList v-if="files.length || pending.length" class="sc__files" :attachments="files" :pending="pending" :removable="!disabled" @remove="removeAttachment" />
    <p v-if="dropping" class="sc__drop" aria-hidden="true">{{ t('chat.composer.drop') }}</p>
    <UiTextarea ref="area" v-model="text" class="sc__box" :rows="1" :maxlength="maxlength" :disabled="disabled" spellcheck="true" :aria-label="label" :placeholder="placeholder" @paste="onPaste" />
    <p v-if="live" class="sc__line m-quiet">{{ live }}</p>
    <p v-if="attachError || failed.length" class="sc__line m-small is-fail" role="alert">
      <span class="m-grow">{{ attachError || failed.map(j => j.name).join(', ') }}</span>
      <UiButton v-if="failed.length" size="sm" variant="ghost" @click="retry">{{ t('common.actions.retry') }}</UiButton>
      <UiIconButton :label="t('common.actions.close')" @click="failed = []; attachError = null"><X /></UiIconButton>
    </p>
    <p v-if="error" class="sc__line m-small is-fail" role="alert">
      <span class="m-grow">{{ error }}</span>
      <UiButton size="sm" variant="ghost" @click="ws.openSettings('voice')">{{ t('setupUI.voice') }}</UiButton>
    </p>
    <div class="m-comp__c">
      <slot name="left" />
      <div class="sc__voice m-small m-quiet" role="status" aria-live="polite">
        <template v-if="phase === 'recording'">
          <span class="sc__rec" aria-hidden="true" />
          <span class="tabular" :aria-label="t('chat.composer.recording')">{{ Math.floor(seconds / 60) }}:{{ String(seconds % 60).padStart(2, '0') }}</span>
          <span class="sc__meter" aria-hidden="true"><i v-for="(on, i) in bars" :key="i" :class="{ 'is-on': on }" /></span>
        </template>
        <template v-else-if="phase === 'transcribing'">{{ t('chat.composer.transcribing') }}</template>
        <span v-else-if="maxlength && text.length > maxlength * 0.9" class="tabular">{{ text.length.toLocaleString(formatLocale()) }} / {{ maxlength.toLocaleString(formatLocale()) }}</span>
      </div>
      <UiIconButton v-if="speaking" :label="t('common.actions.cancel')" shortcut="Esc" @click="discard"><X /></UiIconButton>
      <UiIconButton v-else :label="t('chat.composer.attach')" :disabled="disabled" @click="pick"><Paperclip /></UiIconButton>
      <UiIconButton :label="t(speaking ? 'chat.composer.stopTranscribe' : 'chat.composer.dictate')" :shortcut="modLabel() + '+Shift+Space'" :active="speaking" :disabled="disabled || loading || phase === 'transcribing'" @click="dictate"><Square v-if="speaking" /><Mic v-else /></UiIconButton>
      <slot name="send" />
    </div>
  </div>
</template>

<style scoped>
.sc { position: relative; container: box / inline-size; }
/* The text stands in the composer's own box: the field brings none. */
.sc .sc__box { display: block; padding: 0; border: 0; border-radius: 0; background: none; }
.sc__box :deep(textarea) { field-sizing: content; min-height: 38px; max-height: 240px; }
.is-tall .sc__box :deep(textarea) { min-height: 104px; max-height: 44vh; }
@container box (max-width: 400px) { .is-tall .m-comp__c { flex-wrap: wrap; justify-content: flex-end; height: auto; padding-bottom: 7px; } }
.sc__files { padding: 12px 23px 0; }
.sc__line { display: flex; align-items: center; gap: 8px; margin: 0; padding: 4px 11px 4px 23px; white-space: pre-wrap; overflow-wrap: anywhere; }
.sc.is-dropping { border-color: var(--focus-ring); }
.sc__drop { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; margin: 0; border-radius: inherit; background: var(--bg-inset); pointer-events: none; }
.sc__voice { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 0 4px; white-space: nowrap; }
.sc__rec { width: 8px; height: 8px; border-radius: 50%; background: var(--ripe-error); animation: sc-rec 1.4s var(--ease-in-out) infinite; }
@keyframes sc-rec { 50% { opacity: 0.35; } }
.sc__meter { display: flex; align-items: center; gap: 2px; height: 12px; }
.sc__meter i { width: 2px; height: 8px; background: var(--line-strong); }
.sc__meter i.is-on { background: var(--fg-muted); }
@media (prefers-reduced-motion: reduce) { .sc__rec { animation: none; } }
</style>
