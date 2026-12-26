<script setup lang="ts">
import { api } from '@/api/http'
import type { LoreStatus } from '@/api/types'

/** Removing the Lore server: its data stays unless someone picks otherwise, each time anew. */
const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: []; done: [lore: LoreStatus] }>()
const { t } = useI18n()
const data = ref<'keep' | 'delete'>('keep')
const { busy, error, run } = useDo()
watch(() => props.open, (o) => { if (o) { data.value = 'keep'; error.value = null } })
async function remove() {
  if (await run('remove', async () => emit('done', await api<LoreStatus>('POST', '/api/lore/remove', { deleteData: data.value === 'delete' })))) emit('close')
}
</script>

<template>
  <UiDialog :open="open" :title="t('dashboard.lore.removeTitle')" :width="440" :dismissible="!busy" @close="emit('close')">
    <p class="lr">{{ t('dashboard.lore.removeBody') }}</p>
    <div class="lr__c" role="radiogroup" :aria-label="t('dashboard.lore.data')">
      <UiRadio v-model="data" value="keep" name="lore-data" :label="t('dashboard.lore.keepData')" :hint="t('dashboard.lore.keepDataHint')" />
      <UiRadio v-model="data" value="delete" name="lore-data" :label="t('dashboard.lore.deleteData')" :hint="t('dashboard.lore.deleteDataHint')" />
    </div>
    <FormError :text="error" />
    <template #footer>
      <UiButton variant="ghost" :disabled="!!busy" data-autofocus @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="danger-solid" :loading="!!busy" @click="remove">{{ data === 'delete' ? t('dashboard.lore.removeDeleteAction') : t('dashboard.lore.removeAction') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.lr { color: var(--fg-muted); text-wrap: pretty; }
.lr__c { display: grid; gap: 12px; }
</style>
