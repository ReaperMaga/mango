<script setup lang="ts">
/**
 * The folder, always this one shape: filled for a folder that holds something (a project, a folder in a tree),
 * its outline for an action on one (`line`), with a plus for a new one (`plus`).
 */
defineProps<{ line?: boolean; plus?: boolean }>()
</script>

<template>
  <svg class="folder" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <template v-if="line || plus">
      <path d="M2 4.4c0-.77.63-1.4 1.4-1.4h2.5c.37 0 .73.15.99.41l1.09 1.09h4.62c.77 0 1.4.63 1.4 1.4v5.7c0 .77-.63 1.4-1.4 1.4H3.4c-.77 0-1.4-.63-1.4-1.4z" fill="none" stroke="currentColor" stroke-width="1.17" stroke-linejoin="round" />
      <path v-if="plus" d="M8 7v4M6 9h4" fill="none" stroke="currentColor" stroke-width="1.17" stroke-linecap="round" />
    </template>
    <path v-else fill="currentColor" d="M1.5 4.25C1.5 3.28 2.28 2.5 3.25 2.5h2.6c.46 0 .9.18 1.24.51l.98.99h4.68c.97 0 1.75.78 1.75 1.75v6c0 .97-.78 1.75-1.75 1.75h-9.5c-.97 0-1.75-.78-1.75-1.75z" />
  </svg>
</template>
