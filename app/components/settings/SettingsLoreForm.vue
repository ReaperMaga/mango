<script setup lang="ts">
import type { LoreServer } from '~/types/ipc'
import { loreServerProblem, normalizeLoreServer } from '~/utils/lore'

/**
 * A Lore server's name and address, for adding one (the last row of Settings > Version control > Lore) or
 * changing it under its row. Checks the address as it is typed the way the backend does; the
 * backend's own refusal comes in as `error`.
 */
const props = defineProps<{
  /** The entry being changed; null to add one. */
  server: LoreServer | null
  /** All saved servers, to catch a second entry for one address. */
  list: LoreServer[]
  saving: boolean
  /** What the backend said when saving failed. */
  error: string | null
}>()
const emit = defineEmits<{ save: [name: string, url: string]; cancel: []; edit: [] }>()

const { t } = useI18n()
const name = ref(props.server?.name ?? '')
const url = ref(props.server?.url ?? '')
const touched = ref(false)
const id = useId()
const nameInput = ref<{ focus: () => void } | null>(null)
const urlInput = ref<{ focus: () => void } | null>(null)

const problem = computed(() => loreServerProblem(url.value, props.list, props.server?.id ?? null))
const shown = computed(() => props.error ?? (touched.value ? problem.value : null))

function submit() {
  touched.value = true
  if (problem.value) {
    urlInput.value?.focus()
    return
  }
  emit('save', name.value.trim(), normalizeLoreServer(url.value)!)
}

defineExpose({ focus: () => nameInput.value?.focus() })
</script>

<template>
  <form class="lf" novalidate @submit.prevent="submit" @keydown.esc.stop.prevent="emit('cancel')">
    <UiField :label="t('lore.servers.name')" :for="`${id}-name`">
      <UiInput :id="`${id}-name`" ref="nameInput" v-model="name" maxlength="80" @update:model-value="emit('edit')" />
    </UiField>
    <UiField :label="t('lore.servers.url')" :for="`${id}-url`" :error="shown" :hint="t('lore.servers.urlHint')">
      <UiInput :id="`${id}-url`" ref="urlInput" v-model="url" mono autocapitalize="off" placeholder="lore://lore.example.com" :invalid="!!shown" @update:model-value="emit('edit')" @blur="url && (touched = true)" />
    </UiField>
    <div class="lf__end">
      <UiButton variant="ghost" @click="emit('cancel')">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" :loading="saving">{{ server ? t('lore.servers.save') : t('lore.servers.addAction') }}</UiButton>
    </div>
  </form>
</template>

<style scoped>
.lf { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
.lf__end { grid-column: 1 / -1; display: flex; justify-content: flex-end; gap: 8px; }
</style>
