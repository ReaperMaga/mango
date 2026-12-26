<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'

/** One quiet line where a Lore server used to be set up: they are installed on Mango Server now, whose page it leads to. */
const emit = defineEmits<{ go: [] }>()

const { t } = useI18n()
const ws = useWorkspace()
function go() {
  emit('go')
  ws.openSettings('server')
}
</script>

<template>
  <span class="lore-on">
    <i18n-t keypath="lore.onServer" scope="global">
      <template #server><button type="button" class="lore-on__a" @click="go">{{ t('settings.nav.server') }}</button></template>
    </i18n-t>
  </span>
</template>

<style scoped>
.lore-on { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.lore-on__a { font: inherit; color: var(--fg); border-radius: var(--radius-xs); text-decoration: underline; text-underline-offset: 3px; }
</style>
