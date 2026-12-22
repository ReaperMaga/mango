<script setup lang="ts">
import { ChevronRight, HardDrive, Layers } from 'lucide-vue-next'
import { type EnvAt, placeOf } from '~/composables/envActions'
import { envWord, projectsAt } from '~/composables/envView'
import { envLabels } from '~/composables/envProjects'
import { useEnvironments } from '~/stores/environments'
import { useSettingsMatch } from '~/composables/settingsSearch'

/** One environment in a list: its name, the projects in it, and one state. `kid`: under its server, on the tree line. */
const props = defineProps<{ at: EnvAt; detail?: string; kid?: boolean; first?: boolean }>()

const envs = useEnvironments()
const single = computed(() => !!envs.host(props.at.hostId)?.machine)
const name = computed(() => envLabels(props.at.hostId, props.at.instance).label)
const detail = computed(() => props.detail ?? projectsAt(props.at).map(p => p.name).join(', '))
const word = computed(() => envWord(props.at))
const { shown } = useSettingsMatch(() => [name.value, detail.value])
</script>

<template>
  <button
    v-show="shown"
    type="button"
    class="m-it is-go"
    :class="{ 'is-kid': kid }"
    :style="kid ? { '--d': 1 } : undefined"
    :data-row="placeOf(at)"
    @click="envs.select(at.hostId, at.instance)"
  >
    <UiTreeLines v-if="kid" :first="first" />
    <HardDrive v-if="single" aria-hidden="true" /><Layers v-else aria-hidden="true" />
    <span class="m-cut">{{ name }}</span>
    <span class="m-it__d m-cut" :title="detail || undefined">{{ detail }}</span>
    <span class="m-it__e"><UiStatus :tone="word.tone">{{ word.label }}</UiStatus><ChevronRight aria-hidden="true" /></span>
  </button>
</template>
