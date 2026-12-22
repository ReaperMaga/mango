<script setup lang="ts">
import { Columns2 } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'

/** The diff layout switch in a diff pane's header: side by side or one column, remembered for every diff. */
const { t } = useI18n()
const ws = useWorkspace()

function toggle() {
  ws.diffView = ws.diffView === 'split' ? 'unified' : 'split'
  ws.persist()
}
</script>

<template>
  <UiIconButton :label="t('git.diff.split')" :active="ws.diffView === 'split'" @click="toggle"><Columns2 /></UiIconButton>
</template>
