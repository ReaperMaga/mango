<script setup lang="ts">
import type { EnvUnityEditor } from '~/types/ipc'
import { call } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { parseEnvPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
import { parseUnityBuild, projectUnityBuild, UNITY_MODULES, validUnityChangeset, type UnityModule } from '~/utils/unity'

/**
 * Install Unity in an environment: Unity Hub with an Editor Mango installs (the version a project
 * here was saved with comes first, or one typed or pasted, and its modules), or the Hub alone, with
 * the commands to install Editors by hand. Once the Hub is there it adds an Editor. Signing in to
 * Unity stays in the Hub, over the desktop: nothing here asks for it.
 */
const props = defineProps<{ open: boolean; hostId: string; instance: string; hubInstalled: boolean; editors: string[] }>()
const emit = defineEmits<{ close: []; install: [unity: EnvUnityEditor | null] }>()

const { t } = useI18n()
const workspace = useWorkspace()

type Mode = 'editor' | 'hub'
const mode = ref<Mode>('editor')
const version = ref('')
const changeset = ref('')
const modules = ref<Set<UnityModule>>(new Set(['linux-il2cpp']))
/** The user ticked or unticked a module: the defaults stop following the version. */
const modulesTouched = ref(false)
const touched = ref(false)

const modeOptions = computed(() => [
  { value: 'editor' as const, label: t('envs.unity.withEditor') },
  { value: 'hub' as const, label: t('envs.unity.hubOnly') },
])

/* ---------- the versions this environment's Unity projects were saved with ---------- */

interface ProjectBuild { path: string; name: string; version: string; changeset: string | null }
const found = ref<ProjectBuild[]>([])
const reading = ref(false)

async function readProjects() {
  const here = new Map<string, string>()
  for (const p of [...workspace.openProjects, ...workspace.recent]) {
    const loc = parseEnvPath(p.path)
    if (loc?.hostId === props.hostId && loc.instance === props.instance && !here.has(p.path)) here.set(p.path, p.name || baseName(loc.dir))
  }
  reading.value = here.size > 0
  const out = await Promise.all([...here].map(async ([path, name]) => {
    try {
      const f = await call('fs_read_file', { root: path, file: 'ProjectSettings/ProjectVersion.txt', limit: 4096 })
      const b = f.text ? projectUnityBuild(f.text) : null
      return b ? { path, name, ...b } : null
    } catch {
      return null // not a Unity project, or not reachable: nothing to offer from it
    }
  }))
  found.value = out.filter((b): b is ProjectBuild => !!b)
  reading.value = false
  // The first project's version, unless something was typed meanwhile.
  const first = found.value[0]
  if (first && !version.value && !changeset.value) pickProject(first)
}

function pickProject(b: ProjectBuild) {
  version.value = b.version
  changeset.value = b.changeset ?? ''
}
const projectOptions = computed(() => found.value.map(b => ({ value: b.path, label: b.name, aside: b.version })))
const pickPath = (path: string) => { const b = found.value.find(x => x.path === path); if (b) pickProject(b) }
const pickedProject = computed(() => found.value.find(b => b.version === version.value.trim() && (b.changeset ?? '') === changeset.value.trim()) ?? null)

watch(() => props.open, (o) => {
  if (!o) return
  mode.value = 'editor'
  version.value = ''
  changeset.value = ''
  modules.value = new Set(['linux-il2cpp'])
  modulesTouched.value = false
  touched.value = false
  found.value = []
  readProjects()
}, { immediate: true })

/* ---------- the version as typed or pasted ---------- */

/** A pasted `6000.0.23f1 (1c4764c07fb4)` or `unityhub://…` link fills both fields. */
function onVersionInput() {
  const b = parseUnityBuild(version.value)
  if (b?.changeset && b.version !== version.value.trim()) {
    version.value = b.version
    changeset.value = b.changeset
  }
}

const versionError = computed(() => {
  const v = version.value.trim()
  if (!v) return t('envs.unity.versionMissing')
  return parseUnityBuild(v)?.version === v ? null : t('envs.unity.versionBad', { version: v })
})
const changesetError = computed(() => {
  const c = changeset.value.trim()
  if (!c) return t('envs.unity.changesetMissing')
  return validUnityChangeset(c) ? null : t('envs.unity.changesetBad', { changeset: c })
})
const already = computed(() => props.editors.includes(version.value.trim()))

/** Until the user ticks something: Linux IL2CPP for a new Editor, nothing for one that is there. */
watch(already, (a) => { if (!modulesTouched.value) modules.value = new Set(a ? [] : ['linux-il2cpp']) })

function toggleModule(m: UnityModule) {
  modulesTouched.value = true
  const next = new Set(modules.value)
  if (next.has(m)) next.delete(m)
  else next.add(m)
  modules.value = next
}

/* ---------- what gets installed ---------- */

const hubOnly = computed(() => mode.value === 'hub' && !props.hubInstalled)
const title = computed(() => (props.hubInstalled ? t('envs.unity.addTitle', { name: props.instance }) : t('envs.unity.title', { name: props.instance })))
const action = computed(() => (hubOnly.value ? t('envs.unity.installHub') : already.value ? t('envs.unity.addModules') : t('envs.unity.installEditor')))
const nothingToAdd = computed(() => !hubOnly.value && already.value && modules.value.size === 0)

function submit() {
  touched.value = true
  if (hubOnly.value) return emit('install', null)
  if (versionError.value || changesetError.value || nothingToAdd.value) return
  emit('install', {
    version: version.value.trim(),
    changeset: changeset.value.trim(),
    modules: UNITY_MODULES.filter(m => modules.value.has(m)),
  })
}

/** The commands for installing Editors by hand, as shown for "Hub only". */
const commands = [
  'unity editors -i',
  'unity install 6000.0.23f1 -c 1c4764c07fb4 -m linux-il2cpp --cm',
  'unity install-modules --editor-version 6000.0.23f1 -m android --cm',
  'unity install-path --set ~/Unity/Hub/Editor',
]
</script>

<template>
  <UiDialog :open="open" :title="title" :width="560" @close="emit('close')">
    <form id="env-unity-form" class="f" novalidate @submit.prevent="submit">
      <UiField v-if="!hubInstalled" :label="t('envs.unity.what')">
        <UiSegmented v-model="mode" :options="modeOptions" :label="t('envs.unity.what')" />
      </UiField>

      <template v-if="hubOnly">
        <p class="f__say">{{ t('envs.unity.hubOnlyText') }}</p>
        <pre class="m-code selectable" :aria-label="t('envs.unity.commands')"><code>{{ commands.join('\n') }}</code></pre>
      </template>

      <template v-else>
        <UiField v-if="found.length || reading" :label="t('envs.unity.fromProjects')" for="un-project">
          <UiSelect id="un-project" :model-value="pickedProject?.path ?? ''" :options="projectOptions" :placeholder="reading ? t('envs.unity.reading') : t('envs.unity.pickProject')" :disabled="reading" @update:model-value="pickPath" />
        </UiField>

        <div class="f__two">
          <UiField :label="t('envs.unity.version')" for="un-version" :error="touched ? versionError : null" :hint="already ? t('envs.unity.alreadyHint') : t('envs.unity.versionHint')">
            <UiInput id="un-version" v-model="version" placeholder="6000.0.23f1" :invalid="touched && !!versionError" autocomplete="off" spellcheck="false" @input="onVersionInput" />
          </UiField>
          <UiField :label="t('envs.unity.changeset')" for="un-changeset" :error="touched ? changesetError : null">
            <UiInput id="un-changeset" v-model="changeset" placeholder="1c4764c07fb4" :invalid="touched && !!changesetError" autocomplete="off" spellcheck="false" />
          </UiField>
        </div>

        <fieldset class="un">
          <legend>{{ t('envs.unity.modules') }}</legend>
          <div class="f__two un__g">
            <UiCheckbox v-for="m in UNITY_MODULES" :key="m" :model-value="modules.has(m)" @update:model-value="toggleModule(m)">{{ t(`envs.unity.module.${m}`) }}</UiCheckbox>
          </div>
        </fieldset>
        <p v-if="touched && nothingToAdd" class="f__bad" role="alert">{{ t('envs.unity.nothingToAdd', { version: version.trim() }) }}</p>
        <p class="f__say">{{ t('envs.unity.editorText') }}</p>
      </template>
      <p class="f__say">{{ t('envs.unity.signIn') }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="env-unity-form">{{ action }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.f { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.f p { margin: 0; text-wrap: pretty; }
.f__say { color: var(--fg-muted); }
.f__bad { color: var(--ripe-error-fg); font-size: var(--text-xs); line-height: var(--lh-xs); }
.f__two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.un { min-width: 0; margin: 0; padding: 0; border: 0; }
.un legend { margin-bottom: 8px; padding: 0; }
.un__g { gap: 8px 16px; }
</style>
