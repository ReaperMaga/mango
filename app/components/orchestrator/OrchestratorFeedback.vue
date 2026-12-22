<script setup lang="ts">
import { Pencil, Plus, X } from 'lucide-vue-next'
import type { FeedbackItem } from '~/types/orchestration'
import type { Attachment } from '~/types/chat'
import type { RunData } from '~/composables/runWorkspace'
import { useOrchestrator } from '~/stores/orchestrator'
import { validFeedback } from '~/utils/runDecisions'
import { safeScope } from '~/utils/runTasks'
import { MAX_ATTACHMENTS } from '~/utils/attachments'
import { MESSAGE_MAX } from '~/utils/orchestration'
import { chatImage } from '~/utils/chatImages'
import { graphTitle } from '~/utils/runGraph'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/** The person's notes on a run: written one by one (on a phase, a task, a line or a place in a picture), sent to the lead together. */
const props = defineProps<{ data: RunData }>()
const { t, phaseName } = useOrchestratorWords()
const orch = useOrchestrator()
const run = computed(() => props.data.run)
const ui = runView(run.value)
const id = useId()
const edit = computed(() => ui.editing)
const writable = computed(() => canFeedback(run.value))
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
const text = computed({ get: () => edit.value?.text ?? '', set: v => { if (edit.value) edit.value.text = v } })
const selected = computed(() => run.value.phases.find(p => p.id === edit.value?.phase))
const submitted = computed(() => (run.value.batches ?? []).flatMap(b => b.items).reverse())
const tooLong = computed(() => ui.drafts.flatMap(i => i.attachments ?? []).length > MAX_ATTACHMENTS ||
  ui.drafts.map(i => JSON.stringify({ ...i, attachments: undefined, response: undefined, status: undefined })).join('\n').length > MESSAGE_MAX)
const valid = computed(() => !!edit.value && validFeedback(run.value, edit.value) &&
  (kind.value !== 'file' || !!edit.value.path) && (kind.value !== 'task' || !!edit.value.task) &&
  (kind.value === 'entire' || !!edit.value.phase))
const pinned = computed(() => !!edit.value?.start || !!edit.value?.evidence || busy.value)

/* ---------- a place in a picture ---------- */
const image = computed(() => {
  const first = files.value.find(f => f.kind === 'image')
  const state = first && chatImage(first.path, run.value.projectPath)
  return state?.status === 'ready' ? { url: state.url, name: first!.name } : null
})
const marker = (d: FeedbackItem | null) => d && d.x != null && d.y != null
  ? { left: d.x * 100 + '%', top: d.y * 100 + '%', width: (d.width ?? 0) * 100 + '%', height: (d.height ?? 0) * 100 + '%' } : undefined
const mark = computed(() => marker(edit.value))
function preview(item: FeedbackItem) {
  const image = item.attachments?.find(f => f.kind === 'image')
  if (!image) return
  const data = chatImage(image.path, run.value.projectPath)
  return data.status === 'ready' ? data.url : undefined
}
watch(edit, item => {
  kind.value = item?.path ? 'file' : item?.task ? 'task' : item?.phase ? 'phase' : 'entire'
  error.value = ''
}, { immediate: true })
watch(() => ui.dialog, () => { error.value = ''; dismiss.value = '' })
watch(() => files.value.find(f => f.kind === 'image')?.id, (now, prior) => {
  if (edit.value && prior && prior !== now) { clearMark(); delete edit.value.evidence }
})
function clearMark() {
  const item = edit.value
  if (item) { delete item.x; delete item.y; delete item.width; delete item.height }
}
const clamp = (n: number, max = 1) => Math.min(max, Math.max(0, n))
function moveMark(e: KeyboardEvent) {
  const d = edit.value
  if (!d || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)) return
  e.preventDefault()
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

/* ---------- the notes ---------- */
function scope(item: FeedbackItem) {
  const phase = run.value.phases.find(p => p.id === item.phase)
  const task = phase?.tasks?.find(x => x.id === item.task)
  return [phase ? phaseName(phase) : t('runUI.entire'), graphTitle(task?.title), item.path, item.start && (item.start === item.end ? item.start : item.start + '–' + item.end), item.side && t('runUI.' + item.side), item.revision].filter(Boolean).join(' · ')
}
function outdated(item: FeedbackItem) {
  if (item.evidence) return props.data.shots.find(s => s.id === item.evidence)?.stale ?? !props.data.shots.some(s => s.id === item.evidence)
  if (!item.path || !item.revision) return false
  const phase = run.value.phases.find(p => p.id === item.phase)
  const changes = phase?.tasks?.find(x => x.id === item.task)?.changes ?? phase?.changes
  return !changes?.files.includes(item.path) || item.revision !== (item.side === 'before' ? changes.base : changes.current)
}
function changeScope(value: typeof kind.value) {
  kind.value = value
  const item = edit.value!
  item.phase = value === 'entire' ? undefined : item.phase ?? run.value.phases[0]?.id
  item.task = undefined
  if (value !== 'file') delete item.path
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
  close()
  writeTo(run.value, { to: '', text: scope(item) + '\n' + item.text, files: [...(item.attachments ?? [])], about: item.task ?? '' })
  showRun(run.value)
}
function show(item: FeedbackItem) {
  close()
  if (item.path) openChanges(run.value, { phase: item.phase, task: item.task, path: item.path })
  else if (item.task) selectTask(run.value, props.data.steps, item.task)
  else selectPhase(run.value, item.phase!)
}
function reattach(item: FeedbackItem) {
  ui.reattach = item
  close()
  openChanges(run.value, { phase: item.phase, task: item.task })
}
async function submit(item?: FeedbackItem) {
  if (busy.value || sending.value || !writable.value) return
  sending.value = true
  error.value = ''
  try {
    const drafts = ui.drafts
    const ok = item ? await orch.confirmFeedback(run.value.id, item.id, dismiss.value ? reason.value : undefined, dismiss.value ? reasonFiles.value : [])
      : await orch.sendReview(run.value.id, ui.drafts)
    if (!ok) { error.value = t('runUI.stale'); return }
    if (!item) drafts.splice(0)
    dismiss.value = ''
  } catch (e) { error.value = String(e) } finally { sending.value = false }
}
</script>

<template>
  <UiDialog :open="ui.dialog === 'review'" :title="t(edit ? 'teamUI.side.comment' : 'runUI.review')" :width="600" :dismissible="!sending" @close="close">
    <template v-if="edit">
      <div class="fb__two">
        <UiField :label="t('teamUI.side.about')"><UiSelect :model-value="kind" :options="scopes" :disabled="pinned" :label="t('teamUI.side.about')" @update:model-value="changeScope" /></UiField>
        <UiField :label="t('runUI.priority')"><UiSegmented v-model="edit.priority" :options="priorities" :label="t('runUI.priority')" /></UiField>
        <UiField v-if="kind !== 'entire'" :label="t('runUI.phase')"><UiSelect v-model="edit.phase" :disabled="pinned" :label="t('runUI.phase')" :options="run.phases.map(p => ({ value: p.id, label: phaseName(p) }))" @update:model-value="edit.task = undefined" /></UiField>
        <UiField v-if="kind === 'task'" :label="t('runUI.task')"><UiSelect v-model="edit.task" :disabled="!!edit.evidence || busy" :label="t('runUI.task')" :options="(selected?.tasks ?? []).map(x => ({ value: x.id, label: x.title }))" /></UiField>
      </div>
      <template v-if="kind === 'file'">
        <UiField :label="t('runUI.file')" :for="id + 'f'" :error="edit.path && !safeScope(edit.path) ? t('runUI.invalidPath') : undefined"><UiInput :id="id + 'f'" v-model="edit.path" mono :disabled="!!edit.start || busy" /></UiField>
        <div v-if="edit.start" class="fb__line">
          <code class="m-code m-code--in selectable">{{ edit.start }} {{ edit.context }}</code>
          <UiField :label="t('runUI.range')" :for="id + 'r'"><UiInput :id="id + 'r'" :model-value="edit.end" type="number" :min="edit.start" max="9999999" @update:model-value="v => { edit!.end = Number(v) }" /></UiField>
        </div>
      </template>
      <template v-if="image">
        <button type="button" class="fb__pic" :aria-label="t('runUI.pin')" :title="t('runUI.moveMark')" @pointerdown="draw" @keydown="moveMark">
          <img :src="image.url" :alt="image.name" draggable="false"><span v-if="mark" :style="mark" />
        </button>
        <p class="m-small m-quiet">{{ t('runUI.annotate') }} <button v-if="mark" type="button" class="fb__link" @click="clearMark">{{ t('runUI.clear') }}</button></p>
      </template>
      <OrchestratorComposer :key="edit.id" v-model="text" v-model:attachments="files" v-model:busy="busy" :run="run" :placeholder="t('teamUI.side.what')" :maxlength="4000" :rows="4" @submit="save" />
    </template>
    <div v-else class="fb">
      <p v-if="!ui.drafts.length && !submitted.length" class="m-second">{{ t('teamUI.side.noNotes') }}</p>
      <article v-for="(item, i) in [...ui.drafts, ...submitted]" :key="item.id">
        <div class="fb__h">
          <span class="m-name m-grow">{{ scope(item) }}</span>
          <span class="m-small" :class="outdated(item) ? 'is-wait' : 'm-quiet'">{{ [t('runUI.' + item.priority), i < ui.drafts.length ? t('teamUI.side.notSent') : t('runUI.' + item.status), outdated(item) ? t('runUI.outdated') : ''].filter(Boolean).join(' · ') }}</span>
          <template v-if="i < ui.drafts.length">
            <UiIconButton :label="t('runUI.edit')" :disabled="sending || !!dismiss" @click="ui.editing = { ...item, attachments: item.attachments?.slice() }"><Pencil /></UiIconButton>
            <UiIconButton :label="t('runUI.remove')" :disabled="sending" @click="ui.drafts.splice(i, 1)"><X /></UiIconButton>
          </template>
        </div>
        <code v-if="item.context" class="m-code m-code--in selectable">{{ item.context }}</code>
        <p class="fb__t selectable">{{ item.text }}</p>
        <div v-if="item.x != null && item.y != null && preview(item)" class="fb__pic is-still"><img :src="preview(item)" :alt="scope(item)"><span :style="marker(item)" /></div>
        <ChatAttachmentList v-if="item.attachments?.length" :attachments="item.attachments" />
        <p v-if="item.response" class="fb__t m-second selectable">{{ item.response }}</p>
        <ChatAttachmentList v-if="item.responseAttachments?.length" :attachments="item.responseAttachments" />
        <template v-if="dismiss === item.id">
          <OrchestratorComposer v-model="reason" v-model:attachments="reasonFiles" v-model:busy="busy" :run="run" :disabled="sending" :maxlength="2000" :placeholder="t('runUI.dismiss')" />
          <div class="m-acts">
            <UiButton size="sm" :disabled="!reason.trim() || busy || sending" @click="submit(item)">{{ t('runUI.dismiss') }}</UiButton>
            <UiButton size="sm" variant="ghost" :disabled="sending" @click="dismiss = ''">{{ t('common.actions.cancel') }}</UiButton>
          </div>
        </template>
        <div v-else class="m-acts fb__a">
          <template v-if="writable && !dismiss">
            <template v-if="i >= ui.drafts.length">
              <UiButton v-if="item.status === 'addressed'" size="sm" :disabled="sending" @click="submit(item)">{{ t('runUI.verify') }}</UiButton>
              <UiButton v-if="item.status === 'addressed' || item.status === 'open'" size="sm" :disabled="sending" @click="reason = ''; reasonFiles = []; dismiss = item.id">{{ t('runUI.dismiss') }}</UiButton>
              <UiButton size="sm" variant="ghost" @click="feedback(run, { phase: item.phase, task: item.task, context: item.text.slice(0, 320) })">{{ t('runUI.reply') }}</UiButton>
            </template>
            <UiButton v-if="run.status === 'done' || run.phases.find(p => p.id === item.phase)?.status === 'done'" size="sm" variant="ghost" @click="follow(item)">{{ t('runUI.follow') }}</UiButton>
            <UiButton v-if="outdated(item) && item.path" size="sm" variant="ghost" @click="reattach(item)">{{ t('runUI.reattach') }}</UiButton>
          </template>
          <UiButton v-if="item.phase" size="sm" variant="ghost" @click="show(item)">{{ t(item.path ? 'runUI.changes' : 'runUI.evidence') }}</UiButton>
        </div>
      </article>
    </div>
    <p v-if="error || tooLong" class="is-fail" role="alert">{{ error || t('runUI.tooLong') }}</p>
    <template v-if="!edit && ui.drafts.length && !tooLong" #note>{{ t('runUI.leadHint') }}</template>
    <template #footer>
      <UiButton v-if="!edit && writable" variant="ghost" :disabled="ui.drafts.length >= 30 || sending || !!dismiss" @click="feedback(run, {})"><Plus /> {{ t('runUI.add') }}</UiButton>
      <UiButton v-if="edit" variant="ghost" @click="ui.editing = null">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton v-if="edit" variant="primary" :disabled="!valid || busy || !writable" @click="save">{{ t('runUI.saveNote') }}</UiButton>
      <UiButton v-else-if="writable" variant="primary" :loading="sending" :disabled="tooLong || !ui.drafts.length || !!dismiss" @click="submit()">{{ t('runUI.sendReview') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.fb article { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 12px 0; }
.fb article:first-child { padding-top: 0; }
.fb article + article { border-top: 1px solid var(--line-soft); }
.fb__two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.fb__line { display: grid; grid-template-columns: minmax(0, 1fr) 120px; gap: 16px; align-items: end; }
.fb__h { display: flex; align-items: center; gap: 4px; min-height: var(--h-row); overflow-wrap: anywhere; }
.fb__h > .m-small { margin-right: 4px; white-space: nowrap; }
.fb__t { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.fb__a { flex-wrap: wrap; }
.fb__link { color: var(--fg); text-decoration: underline; text-underline-offset: 3px; }
.fb__pic { position: relative; justify-self: start; max-width: 100%; border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; touch-action: none; cursor: crosshair; }
.fb__pic.is-still { cursor: default; }
.fb__pic img { display: block; max-width: 100%; max-height: 40vh; }
.fb__pic span { position: absolute; min-width: 8px; min-height: 8px; border: 2px solid var(--accent); border-radius: 3px; }
</style>
