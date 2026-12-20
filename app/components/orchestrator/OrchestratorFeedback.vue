<script setup lang="ts">
import { Pencil, Plus, X } from 'lucide-vue-next'
import type { FeedbackItem, Orchestration } from '~/types/orchestration'
import type { Attachment } from '~/types/chat'
import { useOrchestrator } from '~/stores/orchestrator'
import { validFeedback } from '~/utils/runDecisions'
import { safeScope } from '~/utils/runTasks'
import { MAX_ATTACHMENTS } from '~/utils/attachments'
import { MESSAGE_MAX } from '~/utils/orchestration'
import { chatImage } from '~/utils/chatImages'

const props = defineProps<{ run: Orchestration; phase?: string }>()
const { t } = useI18n()
const ui = useRunWorkspace()
const orch = useOrchestrator()
const edit = computed(() => ui.editing)
const writable = computed(() => props.run.format === 2 && orch.canMessage(props.run.id))
const sending = ref(false)
const busy = ref(false)
const error = ref('')
const reason = ref('')
const reasonFiles = ref<Attachment[]>([])
const dismiss = ref('')
const kind = ref<'entire' | 'phase' | 'task' | 'file'>('entire')
const scopes = computed(() => (['entire', 'phase', 'task', 'file'] as const).map(value => ({ value, label: t('runUI.' + value) })))
const priorities = computed(() => (['low', 'normal', 'high'] as const).map(value => ({ value, label: t('runUI.' + value) })))
const files = computed({
  get: () => edit.value?.attachments ?? [],
  set: (value: Attachment[]) => { if (edit.value) edit.value.attachments = value },
})
const selected = computed(() => props.run.phases.find(p => p.id === edit.value?.phase))
const submitted = computed(() => (props.run.batches ?? []).flatMap(b => b.items).reverse())
const tooLong = computed(() => ui.drafts.flatMap(i => i.attachments ?? []).length > MAX_ATTACHMENTS ||
  ui.drafts.map(i => JSON.stringify({ ...i, attachments: undefined, response: undefined, status: undefined })).join('\n').length > MESSAGE_MAX)
const valid = computed(() => !!edit.value && validFeedback(props.run, edit.value) &&
  (kind.value !== 'file' || !!edit.value.path) && (kind.value !== 'task' || !!edit.value.task) &&
  (kind.value === 'entire' || !!edit.value.phase))
const image = computed(() => {
  const first = files.value.find(f => f.kind === 'image')
  if (first) return chatImage(first.path, props.run.projectPath)
})
function marker(d: FeedbackItem | null) {
  return d && d.x != null && d.y != null
    ? { left: d.x * 100 + '%', top: d.y * 100 + '%', width: (d.width ?? 0) * 100 + '%', height: (d.height ?? 0) * 100 + '%' }
    : undefined
}
const mark = computed(() => marker(edit.value))
function preview(item: FeedbackItem) {
  const image = item.attachments?.find(f => f.kind === 'image')
  if (!image) return
  const data = chatImage(image.path, props.run.projectPath)
  return data.status === 'ready' ? data.url : undefined
}

watch(edit, item => {
  kind.value = item?.path ? 'file' : item?.task ? 'task' : item?.phase ? 'phase' : 'entire'
  error.value = ''
})
watch(() => ui.dialog, () => { error.value = ''; dismiss.value = '' })
watch(() => files.value.find(f => f.kind === 'image')?.id, (id, prior) => {
  if (edit.value && prior && prior !== id) {
    clearMark()
    delete edit.value.evidence
  }
})
function clearMark() {
  const item = edit.value
  if (item) { delete item.x; delete item.y; delete item.width; delete item.height }
}
function moveMark(e: KeyboardEvent) {
  const d = edit.value
  if (!d || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)) return
  e.preventDefault()
  const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n))
  const dx = e.key === 'ArrowLeft' ? -0.02 : e.key === 'ArrowRight' ? 0.02 : 0
  const dy = e.key === 'ArrowUp' ? -0.02 : e.key === 'ArrowDown' ? 0.02 : 0
  d.x ??= 0.5
  d.y ??= 0.5
  if (e.shiftKey) {
    d.width = clamp((d.width ?? 0) + dx, 1 - d.x)
    d.height = clamp((d.height ?? 0) + dy, 1 - d.y)
  } else {
    d.x = clamp(d.x + dx, 1 - (d.width ?? 0))
    d.y = clamp(d.y + dy, 1 - (d.height ?? 0))
  }
}
function draw(e: PointerEvent) {
  const area = e.currentTarget as HTMLButtonElement
  const rect = area.getBoundingClientRect()
  const clamp = (x: number) => Math.min(1, Math.max(0, x))
  const point = (ev: PointerEvent) => ({ x: clamp((ev.clientX - rect.left) / rect.width), y: clamp((ev.clientY - rect.top) / rect.height) })
  const start = point(e)
  if (!edit.value) return
  clearMark()
  Object.assign(edit.value, start)
  area.setPointerCapture(e.pointerId)
  area.onpointermove = move => {
    if (!edit.value) return
    const end = point(move)
    Object.assign(edit.value, { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) })
  }
  area.onlostpointercapture = () => { area.onpointermove = null }
}
function scope(item: FeedbackItem) {
  const phase = props.run.phases.find(p => p.id === item.phase)
  const task = phase?.tasks?.find(x => x.id === item.task)
  return [phase?.title ?? t('runUI.entire'), task?.title, item.path, item.start && (item.start === item.end ? item.start : item.start + '–' + item.end), item.side && t('runUI.' + item.side), item.revision].filter(Boolean).join(' · ')
}
function outdated(item: FeedbackItem) {
  if (item.evidence) return ui.shots.find(s => s.id === item.evidence)?.stale ?? !ui.shots.some(s => s.id === item.evidence)
  if (!item.path || !item.revision) return false
  const phase = props.run.phases.find(p => p.id === item.phase)
  const changes = phase?.tasks?.find(x => x.id === item.task)?.changes ?? phase?.changes
  return !changes?.files.includes(item.path) || item.revision !== (item.side === 'before' ? changes.base : changes.current)
}
function changeScope(scope: typeof kind.value) {
  kind.value = scope
  const item = edit.value!
  item.phase = kind.value === 'entire' ? undefined : item.phase ?? props.phase ?? props.run.phases[0]?.id
  item.task = undefined
  if (kind.value !== 'file') delete item.path
}
function save() {
  if (!valid.value || !edit.value || busy.value || sending.value) return
  const index = ui.drafts.findIndex(x => x.id === edit.value!.id)
  if (index >= 0) ui.drafts.splice(index, 1, edit.value)
  else ui.drafts.push(edit.value)
  ui.editing = null
}
function close() { ui.dialog = ''; ui.editing = null; dismiss.value = '' }
function follow(item: FeedbackItem) {
  ui.message = { text: scope(item) + '\n' + item.text, files: [...(item.attachments ?? [])], task: item.task }
  ui.dialog = 'messages'
}
async function submit(item?: FeedbackItem) {
  if (busy.value || sending.value || !writable.value) return
  sending.value = true
  error.value = ''
  try {
    const drafts = ui.drafts
    const ok = item ? await orch.confirmFeedback(props.run.id, item.id, dismiss.value ? reason.value : undefined, dismiss.value ? reasonFiles.value : [])
      : await orch.sendReview(props.run.id, ui.drafts)
    if (!ok) { error.value = t('runUI.stale'); return }
    if (!item) drafts.splice(0)
    dismiss.value = ''
  } catch (e) { error.value = String(e) }
  finally { sending.value = false }
}
</script>

<template>
  <UiDialog :open="ui.dialog === 'review'" :title="t('runUI.review')" :width="600" :dismissible="!sending" @close="close">
    <div class="run-stack">
      <template v-if="edit">
        <div class="run-row">
          <OrchestratorSelect :model-value="kind" :options="scopes" :disabled="!!edit.start || !!edit.evidence || busy"
            :label="t('runUI.scope')" @update:model-value="changeScope" />
          <OrchestratorSelect v-if="kind !== 'entire'" v-model="edit.phase" class="run-grow" :disabled="!!edit.start || !!edit.evidence || busy"
            :label="t('runUI.phase')" :options="run.phases.map(p => ({ value: p.id, label: p.title }))" @update:model-value="edit.task = undefined" />
          <span class="run-muted">{{ t('runUI.priority') }}</span>
          <OrchestratorSelect v-model="edit.priority" :options="priorities" :label="t('runUI.priority')" />
        </div>
        <OrchestratorSelect v-if="kind === 'task'" v-model="edit.task" :disabled="!!edit.evidence || busy" :label="t('runUI.task')"
          :options="(selected?.tasks ?? []).map(task => ({ value: task.id, label: task.title }))" />
        <template v-if="kind === 'file'">
          <input v-model="edit.path" class="run-input" :disabled="!!edit.start || busy" :placeholder="t('runUI.file')" :aria-label="t('runUI.file')">
          <p v-if="edit.path && !safeScope(edit.path)" role="alert" class="run-error">{{ t('runUI.invalidPath') }}</p>
          <div v-if="edit.start" class="run-row">
            <code class="run-grow selectable">{{ edit.start }} · {{ edit.context }}</code>
            <label>{{ t('runUI.range') }} <input v-model.number="edit.end" type="number" class="run-input" :min="edit.start" max="9999999"></label>
          </div>
        </template>
        <template v-if="image?.status === 'ready'">
          <p class="run-muted">{{ t('runUI.annotate') }} {{ t('runUI.moveMark') }}</p>
          <button type="button" class="picture" :aria-label="t('runUI.pin')" @pointerdown="draw" :title="t('runUI.moveMark')" @keydown="moveMark">
            <img :src="image.url" :alt="files[0]?.name" draggable="false">
            <span v-if="mark" :style="mark" />
          </button>
          <button v-if="mark" type="button" class="run-link" @click="clearMark">{{ t('runUI.clear') }}</button>
        </template>
        <OrchestratorComposer :key="edit.id" v-model="edit.text" v-model:attachments="files" v-model:busy="busy" :run="run" :placeholder="t('runUI.add')" :maxlength="4000" :rows="4" @submit="save" />
        <p v-if="files.length" class="run-muted">{{ files.map(f => f.name).join(' · ') }}</p>
      </template>
      <template v-else>
        <div class="run-row">
          <strong class="run-grow">{{ t('runUI.drafts') }} · {{ ui.drafts.length }}</strong>
          <UiButton v-if="writable" size="sm" :disabled="ui.drafts.length >= 30 || sending || !!dismiss" @click="ui.feedback({ phase })"><Plus /> {{ t('runUI.add') }}</UiButton>
        </div>
        <article v-for="(item,i) in [...ui.drafts, ...submitted]" :key="item.id" class="run-stack run-section">
          <div class="run-row">
            <strong class="run-grow">{{ scope(item) }}</strong>
            <span class="run-muted">{{ t('runUI.' + item.priority) }}</span>
            <template v-if="i < ui.drafts.length">
              <UiIconButton :label="t('runUI.edit')" :disabled="sending || !!dismiss" @click="ui.feedback({ ...item, attachments: item.attachments?.slice() })"><Pencil /></UiIconButton>
              <UiIconButton :label="t('runUI.remove')" :disabled="sending" @click="ui.drafts.splice(i, 1)"><X /></UiIconButton>
            </template>
            <span v-else>{{ t('runUI.' + item.status) }}</span>
          </div>
          <code v-if="item.context" class="selectable">{{ item.context }}</code>
          <p class="run-note selectable">{{ item.text }}</p>
          <div v-if="item.x != null && item.y != null && preview(item)" class="picture">
            <img :src="preview(item)" :alt="scope(item)">
            <span :style="marker(item)" />
          </div>
          <ChatAttachmentList v-if="item.attachments?.length" :attachments="item.attachments" />
          <p v-if="item.attachments?.length" class="run-muted">{{ item.attachments.map(f => f.name).join(' · ') }}</p>
          <button v-if="outdated(item) && item.path && writable && !dismiss" type="button" class="run-link" @click="ui.reattach = item; close(); ui.go({ view: 'changes', phase: item.phase, task: item.task })">{{ t('runUI.reattach') }}</button>
          <span v-if="outdated(item)" class="run-warning">{{ t('runUI.outdated') }}</span>
          <p v-if="item.response" class="run-note selectable">{{ item.response }}</p>
          <ChatAttachmentList v-if="item.responseAttachments?.length" :attachments="item.responseAttachments" />
          <div v-if="dismiss === item.id" class="run-stack">
            <OrchestratorComposer v-model="reason" v-model:attachments="reasonFiles" v-model:busy="busy" :run="run" :disabled="sending" :maxlength="2000" :placeholder="t('runUI.dismiss')" />
            <div class="run-row">
              <UiButton size="sm" :disabled="!reason.trim() || busy || sending" @click="submit(item)">{{ t('runUI.dismiss') }}</UiButton>
              <UiButton size="sm" :disabled="sending" @click="dismiss = ''">{{ t('common.actions.cancel') }}</UiButton>
            </div>
          </div>
          <div v-else-if="writable && !dismiss" class="run-row">
            <template v-if="i >= ui.drafts.length">
              <UiButton v-if="item.status === 'addressed'" size="sm" :disabled="sending" @click="submit(item)">{{ t('runUI.verify') }}</UiButton>
              <UiButton v-if="item.status === 'addressed' || item.status === 'open'" size="sm" :disabled="sending" @click="reason = ''; reasonFiles = []; dismiss = item.id">{{ t('runUI.dismiss') }}</UiButton>
              <UiButton size="sm" variant="ghost" @click="ui.feedback({ phase: item.phase, task: item.task, context: item.text.slice(0, 320) })">{{ t('runUI.reply') }}</UiButton>
            </template>
            <UiButton v-if="run.status === 'done' || run.phases.find(p => p.id === item.phase)?.status === 'done'" size="sm" @click="follow(item)">{{ t('runUI.follow') }}</UiButton>
            <button v-if="item.phase" class="run-link" @click="close(); ui.go({ view: item.path ? 'changes' : 'results', phase: item.phase, task: item.task, path: item.path })">{{ t(item.path ? 'runUI.changes' : 'runUI.evidence') }}</button>
          </div>
        </article>
        <p v-if="ui.drafts.length" :class="tooLong ? 'run-error' : 'run-muted'">{{ t(tooLong ? 'runUI.tooLong' : 'runUI.leadHint') }}</p>
      </template>
      <p v-if="error" class="run-error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <UiButton variant="ghost" :disabled="sending" @click="edit ? ui.editing = null : close()">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton v-if="edit" variant="primary" :disabled="!valid || busy || !writable" @click="save">{{ t('runUI.saveNote') }}</UiButton>
      <UiButton v-else-if="writable" variant="primary" :loading="sending" :disabled="tooLong || !ui.drafts.length || !!dismiss" @click="submit()">{{ t('runUI.sendReview') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.picture { position: relative; align-self: center; max-width: 100%; touch-action: none; cursor: default; }
button.picture { cursor: crosshair; }
.picture img { display: block; max-width: 100%; max-height: 32vh; }
.picture span { position: absolute; border: 2px solid var(--accent); background: var(--accent-soft); min-width: 8px; min-height: 8px; }
</style>
