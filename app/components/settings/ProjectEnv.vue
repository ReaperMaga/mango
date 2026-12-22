<script setup lang="ts">
import { MoreHorizontal } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { useWorkspace } from '~/stores/workspace'
import { envNameProblem, useProjectEnv } from '~/stores/projectEnv'
import { parseEnv } from '~/utils/dotenv'
import { isMod, modLabel } from '~/composables/useShortcuts'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import ProjectEnvFields from './ProjectEnvFields.vue'

/**
 * Settings > Projects > a project > Environment variables: the .env-style files at the project's root
 * (a remote project's too; the backend reaches into its environment), as one group: the file shown and
 * what to do with it, then its variables (or its raw text). Both views edit the same
 * draft, which stays in memory (`stores/projectEnv.ts`) until it is saved, so moving to another file,
 * page or project keeps it. Revert and Save sit at the group's heading while there are changes.
 */
const props = defineProps<{
  /** The project's folder (an `env://` path for a remote project). */
  root: string
  /** The project's name, for the description. */
  name: string
}>()
const { t } = useI18n()
const ws = useWorkspace()
const env = useProjectEnv()

const mod = ref('Ctrl')
onMounted(() => { mod.value = modLabel() })

const root = computed<string | null>(() => props.root)
const files = computed(() => (root.value ? env.files[root.value] ?? [] : []))
const listing = computed(() => !!root.value && !!env.listing[root.value])
const listError = computed(() => (root.value ? env.listError[root.value] ?? null : null))
const selected = computed(() => (root.value ? env.selected[root.value] ?? null : null))
const current = computed(() => files.value.find(f => f.name === selected.value) ?? null)
const doc = computed(() => (root.value && selected.value ? env.doc(root.value, selected.value) : null))
const dirty = computed(() => !!doc.value && doc.value.text !== doc.value.saved)
const isDirty = (name: string) => !!root.value && env.isDirty(root.value, name)

/**
 * "Show values", for both modes. Kept in this component only, never persisted: leaving the
 * section unmounts it, and switching project (the watch on `root`) hides the values again.
 */
const revealed = ref(false)
const rawEl = ref<{ focus: () => void } | null>(null)
function showToEdit() {
  revealed.value = true
  void nextTick(() => rawEl.value?.focus())
}

function pick(name: string) {
  if (!root.value || name === selected.value) return
  resetTransient()
  env.select(root.value, name)
}

async function refresh() {
  const r = root.value
  if (!r) return
  await env.list(r)
  const s = env.selected[r]
  if (s) await env.read(r, s)
}

/** The files as the row's select has them; one with changes says so. */
const fileOptions = computed(() => files.value.map(f => ({ value: f.name, label: f.name, aside: isDirty(f.name) ? t('settings.env.unsavedShort') : undefined })))
const fileEl = ref<{ $el: HTMLElement } | null>(null)
const focusFile = () => void nextTick(() => fileEl.value?.$el.querySelector<HTMLElement>('button.m-box')?.focus())

/* ---------- fields or raw ---------- */

function toggleRaw() {
  ws.setEnvEditMode(ws.envEditMode === 'raw' ? 'fields' : 'raw')
}
const invalid = ref(0)
watch(() => ws.envEditMode, (m) => { if (m === 'raw') invalid.value = 0 })

const rawText = computed({
  get: () => doc.value?.text ?? '',
  /* A textarea hands back bare \n line breaks; keep the file's own CRLF. */
  set: (text: string) => setText(doc.value?.saved.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text),
})
function setText(text: string) {
  if (root.value && selected.value) env.setText(root.value, selected.value, text)
}

/* ---------- save, revert, conflicts ---------- */

/* A conflict is answered in its own prompt; a plain Save would only stop again. */
const canSave = computed(() => dirty.value && !doc.value?.saving && !doc.value?.conflict && invalid.value === 0)
const saveTitle = computed(() =>
  doc.value?.conflict ? t('settings.env.saveConflict')
    : invalid.value ? t('settings.env.saveInvalid') : t('settings.env.saveShortcut', { shortcut: `${mod.value}+S` }))

async function save(force = false) {
  if (!root.value || !selected.value) return
  if (!force && !canSave.value) return
  await env.save(root.value, selected.value, force)
}
function revert() {
  if (root.value && selected.value) env.revert(root.value, selected.value)
}
async function reloadFromDisk() {
  if (root.value && selected.value) await env.read(root.value, selected.value, true)
}

/**
 * The version on disk against the draft, by variable name only (values stay off screen). Read
 * when asked, kept only while the conflict prompt shows.
 */
const diskDiff = ref<{ added: string[]; removed: string[]; changed: string[] } | null>(null)
const diskBusy = ref(false)
const diskError = ref<string | null>(null)
const diffSame = computed(() =>
  !!diskDiff.value && !diskDiff.value.added.length && !diskDiff.value.removed.length && !diskDiff.value.changed.length)
async function compareWithDisk() {
  const r = root.value
  const name = selected.value
  const d = doc.value
  if (!r || !name || !d) return
  if (diskDiff.value) {
    diskDiff.value = null
    return
  }
  diskBusy.value = true
  diskError.value = null
  try {
    const disk = await env.diskText(r, name)
    // The last of a repeated name wins, as in most loaders.
    const vars = (text: string) => new Map(parseEnv(text).map(e => [e.key, e.value]))
    const onDisk = vars(disk)
    const mine = vars(d.text)
    diskDiff.value = {
      added: [...onDisk.keys()].filter(k => !mine.has(k)),
      removed: [...mine.keys()].filter(k => !onDisk.has(k)),
      changed: [...onDisk.keys()].filter(k => mine.has(k) && mine.get(k) !== onDisk.get(k)),
    }
  } catch (e) {
    diskError.value = e instanceof Error ? e.message : String(e)
  } finally {
    diskBusy.value = false
  }
}
watch(() => doc.value?.conflict, (on) => { if (!on) { diskDiff.value = null; diskError.value = null } })

/** Raw fits its text: about 8 lines at least, growing to 28 before it scrolls. */
const rawRows = computed(() => Math.min(28, Math.max(8, (doc.value?.text.split('\n').length ?? 0) + 1)))

function onKeydown(e: KeyboardEvent) {
  if (isMod(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
    e.preventDefault()
    void save()
  }
}

/* ---------- new file ---------- */

const creating = ref(false)
const newName = ref('')
const newError = ref<string | null>(null)
const newBusy = ref(false)
const newInput = ref<{ focus: () => void; select: () => void } | null>(null)
const newId = useId()

function startNew() {
  const has = (n: string) => files.value.some(f => f.name === n)
  newName.value = !has('.env') ? '.env' : !has('.env.local') ? '.env.local' : ''
  newError.value = null
  creating.value = true
  confirmDelete.value = false
  void nextTick(() => { newInput.value?.focus(); newInput.value?.select() })
}
function cancelNew() {
  creating.value = false
  newError.value = null
}
async function createFile() {
  const r = root.value
  if (!r || newBusy.value) return
  const name = newName.value
  const problem = envNameProblem(name)
    ?? (files.value.some(f => f.name.toLowerCase() === name.toLowerCase()) ? t('settings.env.exists', { name }) : null)
  if (problem) {
    newError.value = problem
    return
  }
  newBusy.value = true
  try {
    await env.create(r, name)
    creating.value = false
    focusFile()
  } catch (e) {
    newError.value = e instanceof Error ? e.message : String(e)
  } finally {
    newBusy.value = false
  }
}

/* ---------- delete ---------- */

const confirmDelete = ref(false)
const panelEl = ref<HTMLElement | null>(null)
/* The question takes focus, on its safe answer. */
watch(confirmDelete, async (on) => {
  if (!on) return
  await nextTick()
  panelEl.value?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
})
const deleting = ref(false)
const deleteError = ref<string | null>(null)
async function deleteFile() {
  const r = root.value
  const name = selected.value
  if (!r || !name || deleting.value) return
  deleting.value = true
  deleteError.value = null
  try {
    await env.remove(r, name)
    confirmDelete.value = false
  } catch (e) {
    deleteError.value = e instanceof Error ? e.message : String(e)
  } finally {
    deleting.value = false
  }
}

/** The file actions that are not used every time: looking for files again, deleting the one shown. */
const moreItems = computed<MenuItem[]>(() => [
  { label: t('settings.env.newFileMore'), onSelect: startNew },
  ...(doc.value && !doc.value.unreadable ? [{ label: ws.envEditMode === 'raw' ? t('settings.env.asFields') : t('settings.env.asRaw'), onSelect: toggleRaw }] : []),
  { label: t('settings.env.lookAgain'), disabled: listing.value, onSelect: () => { void refresh() } },
  ...(current.value && doc.value
    ? [{ label: t('settings.env.deleteNamed', { name: current.value.name }), danger: true, divider: true, onSelect: () => { confirmDelete.value = true; creating.value = false } }]
    : []),
])

/* ---------- git ---------- */

const ignoring = ref(false)
const ignoreError = ref<string | null>(null)
async function addToGitignore() {
  const r = root.value
  const name = selected.value
  if (!r || !name) return
  ignoring.value = true
  ignoreError.value = null
  try {
    await env.ignore(r, name)
  } catch (e) {
    ignoreError.value = e instanceof Error ? e.message : String(e)
  } finally {
    ignoring.value = false
  }
}

/** Questions and messages that belong to one file go away with it. */
function resetTransient() {
  confirmDelete.value = false
  deleteError.value = null
  ignoreError.value = null
  invalid.value = 0
  // Another file (or project) starts with its values hidden again.
  revealed.value = false
  diskDiff.value = null
  diskError.value = null
}

/** The project changed (or Settings opened): list its files and read the one shown. */
watch(root, async (r) => {
  resetTransient()
  cancelNew()
  revealed.value = false
  if (!r) return
  await env.list(r)
  const s = env.selected[r]
  if (s) await env.read(r, s)
}, { immediate: true })
</script>

<template>
  <SettingsGroup :title="t('settings.mcpPairs.variables')" @keydown="onKeydown">
    <template v-if="current && doc && (dirty || doc.saving)" #actions>
      <span class="sr-only" aria-live="polite">{{ doc.saving ? t('settings.env.saving') : t('settings.env.unsaved') }}</span>
      <UiButton size="sm" variant="ghost" :disabled="doc.saving" @click="revert">{{ t('settings.env.revert') }}</UiButton>
      <UiButton size="sm" :variant="creating || doc.conflict ? 'secondary' : 'primary'" :disabled="!canSave" :loading="doc.saving" :title="saveTitle" @click="save()">{{ t('common.actions.save') }}</UiButton>
    </template>

    <!-- The file, and what to do with it -->
    <SettingsRow v-if="files.length" ref="fileEl" :label="t('settings.env.file')">
      <template #default="{ labelId }">
        <UiMenu :items="moreItems" placement="bottom-end" :width="240" :label="t('settings.env.more')">
          <template #default="{ toggle, open }">
            <UiIconButton :label="t('settings.env.more')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><MoreHorizontal /></UiIconButton>
          </template>
        </UiMenu>
        <UiButton v-if="doc && !doc.unreadable && (ws.envEditMode === 'fields' || revealed)" variant="ghost" :aria-pressed="revealed" @click="revealed = !revealed">{{ revealed ? t('settings.env.hideValues') : t('settings.env.showValues') }}</UiButton>
        <UiSelect :model-value="selected ?? ''" :options="fileOptions" mono :labelledby="labelId" :label="t('settings.env.files')" @update:model-value="pick" />
      </template>
    </SettingsRow>

    <!-- A new file: its name, in place -->
    <form v-if="creating" @submit.prevent="createFile" @keydown.esc.stop.prevent="cancelNew">
      <SettingsRow :label="t('settings.env.fileName')">
        <template #hint>
          <span v-if="newError" :id="`${newId}-msg`" class="bad" role="alert">{{ newError }}</span>
          <template v-else>{{ t('settings.env.fileNameHint') }}</template>
        </template>
        <template #default="{ labelId }">
          <UiInput
            :id="newId"
            ref="newInput"
            v-model="newName"
            mono
            autocapitalize="off"
            placeholder=".env.local"
            :invalid="!!newError"
            :aria-labelledby="labelId"
            :aria-describedby="newError ? `${newId}-msg` : undefined"
            @update:model-value="newError = null"
          />
          <UiButton variant="ghost" @click="cancelNew">{{ t('common.actions.cancel') }}</UiButton>
          <UiButton type="submit" :loading="newBusy">{{ t('settings.env.create') }}</UiButton>
        </template>
      </SettingsRow>
    </form>

    <SettingsRow v-if="listError" :label="t('settings.env.listError')">
      <template #hint><span class="bad selectable" role="alert">{{ listError }}</span></template>
      <UiButton :loading="listing" @click="refresh">{{ t('common.actions.retry') }}</UiButton>
    </SettingsRow>
    <SettingsRow v-else-if="listing && !files.length" :label="t('settings.env.looking')" role="status" />
    <SettingsRow v-else-if="!files.length && !creating" :label="t('settings.env.none')" :hint="t('settings.env.empty')">
      <UiButton variant="ghost" :disabled="listing" @click="refresh">{{ t('settings.env.lookShort') }}</UiButton>
      <UiButton @click="startNew">{{ t('settings.env.newFileMore') }}</UiButton>
    </SettingsRow>

    <!-- The file shown: questions and messages about it first, then its variables -->
    <div v-if="current && doc" ref="panelEl">
      <SettingsRow v-if="confirmDelete" :label="t('settings.env.deleteNamed', { name: current.name })" role="alertdialog" :aria-label="t('settings.env.deleteNamed', { name: current.name })" @keydown.esc.stop.prevent="confirmDelete = false">
        <template #label>
          <i18n-t keypath="settings.env.deleteAsk" scope="global"><template #file>{{ current.name }}</template></i18n-t>
        </template>
        <template #hint>
          {{ dirty ? t('settings.env.deleteUnsaved') : '' }} {{ t('settings.env.deleteFinal') }}
          <span v-if="deleteError" class="bad line selectable" role="alert">{{ deleteError }}</span>
        </template>
        <UiButton variant="ghost" data-autofocus @click="confirmDelete = false">{{ t('settings.mcp.keep') }}</UiButton>
        <UiButton variant="danger" :loading="deleting" @click="deleteFile">{{ t('settings.env.deleteFile') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-if="current.ignored === false" label="" role="note">
        <template #label>
          <i18n-t keypath="settings.env.notIgnored" scope="global">
            <template #lead><span class="warn">{{ t('settings.env.notIgnoredLead') }}</span></template>
            <template #file>{{ current.name }}</template>
          </i18n-t>
        </template>
        <template v-if="ignoreError" #hint><span class="bad selectable" role="alert">{{ ignoreError }}</span></template>
        <UiButton :loading="ignoring" @click="addToGitignore">{{ t('settings.env.addIgnore') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-if="doc.conflict" stacked label="" role="alert">
        <template #label>
          <i18n-t keypath="settings.env.conflict" scope="global">
            <template #lead><span class="warn">{{ t('settings.env.conflictLead') }}</span></template>
            <template #file>{{ current.name }}</template>
          </i18n-t>
        </template>
        <template v-if="diskDiff || diskError" #hint>
          <template v-if="diskDiff && !diffSame">
            <span v-if="diskDiff.added.length" class="line">{{ t('settings.env.onlyDisk') }}: <span class="m-mono">{{ diskDiff.added.join(', ') }}</span></span>
            <span v-if="diskDiff.removed.length" class="line">{{ t('settings.env.onlyYours') }}: <span class="m-mono">{{ diskDiff.removed.join(', ') }}</span></span>
            <span v-if="diskDiff.changed.length" class="line">{{ t('settings.env.different') }}: <span class="m-mono">{{ diskDiff.changed.join(', ') }}</span></span>
          </template>
          <template v-else-if="diffSame">{{ t('settings.env.same') }}</template>
          <span v-if="diskError" class="bad line selectable" role="alert">{{ diskError }}</span>
        </template>
        <UiButton :disabled="doc.saving" @click="reloadFromDisk">{{ t('settings.env.useDisk') }}</UiButton>
        <UiButton variant="danger" :loading="doc.saving" @click="save(true)">{{ t('settings.env.overwrite') }}</UiButton>
        <UiButton variant="ghost" :loading="diskBusy" :aria-expanded="!!diskDiff" @click="compareWithDisk">{{ diskDiff ? t('settings.env.hideDiff') : t('settings.env.compare') }}</UiButton>
      </SettingsRow>
      <SettingsRow v-else-if="doc.error" :label="doc.error">
        <template #label><span class="bad selectable" role="alert">{{ doc.error }}</span></template>
        <UiButton variant="ghost" @click="doc.error = null">{{ t('settings.env.dismiss') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-if="doc.loading && !doc.saved && !dirty" :label="t('settings.env.reading', { name: current.name })" role="status" />
      <SettingsRow v-else-if="doc.unreadable" :label="doc.unreadable === 'binary' ? t('settings.env.binary', { name: current.name }) : t('settings.env.tooLarge', { name: current.name })" />
      <ProjectEnvFields
        v-else-if="ws.envEditMode === 'fields'"
        :doc-key="`${root}\u0000${current.name}`"
        :text="doc.text"
        :revealed="revealed"
        @update:text="setText"
        @invalid="invalid = $event"
      />
      <SettingsRow v-else-if="!revealed" label="">
        <template #label><i18n-t keypath="settings.env.hidden" scope="global"><template #file>{{ current.name }}</template></i18n-t></template>
        <UiButton @click="showToEdit">{{ t('settings.env.showToEdit') }}</UiButton>
      </SettingsRow>
      <div v-else class="pe__raw">
        <UiTextarea
          ref="rawEl"
          v-model="rawText"
          mono
          :rows="rawRows"
          :aria-label="t('settings.env.asText', { name: current.name })"
          autocomplete="off"
          autocapitalize="off"
          data-1p-ignore
          data-lpignore="true"
          wrap="off"
          placeholder="NAME=value"
        />
      </div>
    </div>
    <template #note>{{ t('settings.env.description', { name }) }}</template>
  </SettingsGroup>
</template>

<style scoped>
.bad { color: var(--ripe-error-fg); }
.warn { color: var(--ripe-waiting-fg); }
.line { display: block; }
.pe__raw { padding: 8px 24px; }
</style>
