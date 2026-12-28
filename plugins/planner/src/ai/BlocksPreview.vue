<script setup lang="ts">
import { ref } from 'vue'
import { usePlanner } from '../context.ts'
import Icon from '../ui/Icon.vue'
import type { Block } from './draft.ts'

defineProps<{ blocks: Block[] }>()
const { Markdown, Checkbox, Textarea, IconButton } = usePlanner().mango.ui.components
const editing = ref<number>()
</script>

<template>
  <div class="blocks">
    <div v-for="(block,i) in blocks" :key="i" class="block">
      <Checkbox v-model="block.include" :aria-label="'Include block ' + (i+1)" />
      <Textarea v-if="editing === i" v-model="block.text" :aria-label="'Block ' + (i+1)" :rows="2" :grow="8"
        @keydown.ctrl.enter.prevent="editing = undefined" @keydown.meta.enter.prevent="editing = undefined" />
      <div v-else inert class="preview" :class="{ skipped: !block.include }">
        <span v-if="block.text.includes('![')">{{ block.text }}</span>
        <Markdown v-else :text="block.text" />
      </div>
      <IconButton :label="(editing === i ? 'Finish editing block ' : 'Edit block ') + (i+1)"
        @click="editing = editing === i ? undefined : i">
        <Icon :name="editing === i ? 'check' : 'pencil'" />
      </IconButton>
    </div>
  </div>
</template>

<style scoped>
.blocks { display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr); }
.block { display: grid; grid-template-columns: 16px minmax(0, 1fr) 28px; align-items: start; gap: 12px; }
.block > :first-child { margin-top: 6px; }
.preview { overflow-wrap: anywhere; min-width: 0; overflow-x: auto; padding-top: 4px; }
.skipped { opacity: 0.5; }
</style>
