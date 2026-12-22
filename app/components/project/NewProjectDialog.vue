<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import type { EnvRemote, LoreNew } from '~/types/ipc'
import { ENV_WORK_DIR, useEnvironments } from '~/stores/environments'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'

/**
 * Create an empty project folder under version control (git, a Lore repository, or none) and land in a
 * fresh chat. Where: on this computer, or inside an environment (the folder is made there, chats run
 * there, and so does `git init` or `lore repository create`, with the environment's own Lore sign-in).
 */
const { t } = useI18n()
const ws = useWorkspace()
const envs = useEnvironments()
const threads = useThreads()

const open = computed(() => ws.dialog === 'new')

const where = ref<EnvRemote | null>(null)
const name = ref('')
/** Kept apart, so switching Where back and forth keeps each place's folder. */
const localLocation = ref('')
const remoteLocation = ref(ENV_WORK_DIR)
const location = computed({
  get: () => (where.value ? remoteLocation.value : localLocation.value),
  set: (v: string) => { if (where.value) remoteLocation.value = v; else localLocation.value = v },
})
type Vcs = 'git' | 'lore' | 'none'
const vcs = ref<Vcs>('git')
const vcsOptions = computed(() => [
  { value: 'git' as const, label: t('project.new.vcsGit') },
  { value: 'lore' as const, label: t('project.new.vcsLore') },
  { value: 'none' as const, label: t('project.new.vcsNone') },
])
const touched = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
/** The environment's folder list, open under Location. */
const browsing = ref(false)
const browseDir = ref<string | null>(null)
const browseSelected = ref<string | null>(null)

const tildify = (path: string) => path.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, '~')

function errorText(e: unknown): string {
  if (typeof e === 'string') return e
  if (e instanceof Error) return e.message
  try { return JSON.stringify(e) } catch { return String(e) }
}

const nameError = computed(() => {
  const n = name.value.trim()
  if (!n) return t('project.new.nameMissing')
  if (/[/\\]/.test(n)) return t('project.slashes')
  if (n.startsWith('.')) return t('project.dotName')
  return null
})
const locationError = computed(() => {
  const l = location.value.trim()
  if (!l) return t('project.new.locationMissing')
  if (where.value && !l.startsWith('/')) return t('project.absolutePath')
  if (where.value && l.split('/').includes('..')) return t('project.dotDot')
  return null
})

const shownNameError = computed(() => (touched.value ? nameError.value : null))

const parent = computed(() => location.value.trim().replace(/(.)[\\/]+$/, '$1'))
/** The folder it makes, as the line under Location says it. */
const creates = computed(() => {
  const leaf = name.value.trim() || 'my-app'
  const path = where.value
    ? `${parent.value === '/' ? '' : parent.value || '…'}/${leaf}`
    : `${withTrailingSep(tildify(parent.value || '…'))}${leaf}`
  return place.value ? t('project.new.createsIn', { path, place: place.value.label }) : t('project.new.creates', { path })
})
const place = computed(() => (where.value ? envLabels(where.value.hostId, where.value.instance) : null))

/* ---------- Lore (ProjectLoreFields) ---------- */
const loreServer = ref<string | null>(null)
const repoName = ref('')
const loreFields = ref<{ problem: string | null; focus: () => void } | null>(null)

/** An environment without the Lore CLI: its page has the component to add. */
const envNeedsLore = computed(() => !!where.value && vcs.value === 'lore' && !!error.value?.includes('Lore CLI isn\'t installed in this environment'))
function openEnv() {
  const w = where.value
  if (!w || busy.value) return
  ws.dialog = null
  envs.openInstance(w.hostId, w.instance)
}

watch(open, async (isOpen) => {
  if (!isOpen) return
  where.value = projectWhere()
  name.value = ''
  vcs.value = 'git'
  repoName.value = ''
  touched.value = false
  busy.value = false
  error.value = null
  browsing.value = false
  if (!localLocation.value) {
    localLocation.value = await call('default_projects_dir').catch(() => '')
  }
}, { immediate: true })

function changeWhere(w: EnvRemote | null) {
  where.value = w
  ws.setWhere(w)
  browsing.value = false
  error.value = null
}

/* While browsing, Location follows the folder list. */
watch([browseDir, browseSelected], ([d, s]) => {
  const at = s ?? d
  if (browsing.value && at) remoteLocation.value = at
})

function close() {
  if (busy.value) return
  ws.dialog = null
}

async function browse() {
  if (where.value) {
    browsing.value = !browsing.value
    return
  }
  const picked = await pickFolder(t('project.new.chooseLocation'), localLocation.value || undefined)
  if (picked) localLocation.value = picked
}

function useFolder(path: string) {
  remoteLocation.value = path
  browsing.value = false
}

async function createRemote(w: EnvRemote) {
  const leaf = name.value.trim()
  // Never "create" over a folder that is already there: that one is opened with Open folder.
  const there = await envs.listDir(w.hostId, w.instance, parent.value)
  if (there.entries.some(e => e.name === leaf)) {
    throw new Error(t('project.new.exists', { path: `${there.dir === '/' ? '' : there.dir}/${leaf}` }))
  }
  const dir = await envs.prepareDir(w.hostId, w.instance, `${there.dir === '/' ? '' : there.dir}/${leaf}`, null, vcs.value === 'git', loreNew())
  const opened = await ws.openEnvProject({ ...w, dir }, leaf)
  // Created either way: the dialog is done even when the user chose not to open it.
  ws.dialog = null
  if (opened === 'this' && ws.activeProjectPath) threads.create(ws.activeProjectPath)
}

/** What `lore repository create` gets: null unless Lore is chosen. */
function loreNew(): LoreNew | null {
  return vcs.value === 'lore' ? { server: loreServer.value, repository: repoName.value.trim() } : null
}


/* A failure can land below the fold in a short window: bring it into view. */
const errorEl = ref<HTMLElement | null>(null)
watch(error, async (e) => {
  if (!e) return
  await nextTick()
  errorEl.value?.scrollIntoView({ block: 'nearest' })
})

async function submit() {
  touched.value = true
  error.value = null
  if (nameError.value || locationError.value || busy.value) return
  if (vcs.value === 'lore' && loreFields.value?.problem) {
    loreFields.value.focus()
    return
  }
  busy.value = true
  try {
    if (where.value) {
      await createRemote(where.value)
    } else {
      const info = await call('create_project', { parent: parent.value, name: name.value.trim(), gitInit: vcs.value === 'git', lore: loreNew() })
      if (await ws.placeProject(info) === 'this') threads.create(info.path)
    }
  } catch (e) {
    error.value = errorText(e).replace(/\.$/, '')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UiDialog :open="open" :title="t('project.new.title')" :dismissible="!busy" @close="close">
    <form id="new-project-form" class="np" novalidate @submit.prevent="submit">
      <UiField :label="t('project.where')" for="np-where">
        <ProjectWhere id="np-where" :model-value="where" :disabled="busy" @update:model-value="changeWhere" />
      </UiField>
      <UiField :label="t('project.new.name')" for="np-name" :error="shownNameError">
        <UiInput id="np-name" v-model="name" placeholder="my-app" autocapitalize="off" :disabled="busy" @blur="name && (touched = true)" />
      </UiField>
      <UiField :label="where ? t('project.new.locationEnv') : t('project.new.location')" for="np-location" :error="touched ? locationError : null">
        <UiInput id="np-location" v-model="location" :disabled="busy">
          <template #trail>
            <UiIconButton :disabled="busy" :aria-expanded="where ? browsing : undefined" :label="where && browsing ? t('common.actions.done') : t('project.browse')" @click="browse">
              <Check v-if="where && browsing" /><UiFolderIcon v-else line />
            </UiIconButton>
          </template>
        </UiInput>
        <template #hint><span class="selectable" aria-live="polite">{{ creates }}</span></template>
      </UiField>
      <ProjectEnvFolders
        v-if="where && browsing"
        v-model:dir="browseDir"
        v-model:selected="browseSelected"
        :host-id="where.hostId"
        :instance="where.instance"
        :rows="5"
        :choose-label="t('project.use')"
        :disabled="busy"
        @choose="useFolder"
      />
      <UiField
        :label="t('project.new.vcs')"
        :hint="vcs === 'git' ? (place ? t('project.new.gitHintEnv', { command: 'git init', place: place.label }) : t('project.new.gitHint', { command: 'git init' })) : vcs === 'none' ? t('project.new.noneHint') : undefined"
      >
        <UiSegmented v-model="vcs" :options="vcsOptions" :label="t('project.new.vcs')" />
      </UiField>
      <ProjectLoreFields
        v-if="vcs === 'lore'"
        ref="loreFields"
        v-model:server="loreServer"
        v-model:repository="repoName"
        :project-name="name"
        :host-id="where?.hostId"
        :place="place?.label"
        :touched="touched"
        :disabled="busy"
        @leave="ws.dialog = null"
      />
      <div v-if="error" ref="errorEl" class="np__error" role="alert">
        <p class="is-fail selectable">{{ t('project.new.failed') }} {{ error }}.{{ vcs === 'lore' || where ? '' : ` ${t('project.new.failedHint')}` }}</p>
        <UiButton v-if="envNeedsLore && place" size="sm" @click="openEnv">{{ t('project.new.loreOpenEnv', { place: place.label }) }}</UiButton>
      </div>
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="busy" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="new-project-form" :loading="busy">{{ busy ? t('project.new.creating') : t('project.new.create') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.np { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.np__error { display: grid; justify-items: start; gap: 8px; }
.np__error p { margin: 0; overflow-wrap: anywhere; }
</style>
