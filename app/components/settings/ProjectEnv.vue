<script setup lang="ts">
import { Eye, EyeOff, FileCode, FilePlus, MoreHorizontal, RefreshCw, Trash2 } from 'lucide-vue-next'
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
 * (a remote project's too; the backend reaches into its environment), as one group: a toolbar of the
 * files and what to do with them, then the file's variables (or its raw text). Both views edit the same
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
const rawEl = ref<HTMLTextAreaElement | null>(null)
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

/* ---------- file tabs: arrow keys walk them ---------- */

const tabsEl = ref<HTMLElement | null>(null)
function onTabKey(e: KeyboardEvent) {
  const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
  if (!keys.includes(e.key) || !files.value.length) return
  e.preventDefault()
  const i = files.value.findIndex(f => f.name === selected.value)
  const n = files.value.length
  const j = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + n) % n
  const f = files.value[j]
  if (!f) return
  pick(f.name)
  void nextTick(() => tabsEl.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
}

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
const newInput = ref<HTMLInputElement | null>(null)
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
    void nextTick(() => tabsEl.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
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
  panelEl.value?.querySelector<HTMLElement>('.pe__ask [data-autofocus]')?.focus()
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
  { label: t('settings.env.lookAgain'), icon: RefreshCw, disabled: listing.value, onSelect: () => { void refresh() } },
  ...(current.value && doc.value
    ? [{ label: t('settings.env.deleteNamed', { name: current.value.name }), icon: Trash2, danger: true, onSelect: () => { confirmDelete.value = true; creating.value = false } }]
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

const panelId = useId()
const tabId = (name: string) => `${panelId}-tab-${encodeURIComponent(name)}`
</script>

<template>
  <SettingsGroup :title="t('settings.mcpPairs.variables')" bare @keydown="onKeydown">
    <template v-if="current && doc && (dirty || doc.saving)" #actions>
      <span class="sr-only" aria-live="polite">{{ doc.saving ? t('settings.env.saving') : t('settings.env.unsaved') }}</span>
      <UiButton size="sm" variant="ghost" :disabled="doc.saving" @click="revert">{{ t('settings.env.revert') }}</UiButton>
      <UiButton
        size="sm"
        :variant="creating || doc.conflict ? 'secondary' : 'primary'"
        :disabled="!canSave"
        :loading="doc.saving"
        :title="saveTitle"
        @click="save()"
      >
        {{ t('common.actions.save') }}
      </UiButton>
    </template>

    <div class="sgroup__card pe">
      <!-- The files, then what to do with them -->
      <div v-if="files.length" class="pe__bar">
        <div
          ref="tabsEl"
          class="pe__tabs"
          role="tablist"
          :aria-label="t('settings.env.files')"
          @keydown="onTabKey"
        >
          <button
            v-for="f in files"
            :id="tabId(f.name)"
            :key="f.name"
            type="button"
            role="tab"
            class="pe__tab"
            :class="{ 'is-current': f.name === selected }"
            :aria-selected="f.name === selected"
            :aria-controls="panelId"
            :tabindex="f.name === selected ? 0 : -1"
            :title="isDirty(f.name) ? t('settings.env.unsavedFile', { name: f.name }) : f.name"
            @click="pick(f.name)"
          >
            <span class="pe__tab-name">{{ f.name }}</span>
            <span v-if="isDirty(f.name)" class="pe__dot" aria-hidden="true" />
          </button>
        </div>
        <div class="pe__tools">
          <UiButton
            v-if="doc && !doc.unreadable && (ws.envEditMode === 'fields' || revealed)"
            size="sm"
            variant="ghost"
            :aria-pressed="revealed"
            @click="revealed = !revealed"
          >
            <EyeOff v-if="revealed" aria-hidden="true" /><Eye v-else aria-hidden="true" />{{ revealed ? t('settings.env.hideValues') : t('settings.env.showValues') }}
          </UiButton>
          <UiButton v-if="doc && !doc.unreadable" size="sm" variant="ghost" class="pe__toggle" :aria-pressed="ws.envEditMode === 'raw'" @click="toggleRaw">
            <FileCode aria-hidden="true" />{{ t('settings.env.raw') }}
          </UiButton>
          <UiIconButton size="sm" :label="t('settings.env.newFile')" :active="creating" :aria-expanded="creating" @click="creating ? cancelNew() : startNew()"><FilePlus /></UiIconButton>
          <UiMenu :items="moreItems" placement="bottom-end" :width="220" :label="t('settings.env.more')">
            <template #default="{ toggle, open }">
              <UiIconButton size="sm" :label="t('settings.env.more')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><MoreHorizontal /></UiIconButton>
            </template>
          </UiMenu>
        </div>
      </div>

      <!-- A new file: its name, in place -->
      <form v-if="creating" class="pe__new" @submit.prevent="createFile" @keydown.esc.stop.prevent="cancelNew">
        <SettingsRow :label="t('settings.env.fileName')">
          <template #hint>
            <span v-if="newError" :id="`${newId}-msg`" class="pe__err" role="alert">{{ newError }}</span>
            <template v-else>{{ t('settings.env.fileNameHint') }}</template>
          </template>
          <template #default="{ labelId }">
            <input
              :id="newId"
              ref="newInput"
              v-model="newName"
              class="pe__in"
              type="text"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              placeholder=".env.local"
              :aria-labelledby="labelId"
              :aria-invalid="!!newError || undefined"
              :aria-describedby="newError ? `${newId}-msg` : undefined"
              @input="newError = null"
            >
            <UiButton size="sm" variant="ghost" @click="cancelNew">{{ t('common.actions.cancel') }}</UiButton>
            <UiButton size="sm" type="submit" :loading="newBusy">{{ t('settings.env.create') }}</UiButton>
          </template>
        </SettingsRow>
      </form>

      <p v-if="listError" class="pe__line is-error selectable" role="alert">{{ t('settings.env.listError') }} {{ listError }}</p>
      <p v-else-if="listing && !files.length" class="pe__line" role="status">{{ t('settings.env.looking') }}</p>
      <div v-else-if="!files.length && !creating" class="pe__empty">
        <p>{{ t('settings.env.empty') }}</p>
        <div class="pe__answers">
          <UiIconButton size="sm" :label="t('settings.env.lookAgain')" :disabled="listing" @click="refresh"><RefreshCw /></UiIconButton>
          <UiButton size="sm" @click="startNew"><FilePlus aria-hidden="true" />{{ t('settings.env.newFile') }}</UiButton>
        </div>
      </div>

      <!-- The file shown: questions and messages about it first, then its variables -->
      <div
        v-if="current && doc"
        :id="panelId"
        ref="panelEl"
        class="pe__panel"
        role="tabpanel"
        :aria-labelledby="tabId(current.name)"
      >
        <div
          v-if="confirmDelete"
          class="pe__msg pe__ask"
          role="alertdialog"
          :aria-label="t('settings.env.deleteNamed', { name: current.name })"
          @keydown.esc.stop.prevent="confirmDelete = false"
        >
          <p class="pe__msg-text">
            <i18n-t keypath="settings.env.deleteAsk" scope="global">
              <template #file><code>{{ current.name }}</code></template>
            </i18n-t>
            {{ dirty ? t('settings.env.deleteUnsaved') : '' }}
            {{ t('settings.env.deleteFinal') }}
            <span v-if="deleteError" class="pe__msg-error selectable" role="alert">{{ deleteError }}</span>
          </p>
          <div class="pe__answers">
            <UiButton size="sm" variant="ghost" data-autofocus @click="confirmDelete = false">{{ t('settings.mcp.keep') }}</UiButton>
            <UiButton size="sm" variant="danger" :loading="deleting" @click="deleteFile">{{ t('settings.env.deleteFile') }}</UiButton>
          </div>
        </div>

        <div v-if="current.ignored === false" class="pe__msg is-waiting" role="note">
          <p class="pe__msg-text">
            <i18n-t keypath="settings.env.notIgnored" scope="global">
              <template #lead><span class="pe__msg-lead">{{ t('settings.env.notIgnoredLead') }}</span></template>
              <template #file><code>{{ current.name }}</code></template>
            </i18n-t>
            {{ ' ' }}
            <span v-if="ignoreError" class="pe__msg-error selectable" role="alert">{{ ignoreError }}</span>
          </p>
          <div class="pe__answers">
            <UiButton size="sm" :loading="ignoring" @click="addToGitignore">{{ t('settings.env.addIgnore') }}</UiButton>
          </div>
        </div>

        <div v-if="doc.conflict" class="pe__msg is-waiting" role="alert">
          <p class="pe__msg-text">
            <i18n-t keypath="settings.env.conflict" scope="global">
              <template #lead><span class="pe__msg-lead">{{ t('settings.env.conflictLead') }}</span></template>
              <template #file><code>{{ current.name }}</code></template>
            </i18n-t>
            {{ ' ' }}
            <span v-if="diskDiff && !diffSame" class="pe__diff">
              <span v-if="diskDiff.added.length" class="pe__diff-row"><span class="pe__diff-label">{{ t('settings.env.onlyDisk') }}</span><code>{{ diskDiff.added.join(', ') }}</code></span>
              <span v-if="diskDiff.removed.length" class="pe__diff-row"><span class="pe__diff-label">{{ t('settings.env.onlyYours') }}</span><code>{{ diskDiff.removed.join(', ') }}</code></span>
              <span v-if="diskDiff.changed.length" class="pe__diff-row"><span class="pe__diff-label">{{ t('settings.env.different') }}</span><code>{{ diskDiff.changed.join(', ') }}</code></span>
            </span>
            <span v-else-if="diffSame" class="pe__diff">{{ t('settings.env.same') }}</span>
            <span v-if="diskError" class="pe__msg-error selectable" role="alert">{{ diskError }}</span>
          </p>
          <div class="pe__answers">
            <UiButton size="sm" variant="ghost" :loading="diskBusy" :aria-expanded="!!diskDiff" @click="compareWithDisk">{{ diskDiff ? t('settings.env.hideDiff') : t('settings.env.compare') }}</UiButton>
            <UiButton size="sm" :disabled="doc.saving" @click="reloadFromDisk">{{ t('settings.env.useDisk') }}</UiButton>
            <UiButton size="sm" variant="danger" :loading="doc.saving" @click="save(true)">{{ t('settings.env.overwrite') }}</UiButton>
          </div>
        </div>
        <div v-else-if="doc.error" class="pe__msg is-danger" role="alert">
          <p class="pe__msg-text selectable">{{ doc.error }}</p>
          <div class="pe__answers">
            <UiButton size="sm" variant="ghost" @click="doc.error = null">{{ t('settings.env.dismiss') }}</UiButton>
          </div>
        </div>

        <p v-if="doc.loading && !doc.saved && !dirty" class="pe__line" role="status">{{ t('settings.env.reading', { name: current.name }) }}</p>
        <p v-else-if="doc.unreadable" class="pe__line">
          {{ doc.unreadable === 'binary' ? t('settings.env.binary', { name: current.name }) : t('settings.env.tooLarge', { name: current.name }) }}
        </p>
        <ProjectEnvFields
          v-else-if="ws.envEditMode === 'fields'"
          :doc-key="`${root}\u0000${current.name}`"
          :text="doc.text"
          :revealed="revealed"
          @update:text="setText"
          @invalid="invalid = $event"
        />
        <div v-else-if="!revealed" class="pe__msg pe__gate" :style="{ '--rows': rawRows }">
          <i18n-t keypath="settings.env.hidden" tag="p" scope="global" class="pe__msg-text">
            <template #file><code>{{ current.name }}</code></template>
          </i18n-t>
          <div class="pe__answers">
            <UiButton size="sm" @click="showToEdit"><Eye aria-hidden="true" />{{ t('settings.env.showToEdit') }}</UiButton>
          </div>
        </div>
        <textarea
          v-else
          ref="rawEl"
          v-model="rawText"
          :rows="rawRows"
          class="pe__raw"
          :aria-label="t('settings.env.asText', { name: current.name })"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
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
/* ---- the toolbar: the files at the left, what to do with them at the right ---- */
.pe__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-height: 44px;
  padding: 6px var(--space-2) 6px var(--space-3);
}
.pe__tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
  max-width: 100%;
  padding: 2px;
  background: var(--bg-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
}
.pe__tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 24px;
  padding: 0 10px;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  border: 1px solid transparent;
  border-radius: var(--radius-xs);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.pe__tab:hover { color: var(--fg); }
.pe__tab.is-current { color: var(--fg); background: var(--bg-raised); border-color: var(--line); }
.pe__tab-name { overflow-wrap: anywhere; }
.pe__dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--paint-accent); }
.pe__tools { display: flex; align-items: center; gap: 2px; margin-left: auto; }
.pe__tools :deep(.btn[aria-pressed='true']) { color: var(--fg); background: var(--bg-hover); }

/* ---- a new file ---- */
.pe__in {
  width: 200px;
  max-width: 100%;
  height: 28px;
  padding: 0 10px;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.pe__in::placeholder { color: var(--fg-faint); }
.pe__in:focus-visible { outline: none; }
.pe__in:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.pe__in[aria-invalid='true'] { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.pe__err { color: var(--ripe-error-fg); }

/* ---- one-line states, and no files yet ---- */
.pe__line { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }
.pe__line.is-error { color: var(--ripe-error-fg); }
.pe__empty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-4);
}
.pe__empty p { flex: 1 1 36ch; margin: 0; font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }

/* ---- the file: each part a row of the card ---- */
.pe__panel > * + * { box-shadow: 0 -1px 0 var(--line-soft); }

/* Messages: the text, then its answers at the end of the row (under it on a narrow window). Tone is in the words, not a fill. */
.pe__msg {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
}
.pe__msg-text {
  flex: 1 1 32ch;
  min-width: 0;
  margin: 0;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--fg-muted);
  text-wrap: pretty;
}
.pe__msg-text code { font-size: var(--text-xs); color: var(--fg); }
.pe__msg.is-waiting .pe__msg-lead { font-weight: 560; color: var(--ripe-waiting-fg); }
.pe__msg.is-danger .pe__msg-text { color: var(--ripe-error-fg); }
.pe__msg-error { display: block; margin-top: var(--space-1); font-size: var(--text-xs); color: var(--ripe-error-fg); }
/* The conflict's comparison: names only, never values. */
.pe__diff { display: grid; gap: 2px; margin-top: var(--space-2); font-size: var(--text-xs); color: var(--fg-subtle); }
.pe__diff-row { display: flex; gap: var(--space-3); min-width: 0; }
.pe__diff-label { flex: none; width: 9.5em; color: var(--fg-subtle); }
.pe__diff-row code { min-width: 0; overflow-wrap: anywhere; }
.pe__answers { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); margin-left: auto; }

/* Raw while the values are hidden: as tall as the text it stands in for, so showing it doesn't move what is below. */
.pe__gate {
  align-content: center;
  min-height: calc(var(--rows, 8) * 1.6 * var(--text-xs) + var(--space-3) * 2);
}

.pe__raw {
  display: block;
  width: 100%;
  /* Sized by `rows` (the text's lines, 8 to 28), not by the window. */
  padding: var(--space-3) var(--space-4);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  line-height: 1.6;
  tab-size: 4;
  color: var(--fg);
  background: transparent;
  border: 0;
  border-radius: 0 0 var(--radius-md) var(--radius-md);
  resize: none;
  overflow: auto;
}
.pe__raw::placeholder { color: var(--fg-faint); }
.pe__raw:focus-visible { outline: none; }
.pe :deep(.btn svg) { width: 14px; height: 14px; }
</style>
