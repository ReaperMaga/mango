<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'

/** A part of a form most people leave as it is: a field that says what it holds and opens to change it. */
defineProps<{ label: string; summary: string }>()
const open = defineModel<boolean>('open', { default: false })
const id = useId()
</script>

<template>
  <UiField :label="label" :for="id">
    <div class="fold" :class="{ 'is-open': open }">
      <button :id="id" type="button" class="fold__h" :aria-expanded="open" @click="open = !open">
        <span class="m-cut">{{ summary }}</span><ChevronDown aria-hidden="true" />
      </button>
      <div v-show="open" class="fold__b"><slot /></div>
    </div>
  </UiField>
</template>

<style scoped>
.fold { border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg-inset); }
.fold:hover { border-color: var(--line-strong); }
.fold__h { display: grid; grid-template-columns: minmax(0, 1fr) 16px; gap: 8px; align-items: center; width: 100%; height: calc(var(--h-ctl) - 2px); padding: 0 7px; border-radius: var(--radius-sm); text-align: left; }
.fold__h svg { width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.is-open .fold__h svg { transform: rotate(180deg); }
.fold__b { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 12px 11px; border-top: 1px solid var(--line-soft); }
</style>
