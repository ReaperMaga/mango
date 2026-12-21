<script setup lang="ts">
import { FolderOpen, Maximize2, Mic, Minimize2, Paperclip, Square, X } from 'lucide-vue-next'
import type { Attachment } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { formatLocale } from '~/i18n'
import { useWorkspace } from '~/stores/workspace'
import { useVoice } from '~/stores/voice'
import { useDictation } from '~/composables/useDictation'
import { isMod, modLabel } from '~/composables/useShortcuts'
import { useAttachmentInput } from '~/composables/useAttachmentInput'
import { call } from '~/composables/useBackend'
import { envOf } from '~/utils/envShared'
import { MAX_ATTACHMENTS } from '~/utils/attachments'

/** Key by recipient and draft. Live speech stays separate from the durable text. */
const props = defineProps<{
  run: Orchestration
  id?: string
  label?: string
  heading?: string
  validation?: string
  placeholder?: string
  rows?: number
  disabled?: boolean
  privateQuestion?: boolean
  maxlength?: number
}>()
const text = defineModel<string>({ required: true })
const files = defineModel<Attachment[]>('attachments', { required: true })
const emit = defineEmits<{ submit: []; 'update:busy': [busy: boolean] }>()
const { t } = useI18n()
const voice = useVoice()
const ws = useWorkspace()
const field = ref<HTMLTextAreaElement | null>(null)
const zone = ref<HTMLElement | null>(null)
const expanded = ref(false)
function toggleSize() {
  // A manual drag leaves an inline height, which would override both presets.
  zone.value?.style.removeProperty('height')
  expanded.value = !expanded.value
  focus()
}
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

const artifacts = computed(() => props.run.phases.flatMap((p, index) => (p.evidence ?? []).flatMap(e => {
  const file = e.file
  return file && !e.stale ? [{
    label: file.name,
    aside: '#' + (index + 1) + ' · r' + e.revision,
    disabled: attachments.value.some(a => a.id === file.id),
    onSelect() {
      if (attachments.value.length + pending.value.length < MAX_ATTACHMENTS) attachments.value = [...attachments.value, file]
    },
  }] : []
})))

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
  <div ref="zone" class="compose input-surface" :class="{ expanded, 'is-error': validation }" :data-own-escape="speaking || undefined" @keydown="key" @focusout="blur" @click.self="focus">
    <div v-if="heading" class="input-caption">
      <label :for="id">{{ heading }}</label>
      <UiIconButton size="sm" :label="t(expanded ? 'setupUI.collapseGoal' : 'setupUI.expandGoal')" @click="toggleSize">
        <Minimize2 v-if="expanded" /><Maximize2 v-else />
      </UiIconButton>
    </div>
    <textarea
      :id="id" ref="field" v-model="text" :aria-label="heading ? undefined : label || placeholder"
      :aria-invalid="!!validation || undefined" :aria-describedby="validation ? id + '-error' : undefined" :placeholder="placeholder"
      :rows="rows ?? 3" :maxlength="maxlength" :disabled="disabled" @paste="onPaste"
    />
    <p v-if="live" class="live">{{ live }}</p>
    <p v-if="validation" :id="id + '-error'" role="alert">{{ validation }}</p>
    <div class="bar">
      <input ref="fileInput" type="file" multiple hidden @change="onFileInput">
      <UiButton size="sm" variant="ghost" :disabled="disabled" :title="t('chat.composer.attach')" :aria-label="t('setupUI.attach')" @click="pick">
        <Paperclip /><span class="attach-label">{{ t('setupUI.attach') }}</span>
      </UiButton>
      <UiMenu v-if="artifacts.length" :items="artifacts" :label="t('setupUI.artifact')">
        <template #default="{ toggle: show }">
          <UiIconButton size="sm" :label="t('setupUI.artifact')" :disabled="disabled || attachments.length + pending.length >= MAX_ATTACHMENTS" @click="show"><FolderOpen /></UiIconButton>
        </template>
      </UiMenu>
      <span v-if="speaking" class="speech" role="status">
        <template v-if="phase === 'recording'">
          <span class="sr-only">{{ t('chat.composer.recording') }}</span>
          <meter :aria-label="t('chat.composer.recording')" :value="level" max="1" />
          <span class="tabular">{{ Math.floor(seconds / 60) }}:{{ String(seconds % 60).padStart(2, '0') }}</span>
        </template>
        <template v-else-if="phase === 'transcribing'">{{ t('chat.composer.transcribing') }}</template>
      </span>
      <UiButton v-if="phase !== 'transcribing'" size="sm" variant="ghost" :disabled="disabled || loading" :aria-label="dictateLabel" :title="dictateLabel + ' · ' + modLabel() + '+Shift+Space'" @click="dictate">
        <Square v-if="speaking" /><Mic v-else /><span class="mic-label">{{ dictateLabel }}</span>
      </UiButton>
      <UiIconButton v-if="speaking" size="sm" :label="t('common.actions.cancel')" @click="discard"><X /></UiIconButton>
      <span v-if="maxlength" class="count tabular">{{ text.length.toLocaleString(formatLocale()) }} / {{ maxlength.toLocaleString(formatLocale()) }}</span>
    </div>
    <template v-if="attachments.length || pending.length">
      <ChatAttachmentList :attachments="attachments" :pending="pending" :removable="!disabled" @remove="removeAttachment" />
      <p>{{ privateQuestion ? t('runUI.privateFiles') : remote ? t('orchestrator.setup.remoteFiles') : t('setupUI.local') }}</p>
    </template>
    <p v-if="attachError || failed.length" role="alert">
      {{ attachError || failed.map(j => j.name).join(', ') }}
      <UiButton v-if="failed.length" size="sm" variant="ghost" :disabled="disabled" @click="retry">{{ t('common.actions.retry') }}</UiButton>
      <UiIconButton v-if="failed.length" size="sm" :label="t('common.actions.close')" @click="failed = []; attachError = null"><X /></UiIconButton>
    </p>
    <p v-if="error" role="alert">
      {{ error }}
      <UiButton size="sm" variant="ghost" @click="ws.openSettings('voice')">{{ t('setupUI.voice') }}</UiButton>
    </p>
    <p v-if="dropping" class="drop">{{ t('chat.composer.drop') }}</p>
  </div>
</template>

<style scoped>
.compose {
  position: relative;
  container: composer / inline-size;
  /* The grip belongs to the whole field. Only the text row absorbs a drag,
     leaving room for the toolbar, files and messages at the smallest size. */
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(2lh, 1fr);
  resize: vertical;
  overflow: auto;
  min-height: min-content;
  max-height: max(12lh, 55vh);
  min-width: 0;
  padding: var(--space-2);
}
.compose:has(> .input-caption) {
  grid-template-rows: auto minmax(2lh, 1fr);
  padding: var(--space-2) var(--space-4);
}
.compose.expanded { height: min(22lh, 55vh); }
.input-caption { display: flex; align-items: center; justify-content: space-between; }
.input-caption label { flex: 1; cursor: text; }
.input-caption + textarea { padding-inline: 0; font-size: var(--text-lg); }
textarea {
  display: block;
  width: 100%;
  resize: none;
  min-height: 0;
  padding: var(--space-1);
  border: 0;
  background: transparent;
  color: var(--fg);
  font: inherit;
  font-size: var(--text-md);
  line-height: var(--leading-chat);
  outline: none;
}
textarea::placeholder, p { color: var(--fg-subtle); }
.bar, .speech { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); }
.bar {
  margin-top: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--line);
}
.speech, .count { font-size: var(--text-xs); }
.count { margin-inline: auto var(--space-2); color: var(--fg-subtle); }
@container composer (max-width: 360px) {
  .bar:has(.speech) .count { display: none; }
}
@container composer (max-width: 300px) {
  .count { display: none; }
  .bar:has(.menu, meter) .attach-label { display: none; }
  .bar:has(meter) .mic-label { display: none; }
}
@container composer (max-width: 260px) {
  .attach-label { display: none; }
}
@container composer (max-width: 195px) {
  .mic-label { display: none; }
}
meter { width: 48px; }
p { font-size: var(--text-xs); margin: var(--space-1); overflow-wrap: anywhere; }
.live { font-size: var(--text-md); max-height: 7em; overflow: auto; }
p[role="alert"] { color: var(--ripe-error-fg); }
.drop { position: absolute; inset: 0; display: grid; place-items: center; background: var(--bg-panel); color: var(--accent-ink); pointer-events: none; }
</style>
