<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import type { UploadFile } from '../data/source.ts'
import { useHost } from '../ui/host.ts'

/** A box that takes files from outside while it stands for a folder. The innermost such box gets them, so the tab around it does not. */
const props = defineProps<{ takes: boolean }>()
const emit = defineEmits<{ held: [inside: boolean]; files: [files: UploadFile[]] }>()
const host = useHost()
const el = ref<HTMLElement | null>(null)
let zone: { dispose(): void } | null = null
function stop() {
  zone?.dispose()
  zone = null
}
watch([el, () => props.takes], ([box, takes]) => {
  stop()
  if (box && takes) zone = host.onDrop(box, { over: inside => emit('held', inside), drop: files => emit('files', files) })
}, { flush: 'post' })
onBeforeUnmount(stop)
</script>

<template><div ref="el"><slot /></div></template>
