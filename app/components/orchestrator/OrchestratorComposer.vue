<script setup lang="ts">
import { Mic, Paperclip, Square, X } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { Capture } from '~/utils/runWorkspace'
import type { Attachment } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { formatLocale } from '~/i18n'
import { useWorkspace } from '~/stores/workspace'
import { useVoice } from '~/stores/voice'
import { useDictation } from '~/composables/useDictation'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { isMod, modLabel } from '~/composables/useShortcuts'
import { useAttachmentInput } from '~/composables/useAttachmentInput'
import { call } from '~/composables/useBackend'
import { envOf } from '~/utils/envShared'
import { MAX_ATTACHMENTS } from '~/utils/attachments'

/**
 * The box everything to a run's team is written in: the same as the chat's. What is going on sits above the text (`status`),
 * what it is about at the left of the controls (`left`), what sends it at the right (`send`). Key by recipient and draft.
 * Live speech stays separate from the durable text.
 */
const props = defineProps<{
  run: Orchestration
  id?: string
  label?: string
  validation?: string
  placeholder?: string
  rows?: number
  disabled?: boolean
  privateQuestion?: boolean
  maxlength?: number
  /** Pictures of the run on offer in the attach menu, newest first. */
  shots?: Capture[]
  /** On its own page the box is the main thing: more room for the text. */
  tall?: boolean
}>()
const text = defineModel<string>({ required: true })
const files = defineModel<Attachment[]>('attachments', { required: true })
const emit = defineEmits<{ submit: []; 'update:busy': [busy: boolean] }>()
const { t, phaseName } = useOrchestratorWords()
const voice = useVoice()
const ws = useWorkspace()
const field = ref<HTMLTextAreaElement | null>(null)
const zone = ref<HTMLElement | null>(null)
const live = ref('')
const loading = ref(false)
// Files picked for a private question stay on the desktop, even for an environment-driven run.
const remote = props.privateQuestion ? null : envOf(props.run.projectPath)
// Concurrent preparations may finish in the same Vue tick.
const ready = shallowRef(files.value)
watch(files, value => { ready.value = value }, { flush: 'sync' })
const attachments = computed({
  get: () => ready.value,
  set: (value: Attachment[]) => { ready.value = files.value = value },
})
const { pending, failed, retry, attachError, fileInput, dropping, pick, onFileInput, onPaste, removeAttachment } =
  useAttachmentInput(attachments, field, zone, {
    retryable: true,
    disabled: () => !!props.disabled,
    async prepare(file) {
      if (!remote) return file
      const path = await call('attachment_put_remote', { ...remote, path: file.path })
      return { ...file, path }
    },
  })

const full = computed(() => attachments.value.length + pending.value.length >= MAX_ATTACHMENTS)
function add(file: Attachment) {
  if (!full.value && !attachments.value.some(a => a.id === file.id)) attachments.value = [...attachments.value, file]
}
/** Files of the run that can go along again: what its steps attached as evidence, and its pictures. */
const artifacts = computed(() => props.run.phases.flatMap(p => (p.evidence ?? []).flatMap(e =>
  e.file && !e.stale && e.file.kind !== 'image' ? [{ file: e.file, phase: phaseName(p) }] : [])))
const pictures = computed(() => (props.shots ?? []).filter(s => s.file).slice(0, 8))
const attachItems = computed<MenuItem[]>(() => [
  { label: t('teamUI.attachFile'), onSelect: pick },
  ...pictures.value.map((s, i): MenuItem => ({
    label: s.title, aside: phaseName(props.run.phases.find(p => p.id === s.phase)), disabled: full.value || attachments.value.some(a => a.id === s.file!.id),
    ...(i ? {} : { group: t('teamUI.attachPictures') }), onSelect: () => add(s.file!),
  })),
  ...artifacts.value.map(({ file, phase }, i): MenuItem => ({
    label: file.name, aside: phase, disabled: full.value || attachments.value.some(a => a.id === file.id),
    ...(i ? {} : { group: t('setupUI.artifact') }), onSelect: () => add(file),
  })),
])

function focus() { field.value?.focus() }
defineExpose({ focus })
function insert(words: string) {
  const el = field.value
  if (!el || props.disabled) return
  const before = el.value.slice(0, el.selectionStart)
  const after = el.value.slice(el.selectionEnd)
  const left = before && !/\s$/.test(before) ? before + ' ' : before
  const middle = words + (after && !/^\s/.test(after) ? ' ' : '')
  const result = left + middle + after
  if (props.maxlength && result.length > props.maxlength) {
    error.value = t('setupUI.tooLong')
    return
  }
  text.value = result
  const caret = left.length + middle.length
  nextTick(() => {
    focus()
    field.value?.setSelectionRange(caret, caret)
  })
}
const { phase, seconds, level, error, toggle, cancel } = useDictation(insert, value => { live.value = value ?? '' })
const speaking = computed(() => phase.value !== 'idle' || loading.value)
const dictateLabel = computed(() => t(speaking.value ? 'chat.composer.stopTranscribe' : 'chat.composer.dictate'))
const busy = computed(() => speaking.value || !!pending.value.length)
watch(busy, v => emit('update:busy', v), { flush: 'sync' })
watch(phase, v => { if (v === 'idle') live.value = '' })
let request = 0
function leave() {
  request++
  loading.value = false
  cancel()
}
function blur(event: FocusEvent) {
  if (speaking.value && event.relatedTarget instanceof Node && !zone.value?.contains(event.relatedTarget)) leave()
}
function discard() {
  leave()
  focus()
}
onBeforeUnmount(() => {
  request++
  if (busy.value) emit('update:busy', false)
})
onDeactivated(leave)
let visibility: ResizeObserver | undefined
onMounted(() => {
  visibility = new ResizeObserver(() => {
    if (speaking.value && !zone.value?.getClientRects().length) leave()
  })
  if (zone.value) visibility.observe(zone.value)
})
onBeforeUnmount(() => visibility?.disconnect())
const bars = computed(() => Array.from({ length: 5 }, (_, i) => level.value * 5 > i))
async function dictate() {
  if (props.disabled || loading.value) return
  if (phase.value === 'idle') {
    const mine = ++request
    loading.value = true
    try { await voice.ensureLoaded() } finally { if (mine === request) loading.value = false }
    if (mine !== request || !field.value || props.disabled) return
    if (!voice.ready) {
      error.value = t('chat.composer.setUpVoice')
      return
    }
  }
  toggle()
  focus()
}
function key(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Escape' && speaking.value) discard()
  else if (isMod(e) && e.shiftKey && e.code === 'Space') {
    if (!e.repeat) void dictate()
  } else if (isMod(e) && e.key === 'Enter') {
    if (!e.repeat && !busy.value && !props.disabled) emit('submit')
  } else return
  e.preventDefault()
  e.stopPropagation()
}
</script>

<template>
  <div ref="zone" class="m-comp oc" :class="{ 'is-dropping': dropping, 'is-bad': validation, 'is-tall': tall }" :data-own-escape="speaking || undefined" @keydown="key" @focusout="blur">
    <slot name="status" />
    <ChatAttachmentList v-if="attachments.length || pending.length" class="oc__files" :attachments="attachments" :pending="pending" :removable="!disabled" @remove="removeAttachment" />
    <slot name="files" />
    <p v-if="dropping" class="oc__drop" aria-hidden="true">{{ t('chat.composer.drop') }}</p>
    <input ref="fileInput" type="file" multiple hidden @change="onFileInput">
    <textarea
      :id="id" ref="field" v-model="text" class="oc__text" :aria-label="label || placeholder"
      :aria-invalid="!!validation || undefined" :aria-describedby="validation && id ? id + '-error' : undefined" :placeholder="placeholder"
      :rows="rows ?? 2" :maxlength="maxlength" :disabled="disabled" @paste="onPaste"
    />
    <p v-if="live" class="oc__line m-quiet">{{ live }}</p>
    <p v-if="validation" :id="id ? id + '-error' : undefined" class="oc__line m-small is-fail" role="alert">{{ validation }}</p>
    <p v-if="attachError || failed.length" class="oc__line m-small is-fail" role="alert">
      <span class="m-grow">{{ attachError || failed.map(j => j.name).join(', ') }}</span>
      <UiButton v-if="failed.length" size="sm" variant="ghost" :disabled="disabled" @click="retry">{{ t('common.actions.retry') }}</UiButton>
      <UiIconButton v-if="failed.length" :label="t('common.actions.close')" @click="failed = []; attachError = null"><X /></UiIconButton>
    </p>
    <p v-if="error" class="oc__line m-small is-fail" role="alert">
      <span class="m-grow">{{ error }}</span>
      <UiButton size="sm" variant="ghost" @click="ws.openSettings('voice')">{{ t('setupUI.voice') }}</UiButton>
    </p>
    <p v-if="attachments.length || pending.length" class="oc__line m-small m-quiet">{{ privateQuestion ? t('runUI.privateFiles') : remote ? t('orchestrator.setup.remoteFiles') : t('setupUI.local') }}</p>
    <div class="m-comp__c">
      <slot name="left" />
      <div class="oc__voice m-small m-quiet" role="status" aria-live="polite">
        <template v-if="phase === 'recording'">
          <span class="oc__rec" aria-hidden="true" />
          <span class="tabular" :aria-label="t('chat.composer.recording')">{{ Math.floor(seconds / 60) }}:{{ String(seconds % 60).padStart(2, '0') }}</span>
          <span class="oc__meter" aria-hidden="true"><i v-for="(on, i) in bars" :key="i" :class="{ 'is-on': on }" /></span>
        </template>
        <template v-else-if="phase === 'transcribing'">{{ t('chat.composer.transcribing') }}</template>
        <span v-else-if="maxlength && text.length > maxlength * 0.9" class="tabular">{{ text.length.toLocaleString(formatLocale()) }} / {{ maxlength.toLocaleString(formatLocale()) }}</span>
      </div>
      <UiIconButton v-if="speaking" :label="t('common.actions.cancel')" shortcut="Esc" @click="discard"><X /></UiIconButton>
      <template v-else>
        <UiMenu v-if="attachItems.length > 1" :items="attachItems" :width="304" placement="top-end" :label="t('setupUI.attach')">
          <template #default="{ toggle: show, open: shown }"><UiIconButton :label="t('chat.composer.attach')" :active="shown" :disabled="disabled" aria-haspopup="menu" :aria-expanded="shown" @click="show"><Paperclip /></UiIconButton></template>
        </UiMenu>
        <UiIconButton v-else :label="t('chat.composer.attach')" :disabled="disabled" @click="pick"><Paperclip /></UiIconButton>
      </template>
      <UiIconButton :label="dictateLabel" :shortcut="modLabel() + '+Shift+Space'" :active="speaking" :disabled="disabled || loading || phase === 'transcribing'" @click="dictate"><Square v-if="speaking" /><Mic v-else /></UiIconButton>
      <slot name="send" />
    </div>
  </div>
</template>

<style scoped>
.oc { position: relative; container-type: inline-size; }
.oc__text { field-sizing: content; min-height: 42px; max-height: 240px; }
.is-tall .oc__text { min-height: 104px; max-height: 50vh; }
.oc__files { padding: 12px 23px 0; }
.oc__line { display: flex; align-items: center; gap: 8px; margin: 0; padding: 4px 11px 4px 23px; white-space: pre-wrap; overflow-wrap: anywhere; }
.oc.is-dropping { border-color: var(--focus-ring); }
.oc.is-bad { border-color: var(--ripe-error); }
.oc__drop { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; margin: 0; border-radius: inherit; background: var(--bg-inset); pointer-events: none; }
.oc__voice { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 0 4px; white-space: nowrap; }
.oc__rec { width: 8px; height: 8px; border-radius: 50%; background: var(--ripe-error); animation: oc-rec 1.4s var(--ease-in-out) infinite; }
@keyframes oc-rec { 50% { opacity: 0.35; } }
.oc__meter { display: flex; align-items: center; gap: 2px; height: 12px; }
.oc__meter i { width: 2px; height: 8px; background: var(--line-strong); }
.oc__meter i.is-on { background: var(--fg-muted); }
@media (prefers-reduced-motion: reduce) { .oc__rec { animation: none; } }
</style>
