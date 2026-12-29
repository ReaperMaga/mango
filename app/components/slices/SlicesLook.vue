<script setup lang="ts">
import { Armchair, List } from 'lucide-vue-next'

/** The list or the office: two ways to look at a run while it is built. */
const { t } = useI18n()
</script>

<template>
  <div class="lo" role="group" :aria-label="t('slices.office.view')">
    <UiIconButton :label="t('slices.office.list')" :active="slicesView.look === 'list'" @click="slicesView.look = 'list'"><List /></UiIconButton>
    <UiIconButton :label="t('slices.office.office')" :active="slicesView.look === 'office'" @click="slicesView.look = 'office'"><Armchair /></UiIconButton>
  </div>
</template>

<style scoped>
.lo { display: flex; flex: none; gap: 2px; }
</style>
