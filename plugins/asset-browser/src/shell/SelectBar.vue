<script setup lang="ts">
import { ref } from 'vue'
import type { Entry } from '../model.ts'
import { strings } from '../strings.ts'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import type { Actions } from './actions.ts'

/** Over the files while several are selected with a finger, where the header was: how many, and what can be done with them. */
defineProps<{ entries: Entry[]; actions: Actions }>()
const emit = defineEmits<{ close: []; all: []; menu: [at: HTMLElement] }>()
const { IconButton } = useHost().components
const more = ref<{ $el: HTMLElement } | null>(null)
</script>

<template>
  <header class="m-bar">
    <component :is="IconButton" :label="strings.endSelecting" @click="emit('close')"><Icon name="x" /></component>
    <span class="ab-several m-name tabular" role="status">{{ strings.selected(entries.length) }}</span>
    <div class="m-bar__e">
      <component :is="IconButton" :label="strings.selectAll" @click="emit('all')"><Icon name="check-check" /></component>
      <component :is="IconButton" :label="strings.save" :disabled="!entries.length" :aria-haspopup="actions.savesTo()" @click="actions.saveFrom($event.currentTarget, entries)"><Icon name="download" /></component>
      <component :is="IconButton" ref="more" :label="strings.more" :disabled="!entries.length" aria-haspopup="menu" @click="more && emit('menu', more.$el)"><Icon name="ellipsis" /></component>
    </div>
  </header>
</template>

<style scoped>
.ab-several { margin-left: 6px; }
</style>
