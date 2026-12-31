<script setup lang="ts">
/** A longer text cut to a few lines, with a way to all of it when there is more. The slot draws the text when it is more than text. */
const props = defineProps<{ text: string; lines: number; markdown?: boolean }>()
const { t } = useI18n()
const body = ref<HTMLElement | null>(null)
const open = ref(false)
const more = ref(false)
let seen: ResizeObserver | undefined
onMounted(() => {
  const look = () => { if (body.value && !open.value) more.value = body.value.scrollHeight > body.value.clientHeight + 2 }
  seen = new ResizeObserver(look)
  if (body.value) seen.observe(body.value)
  watch(() => props.text, () => { open.value = false; void nextTick(look) })
})
onBeforeUnmount(() => seen?.disconnect())
</script>

<template>
  <div class="fo">
    <div ref="body" class="fo__b selectable" :class="{ 'is-cut': !open, 'is-more': more && !open, 'is-text': !markdown }" :style="{ '--n': lines }">
      <slot><ChatMarkdown v-if="markdown" :text="text" /><template v-else>{{ text }}</template></slot>
    </div>
    <button v-if="more" type="button" class="fo__m m-small" :aria-expanded="open" @click="open = !open">{{ t(open ? 'slices.less' : 'slices.allOfIt') }}</button>
  </div>
</template>

<style scoped>
.fo__b { overflow-wrap: anywhere; }
.fo__b.is-text { white-space: pre-wrap; }
.fo__b.is-cut { max-height: calc(var(--n) * var(--fold-line, var(--lh-lg))); overflow: hidden; }
/* Paragraphs and lists have gaps, so the cut can fall into a line: it fades out instead. */
.fo__b.is-more { mask-image: linear-gradient(to bottom, var(--fg) calc(100% - var(--fold-line, var(--lh-lg))), transparent); }
.fo__m { margin-top: 4px; color: var(--fg-subtle); }
.fo__m:hover { color: var(--fg); }
</style>
