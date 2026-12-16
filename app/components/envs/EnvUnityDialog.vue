<script setup lang="ts">
import { Package, PackageCheck } from 'lucide-vue-next'
import type { EnvUnityEditor } from '~/types/ipc'
import { call } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { parseEnvPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
import { parseUnityBuild, projectUnityBuild, UNITY_MODULES, validUnityChangeset, type UnityModule } from '~/utils/unity'
import SettingsSegmented from '~/components/settings/SettingsSegmented.vue'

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
  { value: 'editor' as const, label: t('envs.unity.withEditor'), icon: PackageCheck },
  { value: 'hub' as const, label: t('envs.unity.hubOnly'), icon: Package },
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
  <UiDialog :open="open" :title="title" :width="540" @close="emit('close')">
    <form id="env-unity-form" class="un" novalidate @submit.prevent="submit">
      <div v-if="!hubInstalled" class="un__group">
        <span id="un-mode-label" class="un__label">{{ t('envs.unity.what') }}</span>
        <SettingsSegmented v-model="mode" :options="modeOptions" labelledby="un-mode-label" />
      </div>

      <template v-if="hubOnly">
        <p class="un__text">{{ t('envs.unity.hubOnlyText') }}</p>
        <pre class="un__code selectable" :aria-label="t('envs.unity.commands')"><code>{{ commands.join('\n') }}</code></pre>
      </template>

      <template v-else>
        <fieldset v-if="found.length || reading" class="un__set">
          <legend class="un__label">{{ t('envs.unity.fromProjects') }}</legend>
          <div v-if="reading" class="un__bone" aria-busy="true" :aria-label="t('envs.unity.reading')" />
          <label v-for="b in found" :key="b.path" class="un__project" :class="{ 'is-on': pickedProject === b }">
            <input type="radio" class="un__radio" name="un-project" :checked="pickedProject === b" @change="pickProject(b)">
            <span class="un__project-name">{{ b.name }}</span>
            <span class="un__project-version tabular">{{ b.version }}<template v-if="b.changeset"> ({{ b.changeset }})</template></span>
          </label>
        </fieldset>

        <div class="un__build">
          <UiField
            :label="t('envs.unity.version')"
            for="un-version"
            :error="touched ? versionError : null"
            :hint="already ? t('envs.unity.alreadyHint') : t('envs.unity.versionHint')"
          >
            <input
              id="un-version"
              v-model="version"
              class="input tabular"
              type="text"
              placeholder="6000.0.23f1"
              autocomplete="off"
              spellcheck="false"
              @input="onVersionInput"
            >
          </UiField>
          <UiField :label="t('envs.unity.changeset')" for="un-changeset" :error="touched ? changesetError : null">
            <input id="un-changeset" v-model="changeset" class="input tabular" type="text" placeholder="1c4764c07fb4" autocomplete="off" spellcheck="false">
          </UiField>
        </div>

        <fieldset class="un__set">
          <legend class="un__label">{{ t('envs.unity.modules') }}</legend>
          <ul class="un__modules">
            <li v-for="m in UNITY_MODULES" :key="m">
              <label class="un__module">
                <input type="checkbox" class="un__check" :checked="modules.has(m)" @change="toggleModule(m)">
                <span>{{ t(`envs.unity.module.${m}`) }}</span>
              </label>
            </li>
          </ul>
          <p v-if="touched && nothingToAdd" class="un__error" role="alert">{{ t('envs.unity.nothingToAdd', { version: version.trim() }) }}</p>
        </fieldset>

        <p class="un__text">{{ t('envs.unity.editorText') }}</p>
      </template>

      <p class="un__note">{{ t('envs.unity.signIn') }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="env-unity-form">{{ action }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.un { display: grid; gap: var(--space-4); }
.un__group { display: grid; gap: 6px; justify-items: start; }
.un__label { padding: 0; font-size: var(--text-xs); font-weight: 560; color: var(--fg-muted); }
.un__set { display: grid; gap: 2px; margin: 0; padding: 0; border: 0; min-width: 0; }
.un__set legend { margin-bottom: 6px; }
.un__text { margin: 0; max-width: 62ch; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.un__note { margin: 0; max-width: 62ch; font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }
.un__error { margin: 4px 0 0; font-size: var(--text-xs); color: var(--ripe-error-fg); }

.un__code {
  margin: 0;
  padding: var(--space-3);
  overflow-x: auto;
  background: var(--bg-inset);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-sm);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  line-height: 1.7;
  color: var(--fg);
}
.un__code code { font: inherit; background: none; border: 0; padding: 0; }

/* A project's version: one row each, the whole row picks it. */
.un__project {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  padding: 6px var(--space-2);
  margin: 0 calc(var(--space-2) * -1);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}
.un__project:hover { background: var(--bg-hover); }
.un__project-name { min-width: 0; font-size: var(--text-sm); font-weight: 560; color: var(--fg); overflow-wrap: anywhere; }
.un__project-version { margin-left: auto; flex: none; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-subtle); }
.un__project.is-on .un__project-version { color: var(--fg-muted); }
.un__bone { height: 28px; border-radius: var(--radius-sm); background: var(--bg-hover); }

.un__build { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); align-items: start; }
.un__build :deep(.field + .field) { margin-top: 0; }

.un__modules { display: grid; grid-template-columns: 1fr 1fr; gap: 2px var(--space-2); margin: 0; padding: 0; list-style: none; }
.un__module {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding: 4px var(--space-2);
  margin: 0 calc(var(--space-2) * -1);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  color: var(--fg);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}
.un__module:hover { background: var(--bg-hover); }

/* The component picker's tick and its round sibling: inset, filling with the accent. */
.un__check,
.un__radio {
  appearance: none;
  flex: none;
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  margin: 2px 0 0;
  background: var(--bg-inset);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-xs);
  cursor: inherit;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.un__radio { margin: 0; border-radius: 50%; }
.un__check::after {
  content: '';
  width: 7px;
  height: 4px;
  margin-top: -2px;
  border: solid var(--accent-fg);
  border-width: 0 0 1.75px 1.75px;
  rotate: -45deg;
  opacity: 0;
}
.un__radio::after { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--accent-fg); opacity: 0; }
.un__check:checked,
.un__radio:checked { background: var(--paint-accent); border-color: var(--accent); }
.un__check:checked::after,
.un__radio:checked::after { opacity: 1; }
.un__check:focus-visible,
.un__radio:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }

@media (prefers-reduced-motion: reduce) {
  .un__project, .un__module, .un__check, .un__radio { transition: none; }
}
</style>
