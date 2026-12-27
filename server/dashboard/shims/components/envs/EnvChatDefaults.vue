<script setup lang="ts">
/** Needs the desktop app: `SURFACE` keeps it off the page here. */
defineProps<{ hostId: string; instance: string; running: boolean }>()
defineEmits<{ close: [] }>()
</script>

<template><span hidden /></template>
