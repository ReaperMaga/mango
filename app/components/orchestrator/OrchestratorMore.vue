<script setup lang="ts">
import { Ellipsis } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'

/** The ⋯ at the end of a label or a row, with what else can be done with it. */
defineProps<{ items: MenuItem[]; label: string }>()
</script>

<template>
  <UiMenu :items="items" placement="bottom-end" :width="240" :label="label">
    <template #default="{ toggle, open }"><UiIconButton :label="label" aria-haspopup="menu" :aria-expanded="open" @click.stop="toggle"><Ellipsis /></UiIconButton></template>
  </UiMenu>
</template>
