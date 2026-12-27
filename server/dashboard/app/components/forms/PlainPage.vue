<script setup lang="ts">
/** A page before signing in: its title, a sentence, then fields one under the other and one thing to do. */
defineProps<{ title: string; text?: string | null }>()
defineEmits<{ submit: [] }>()
</script>

<template>
  <form class="pp" novalidate @submit.prevent="$emit('submit')">
    <header>
      <h1 class="m-h1" data-page-title tabindex="-1">{{ title }}</h1>
      <p v-if="text || $slots.text"><slot name="text">{{ text }}</slot></p>
    </header>
    <slot />
  </form>
</template>

<style scoped>
.pp { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.pp header { margin-bottom: 8px; }
.pp header p { margin: 4px 0 0; color: var(--fg-muted); text-wrap: pretty; overflow-wrap: anywhere; }
</style>
