<script setup lang="ts">
import type { CommandRun } from '~/types/slices'
import { outputOf } from '~/slices/detail'

/** The end of what a command printed, with a way to all that was kept of it. Plain text, whatever is in it. */
const props = defineProps<{ run: CommandRun }>()
const { t } = useI18n()
const open = ref(false)
const text = computed(() => outputOf(props.run, 10))
const box = ref<HTMLElement>()
/* The end is what counts, also when long lines wrap. */
watch([() => props.run.output, open], () => { if (box.value) box.value.scrollTop = box.value.scrollHeight }, { flush: 'post' })
onMounted(() => { if (box.value) box.value.scrollTop = box.value.scrollHeight })
</script>

<template>
  <div class="so">
    <pre v-if="text.all" ref="box" class="m-code m-code--in so__b selectable" :class="{ 'is-open': open }" tabindex="0">{{ open ? text.all : text.end ?? text.all }}</pre>
    <p v-else class="m-small m-quiet so__none">{{ t('slices.side.noOutput') }}</p>
    <button v-if="text.end !== null" type="button" class="so__m m-small" :aria-expanded="open" @click="open = !open">{{ t(open ? 'slices.less' : 'slices.allOfIt') }}</button>
  </div>
</template>

<style scoped>
.so__b { margin: 0; max-height: 216px; }
.so__b.is-open { max-height: 60vh; }
.so__none { margin: 0; }
.so__m { margin-top: 4px; color: var(--fg-subtle); }
.so__m:hover { color: var(--fg); }
</style>
