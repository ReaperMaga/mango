<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type { EnvComponentId, EnvVersions } from '~/types/ipc'
import { INSTALLABLE, isAgentTool, TOOL_ORDER } from '~/composables/envView'
import { ENV_COMPONENTS, effectiveComponents, envComponentName, envDefaultVersion } from '~/stores/environments'
import { SURFACE } from '~/utils/surface'
import SettingsLoreOnServer from '~/components/settings/SettingsLoreOnServer.vue'
import EnvVersionPicker from './EnvVersionPicker.vue'

/**
 * The agents and tools to install, to tick: the same list for a new environment, a new machine and one that exists
 * (`installed`: those are ticked and stay). Ticking one ticks what it needs, which then can't be unticked by itself;
 * Node.js and Java have a version to pick. `machine` adds what only a single machine can have.
 */
const props = defineProps<{ machine?: boolean; installed?: readonly EnvComponentId[] }>()
/** `away`: a link in it leads to another page of Settings; the dialog around it closes. */
const emit = defineEmits<{ away: [] }>()
const picked = defineModel<Set<EnvComponentId>>('picked', { required: true })
const versions = defineModel<EnvVersions>('versions', { required: true })

const { t } = useI18n()
const effective = computed(() => new Set(effectiveComponents(picked.value)))
const has = (id: EnvComponentId) => !!props.installed?.includes(id)
const groups = computed(() => {
  const all = TOOL_ORDER.filter(id => (has(id) || INSTALLABLE.includes(id)) && (props.machine || !ENV_COMPONENTS.find(c => c.id === id)?.machineOnly))
  return [
    { title: t('envs.kit.agents'), ids: all.filter(isAgentTool) },
    { title: t('envs.kit.tools'), ids: all.filter(id => !isAgentTool(id)) },
  ]
})

/** The ticked tool that needs this one, if any. */
function neededBy(id: EnvComponentId): string | null {
  const by = ENV_COMPONENTS.find(c => c.id !== id && effective.value.has(c.id) && c.requires.includes(id))
  return by ? envComponentName(by.id) : null
}
/** Its place is taken by what is there already (the two desktops share their ports). */
const blocked = (id: EnvComponentId) => {
  const other = ENV_COMPONENTS.find(c => c.id === id)?.excludes
  return !!other && has(other)
}
const line = (id: EnvComponentId) => {
  if (has(id)) return t('envs.common.installed')
  const by = neededBy(id)
  return by ? t('envs.create.neededBy', { name: by }) : t(`envs.components.${id}.description`)
}
function toggle(id: EnvComponentId) {
  const next = new Set(picked.value)
  if (next.has(id)) next.delete(id)
  else {
    next.add(id)
    const other = ENV_COMPONENTS.find(c => c.id === id)?.excludes
    if (other) next.delete(other)
  }
  picked.value = next
}
function setVersion(id: EnvComponentId, v: string | null) {
  const { [id]: _was, ...rest } = versions.value
  versions.value = v ? { ...rest, [id]: v } : rest
}
const versionLabel = (id: EnvComponentId) => versions.value[id] ?? envDefaultVersion(id)
</script>

<template>
  <div class="pick">
    <fieldset v-for="g in groups" :key="g.title" class="pick__set">
      <legend class="pick__h">{{ g.title }}</legend>
      <ul class="pick__g">
        <li v-for="id in g.ids" :key="id">
          <UiCheckbox :model-value="has(id) || effective.has(id)" :disabled="has(id) || blocked(id) || !!neededBy(id)" :hint="line(id)" :aria-label="envComponentName(id)" @update:model-value="toggle(id)">
            {{ envComponentName(id) }}
          </UiCheckbox>
          <!-- Beside the label, not in it: a press on it must not tick the box. -->
          <EnvVersionPicker
            v-if="!has(id) && effective.has(id) && ENV_COMPONENTS.find(c => c.id === id)?.versioned"
            class="pick__v"
            :component="id"
            :name="envComponentName(id)"
            :selected="versions[id] ?? null"
            allow-default
            @pick="v => setVersion(id, v)"
          >
            <template #default="{ toggle: show, open }">
              <button type="button" aria-haspopup="dialog" :aria-expanded="open" :aria-label="t('envs.create.versionLabel', { name: envComponentName(id), version: versionLabel(id) })" @click="show">
                {{ versionLabel(id) }}<ChevronDown aria-hidden="true" />
              </button>
            </template>
          </EnvVersionPicker>
        </li>
      </ul>
    </fieldset>
    <SettingsLoreOnServer v-if="SURFACE.loreClient" class="pick__note" @go="emit('away')" />
  </div>
</template>

<style scoped>
.pick { display: grid; gap: 16px; }
.pick__set { min-width: 0; margin: 0; padding: 0; border: 0; }
.pick__h { margin-bottom: 8px; padding: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.pick__g { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 16px; margin: 0; padding: 0; list-style: none; }
.pick__g li { position: relative; display: flex; align-items: flex-start; gap: 6px; }
.pick__g li > :first-child { flex: 0 1 auto; }
.pick__note { margin: 0; }
.pick__v { position: absolute; right: 0; top: 2px; }
.pick__v button { display: inline-flex; align-items: center; gap: 2px; border-radius: var(--radius-xs); font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); white-space: nowrap; }
.pick__v button:hover { color: var(--fg); }
.pick__v svg { width: 12px; height: 12px; stroke-width: 1.75; }
</style>
