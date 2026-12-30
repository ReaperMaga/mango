<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { usePlanner } from '../context.ts'
import Icon from '../ui/Icon.vue'
import { canContain, nodeName, treeOf } from '../workspace.ts'
import NotesEditor from '../item/notes/NotesEditor.vue'
import PageTitle from '../workspace/PageTitle.vue'
import PlaceChoice from '../shell/PlaceChoice.vue'
import { contextFor, verifyContext, type AskTarget, type Context } from './target.ts'
import { databasesOn, draftIndex } from './document.ts'
import { instructions, parseDraft, type Draft } from './draft.ts'
import { plan, type Destination } from './plan.ts'
import { recording } from './recording.ts'
import TablePreview from './TablePreview.vue'
import EmbeddedDatabase from '../workspace/EmbeddedDatabase.vue'
import Sources from './Sources.vue'

const emit = defineEmits<{ active: [boolean] }>()
const { store, mango, go } = usePlanner()
const { Dialog, Button, Checkbox, Textarea, Input, Select } = mango.ui.components
const { ModelField } = mango.ai
const model = ref(mango.ai.defaultModel())
const visible = ref(false)
const reviewing = ref(false)
const saving = ref(false)
const loading = ref(false)
const error = ref('')
const request = shallowRef<AbortController>()
const source = shallowRef<Context>()
const draft = ref<Draft>()
const prompt = ref('')
const transcript = ref('')
const notes = ref('')
const attachments = ref<{ name: string; text: string }[]>([])
const includeSource = ref(true)
const includeNotes = ref(false)
const keepNotes = ref(false)
const audio = ref(false)
const raw = ref(false)
const folder = ref('')
const place = ref('local')
const mode = ref<Destination['mode']>('create')
const confirmClose = ref(false)
/** Each reply gets an editor of its own. */
const drafts = ref(0)
const sheet = ref<HTMLElement>()
const text = ref<{ edit(): void }>()
/** The draft is a page, and looks like it. */
const onPage = computed(() => reviewing.value && !confirmClose.value && draft.value?.body !== undefined)
function fail(e: unknown) {
  if (e instanceof Error && e.name === 'AbortError') return
  error.value = e instanceof Error ? e.message : String(e)
  visible.value = true
}

const { active, pending, paused, dictating, microphone, desktop, elapsed, start, control, dispose } = recording(
  mango.voice,
  (text,short) => {
    if (short) prompt.value = [prompt.value,text].filter(Boolean).join(' ')
    else transcript.value = [transcript.value,text].filter(Boolean).join('\n')
  }, fail,
)
watch(active, value => emit('active',value))
const locked = computed(() => saving.value || loading.value || pending.value || !!request.value)
const target = computed(() => source.value?.target)
const editable = computed(() => target.value?.kind === 'page' || !!target.value?.itemId)
const database = computed(() => target.value?.kind === 'database' && !target.value.itemId)
const canAssign = computed(() => database.value && source.value?.collection?.properties.some(p => p.type === 'person'))
async function includePeople(value: boolean) {
  if (!source.value || locked.value) return
  loading.value = true
  try {
    source.value = await contextFor(store,source.value.target,value)
    draft.value = undefined
    error.value = ''
  } catch (e) { fail(e) }
  finally { loading.value = false }
}
const contextLabel = computed(() => {
  const c = source.value
  if (!c?.collection) return ''
  const name = c.target.itemId ? c.document?.title : nodeName(c.collection)
  if (database.value) return name + ' · ' + c.rows.length + (c.target.rowIds?.length ? ' selected' : '') + (c.rows.length === 1 ? ' row' : ' rows') + ' and schema'
  if (c.target.kind === 'folder') return name + ' · titles only'
  return name + (c.target.selection?.text ? ' · selection only' : ' · page text')
})
const destinations = computed(() => {
  const tree = treeOf(store.workspace.value)
  return [{ value: '', label: 'Workspace' }, ...store.workspace.value.filter(canContain)
    .map(c => ({ value: c.id, label: tree.path(c.id).map(nodeName).join(' / '), aside: store.places.value.find(p => p.id === store.placeOf(c.id))?.label }))]
})
const selection = computed(() => target.value?.selection)
const modes = computed(() => [
  { value: 'create', label: 'Create in…' },
  ...(editable.value && !raw.value ? [{ value:'append', label:'Append to page' }] : []),
  ...(selection.value && !raw.value ? [{ value:'insert', label:selection.value.text ? 'Insert after selection' : 'Insert at cursor' }] : []),
  ...(selection.value?.text && !raw.value ? [{ value:'replace', label:'Replace selection' }] : []),
])
const examples = computed(() => audio.value ? [
  'Summarize decisions and open questions. Create a linked table of follow-up tasks.',
  'Turn this recording into a design document with goals, constraints and next steps.',
] : database.value ? [
  'Create a board grouped by development status.',
  'Summarize these rows and flag missing information.',
  'Suggest three new rows that fit the current columns.',
] : editable.value ? [
  'Rewrite this more clearly, preserving the facts.',
  'Extract action items as a checklist.',
] : [
  'Draft a project brief and a linked milestone database.',
  'Create a reading list database with status, genre and rating.',
])
const hasSelectedChange = computed(() => {
  const change = draft.value?.changes
  if (change) return change.views.some(v => v.include) || change.columns.some(c => c.include) || change.rows.some(r => r.include)
  const { body, tables } = draft.value ?? { tables: [] }
  const placed = body === undefined ? undefined : databasesOn(body)
  return !!body?.replace(/^\[.*\]\(planner:database\/draft-\d+\)$/gm, '').trim() || tables.some((t, i) => t.include && (!placed || placed.has(i))) ||
    ((raw.value || includeSource.value) && !!sourceText.value)
})
const sourceText = computed(() => [transcript.value.trim(), keepNotes.value ? notes.value.trim() : ''].filter(Boolean).join('\n\n'))
const title = computed(() => reviewing.value ? raw.value ? 'Save transcript' : 'AI preview'
  : audio.value ? 'Transcribe audio' : target.value?.kind === 'new' ? 'Create with AI' : 'Ask AI')

let version = 0
async function open(input: AskTarget) {
  if (active.value || pending.value || visible.value) { visible.value = true; return }
  const id = ++version
  visible.value = loading.value = true
  source.value = undefined
  draft.value = undefined
  reviewing.value = confirmClose.value = raw.value = keepNotes.value = includeNotes.value = false
  includeSource.value = true
  error.value = notes.value = transcript.value = ''
  prompt.value = input.prompt ?? ''
  audio.value = input.kind === 'capture'
  attachments.value = []
  desktop.value = false
  microphone.value = true
  place.value = store.newPlace.value
  folder.value = input.folderId ?? (input.kind === 'folder' ? input.collectionId : store.collection(input.collectionId)?.workspace?.parentId) ?? ''
  try {
    const snapshot = await contextFor(store,input)
    if (id === version) source.value = snapshot
  } catch (e) { if (id === version) fail(e) }
  finally { if (id === version) loading.value = false }
}
defineExpose({ open })

function close() {
  if (active.value || locked.value) return
  if (prompt.value.trim() || transcript.value || notes.value || draft.value || attachments.value.length) confirmClose.value = true
  else dismiss()
}
function dismiss() {
  visible.value = false
  confirmClose.value = false
  request.value?.abort()
  dispose()
}
function edit() {
  error.value = ''
  reviewing.value = false
}
function review(result: Draft, plain = false) {
  raw.value = plain
  draft.value = result
  drafts.value++
  reviewing.value = true
  mode.value = plain || !editable.value ? 'create' : selection.value ? 'insert' : 'append'
  error.value = ''
  // The arrow keys scroll it.
  void nextTick(() => sheet.value?.focus())
}
async function generate() {
  if (!source.value || !prompt.value.trim() || locked.value || active.value) return
  const run = new AbortController()
  request.value = run
  error.value = ''
  try {
    await verifyContext(store,source.value)
    run.signal.throwIfAborted()
    const question = instructions(source.value,prompt.value,transcript.value,includeNotes.value ? notes.value : '',attachments.value)
    const response = await mango.ai.ask({ ...model.value, prompt: question, signal: run.signal })
    if (!run.signal.aborted) review(parseDraft(response,source.value))
  } catch (e) { if (!run.signal.aborted) fail(e) }
  finally { request.value = undefined }
}
async function apply() {
  if (!source.value || !draft.value || saving.value || request.value) return
  saving.value = true
  error.value = ''
  try {
    if (!raw.value) await verifyContext(store,source.value)
    const result = plan(store,source.value,draft.value,{
      mode: mode.value, folderId: mode.value === 'create' && !draft.value.changes ? folder.value : undefined,
      place: place.value, source: raw.value || includeSource.value ? sourceText.value : undefined,
    })
    const ok = await store.applyPlan(result.ops,raw.value ? 'save transcript' : 'apply AI draft',result.place)
    if (!ok) throw Error('Could not save this draft. Check that the destination is writable.')
    dismiss()
    go({ collectionId:result.id, ...('viewId' in result && result.viewId ? {viewId:result.viewId} : {}), itemId:mode.value === 'create' ? undefined : target.value?.itemId })
  } catch (e) { fail(e) }
  finally { saving.value = false }
}
onBeforeUnmount(() => { version++; request.value?.abort(); dispose() })
</script>

<template>
  <Dialog :open="visible" :width="onPage ? 864 : reviewing ? 740 : 608" :height="onPage ? 900 : undefined" :flush="onPage" :title="title"
    :dismissible="!active && !locked && !confirmClose" @close="close">
    <template v-if="confirmClose">
      <span>Discard your request, draft and any unsaved transcript or notes?</span>
    </template>
    <div v-else-if="onPage && draft" class="review">
      <div class="place">
        <div class="row">
          <span v-if="modes.length === 1" class="lead">Create in</span>
          <Select v-else v-model="mode" :options="modes" label="Apply to" />
          <Select v-if="mode === 'create'" v-model="folder" :options="destinations" label="Create in" search />
          <span v-else-if="source?.collection" class="where m-cut">{{ source.target.itemId ? source.document?.title : nodeName(source.collection) }}</span>
        </div>
        <PlaceChoice v-if="!folder && mode === 'create'" v-model="place" />
        <details v-if="mode === 'replace'">
          <summary>Text to replace</summary>
          <div class="copy">{{ selection?.text }}</div>
        </details>
        <p v-if="draft.note" class="said">{{ draft.note }}</p>
      </div>
      <div ref="sheet" class="preview pl-page__scroll" tabindex="-1" role="group" aria-label="Page preview">
        <div class="paper">
          <PageTitle v-if="mode === 'create'" v-model="draft.title" @enter="text?.edit()" />
          <NotesEditor :key="drafts" ref="text" class="text" data-own-escape :body="draft.body ?? ''" :readonly="locked"
            @change="draft.body = $event" @leave="sheet?.focus()">
            <template #database="{ id }">
              <TablePreview v-if="draft.tables[draftIndex(id)]" :table="draft.tables[draftIndex(id)]!" placed @leave="sheet?.focus()" />
              <EmbeddedDatabase v-else :id="id" readonly />
            </template>
          </NotesEditor>
          <div v-if="transcript || notes" class="extras">
            <Checkbox v-if="transcript" v-model="includeSource" label="Keep source transcript on the page" />
            <Checkbox v-if="notes && includeSource" v-model="keepNotes" label="Include personal notes on the page" />
            <details v-if="includeSource && sourceText">
              <summary>Transcript</summary><div class="copy">{{ sourceText }}</div>
            </details>
          </div>
        </div>
      </div>
    </div>
    <template v-else-if="reviewing && draft && source">
      <span v-if="draft.note" class="said">{{ draft.note }}</span>
      <template v-if="draft.changes">
        <TablePreview :table="draft.changes" :current="source" />
      </template>
      <template v-else>
        <div class="row">
          <Select v-if="modes.length > 1" v-model="mode" :options="modes" label="Apply to" />
          <Select v-if="mode === 'create'" v-model="folder" :options="destinations" label="Create in" search />
          <span v-else class="hint">{{ contextLabel }}</span>
        </div>
        <PlaceChoice v-if="!folder && mode === 'create'" v-model="place" />
        <Input v-if="mode === 'create' && (raw || (includeSource && sourceText))"
          v-model="draft.title" aria-label="Page title" />
        <details v-if="mode === 'replace'" open>
          <summary>Text to replace</summary>
          <div class="copy">{{ selection?.text }}</div>
        </details>
        <TablePreview v-for="(table,i) in draft.tables" :key="i" :table="table" />
        <Checkbox v-if="!raw && transcript" v-model="includeSource" label="Keep source transcript on the page" />
        <Checkbox v-if="notes && (raw || includeSource)" v-model="keepNotes" label="Include personal notes on the page" />
        <details v-if="(raw || includeSource) && sourceText" :open="raw">
          <summary>Transcript</summary><div class="copy">{{ sourceText }}</div>
        </details>
      </template>
    </template>
    <template v-else>
      <details v-if="contextLabel">
        <summary>{{ contextLabel }}</summary>
        <div class="copy">{{ JSON.stringify(source?.data,null,2) }}</div>
      </details>
      <Checkbox v-if="canAssign" :model-value="!!source?.people" label="Include available assignees"
        hint="Share names from this database with the model to assign tasks." :disabled="locked || active" @update:model-value="includePeople" />
      <div v-if="audio && !active" class="row">
        <Checkbox v-model="microphone" label="Microphone" :disabled="locked" />
        <Checkbox v-model="desktop" label="Desktop audio" :disabled="locked" />
        <Button class="end" :disabled="locked || !(microphone || desktop)" @click="error = ''; start(false)">
          <Icon name="audio-lines" />{{ transcript ? 'Continue recording' : 'Start recording' }}
        </Button>
      </div>
      <div v-if="active" class="row">
        <Icon class="live" name="audio-lines" />
        <span>{{ paused ? 'Paused' : dictating ? 'Dictating' : 'Listening' }} · {{ elapsed }}</span>
        <Button class="end" :disabled="pending" @click="control(false)">
          <Icon :name="paused ? 'play' : 'pause'" />{{ paused ? 'Resume' : 'Pause' }}
        </Button>
        <Button :disabled="pending" @click="control(true)"><Icon name="square" />Stop</Button>
      </div>
      <template v-if="audio">
        <Textarea v-model="transcript" aria-label="Transcript" placeholder="Record or paste a transcript…" :rows="5" :grow="10" :disabled="locked" />
        <Textarea v-model="notes" aria-label="Personal notes" placeholder="Personal notes" :rows="2" :grow="5" :disabled="locked" />
        <Checkbox v-if="notes" v-model="includeNotes" label="Send personal notes to the model" :disabled="locked" />
      </template>
      <Textarea v-model="prompt" aria-label="Instructions for AI" placeholder="Describe a document, database or change…"
        :rows="audio ? 2 : 4" :grow="8" :disabled="locked" @keydown.ctrl.enter.prevent="generate" @keydown.meta.enter.prevent="generate" />
      <div v-if="!active" class="row">
        <Button size="sm" variant="ghost" :disabled="locked" @click="error = ''; start(true)"><Icon name="mic" />Dictate</Button>
        <Button size="sm" variant="ghost" :disabled="locked" @click="audio = !audio">
          <Icon :name="audio ? 'chevron-up' : 'audio-lines'" />{{ audio ? 'Hide audio' : transcript || notes ? 'Show audio' : 'Transcribe audio' }}
        </Button>
        <ModelField v-model="model" class="end" :disabled="locked" />
      </div>
      <span v-if="!audio && (transcript || (notes && includeNotes))" class="hint">
        Included with your request · {{ transcript.length }} transcript characters{{ includeNotes && notes ? ' and personal notes' : '' }}
      </span>
      <Sources v-if="!active && !request" v-model="attachments" />
      <div v-if="!prompt && !active && !locked" class="examples">
        <button v-for="idea in examples" :key="idea" class="m-row" @click="prompt = idea">
          <Icon name="corner-down-right" />{{ idea }}
        </button>
      </div>
      <span v-if="mango.platform === 'browser'" class="hint">This preview simulates recording and AI replies. It uses no devices or agent quota.</span>
      <span v-else class="hint">{{ active ? 'Transcription runs locally. Stop to review the text.' :
        'Preview sends your request and included text to the selected model and uses agent quota.' }}</span>
    </template>
    <template #note>
      <span v-if="error && !confirmClose" role="alert">{{ error }}</span>
      <Button v-else-if="reviewing && !raw && !confirmClose" variant="ghost" :disabled="locked" @click="edit">
        <Icon name="arrow-left" />Edit prompt
      </Button>
    </template>
    <template #footer>
      <template v-if="confirmClose">
        <Button @click="confirmClose = false">Keep editing</Button>
        <Button variant="danger" @click="dismiss">Discard</Button>
      </template>
      <Button v-else-if="request" @click="request.abort()">Cancel generation</Button>
      <Button v-else-if="active" :disabled="pending" @click="visible = false">Hide recording</Button>
      <template v-else-if="reviewing">
        <Button v-if="raw || error" :disabled="locked" @click="edit">Back</Button>
        <Button v-if="!raw" :disabled="locked" @click="generate"><Icon name="refresh-cw" />Regenerate</Button>
        <Button variant="primary" :loading="saving" :disabled="!hasSelectedChange" @click="apply">{{ draft?.changes ? 'Apply selected' : mode === 'create' ? 'Create' : mode === 'replace' ? 'Replace selection' : 'Insert' }}</Button>
      </template>
      <template v-else>
        <Button v-if="transcript.trim()" :disabled="locked || !source"
          @click="review({ title:'Transcript · ' + new Date().toLocaleDateString(), tables:[] }, true)">Save without AI</Button>
        <Button v-if="draft" :disabled="locked" @click="reviewing = true">View draft</Button>
        <Button variant="primary" :disabled="locked || !source || !prompt.trim()" @click="generate"><Icon name="sparkles" />Preview</Button>
      </template>
    </template>
  </Dialog>
</template>

<style scoped>
.row { display: flex; align-items: center; gap: 8px; }
.row > .m-box { min-width: 0; flex: 1; }
.end { margin-left: auto; }
.hint, summary { color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); overflow-wrap: anywhere; }
summary { cursor: pointer; }
.copy { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 180px; overflow: auto; user-select: text; margin-top: 8px; }
.said { margin: 0; color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; }
.lead { flex: none; }
.where { flex: none; max-width: 50%; }
/* The page as it will stand in the workspace, on the same ground. */
.review { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.place { display: grid; gap: 12px; padding: 12px 23px; border-bottom: 1px solid var(--line-soft); }
.place > * { min-width: 0; }
.preview { flex: 1; min-height: 0; overflow: auto; background: var(--bg-canvas); container: paper / inline-size; }
.preview:focus-visible { outline: none; }
.paper { width: min(100%, var(--col)); margin: 0 auto; padding: 32px 24px 48px; }
.text { margin: 12px -8px 0; }
.extras { display: grid; gap: 8px; margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--line-soft); }
@container paper (max-width: 640px) { .paper { padding-top: 16px; } }
.live, [role=alert] { color: var(--ripe-error-fg); }
[role=alert] { max-height: 80px; overflow: auto; overflow-wrap: anywhere; }
.examples { border-top: 1px solid var(--line-soft); padding-top: 8px; }
.examples button { width: 100%; text-align: left; white-space: normal; }
</style>
