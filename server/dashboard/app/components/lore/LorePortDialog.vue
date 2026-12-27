<script setup lang="ts">
import { api } from '@/api/http'
import type { LoreStatus } from '@/api/types'

const props = defineProps<{ open: boolean; lore: LoreStatus }>()
const emit = defineEmits<{ close: []; done: [lore: LoreStatus] }>()
const { t } = useI18n()
const port = ref('')
const tried = ref(false)
const { busy, error, run } = useDo()
watch(() => props.open, (o) => { if (o) { port.value = String(props.lore.port); tried.value = false; error.value = null } })
const bad = computed(() => (tried.value && !(/^\d{1,5}$/.test(port.value) && +port.value >= 1 && +port.value <= 65535) ? t('dashboard.lore.portBad') : null))
async function save() {
  tried.value = true
  if (bad.value) return
  if (+port.value === props.lore.port) return emit('close')
  if (await run('port', async () => emit('done', await api<LoreStatus>('PUT', '/api/lore/settings', { port: +port.value })))) emit('close')
}
</script>

<template>
  <UiDialog :open="open" :title="t('dashboard.lore.port')" :width="440" :dismissible="!busy" @close="emit('close')">
    <form id="lore-port" class="lp" novalidate @submit.prevent="save">
      <UiField :label="t('dashboard.lore.port')" for="lore-port-n" :hint="t('dashboard.lore.portHint')" :error="bad">
        <UiInput id="lore-port-n" v-model.trim="port" inputmode="numeric" maxlength="5" :invalid="!!bad" />
      </UiField>
      <p v-if="lore.version" class="lp__n">{{ t('dashboard.lore.portNote') }}</p>
      <FormError :text="error" />
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="!!busy" @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="lore-port" :loading="!!busy">{{ t('dashboard.lore.save') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.lp { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.lp__n { margin: 0; color: var(--fg-muted); text-wrap: pretty; }
</style>
