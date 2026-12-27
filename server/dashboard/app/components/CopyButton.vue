<script setup lang="ts">
import { Check, Copy } from 'lucide-vue-next'
import { copyText } from '~/utils/clipboard'

/** Copies something and says so for a moment. `what`: its name, for the label. */
const props = defineProps<{ value: string; what: string }>()
const { t } = useI18n()
const done = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
async function copy() {
  if (!await copyText(props.value)) return
  done.value = true
  clearTimeout(timer)
  timer = setTimeout(() => { done.value = false }, 1600)
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <UiIconButton size="sm" :label="done ? t('dashboard.state.copied') : t('dashboard.state.copy', { what })" @click="copy"><Check v-if="done" class="cb__ok" /><Copy v-else /></UiIconButton>
</template>

<style scoped>
.cb__ok { color: var(--ripe-done-fg); }
</style>
