<script setup lang="ts">
import type { Component } from 'vue'
import type { Attachment } from '~/types/chat'

/** Something said between the phases of a run: the person's words, and under them the answer. Long ones open on a click. */
const props = defineProps<{ note: { id: string; icon: Component; text: string; under: string; act?: () => void; files: Attachment[] }; open: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
const long = computed(() => props.note.text.length + props.note.under.length > 90 || (props.note.text + props.note.under).includes('\n'))
const pressable = computed(() => !props.note.files.length && (!!props.note.act || long.value))
const whole = computed(() => props.open || !!props.note.files.length)
function press() {
  if (props.note.act) props.note.act()
  else if (long.value && !getSelection()?.toString()) emit('toggle')
}
</script>

<template>
  <component :is="pressable ? 'button' : 'div'" :type="pressable ? 'button' : undefined" class="sp sp--two" data-main="done" :aria-expanded="pressable && !note.act ? open : undefined" @click="press">
    <span class="sp__i"><component :is="note.icon" /></span>
    <span class="sp__m">
      <span class="sp__t selectable" :class="{ 'm-cut': !whole }">{{ note.text }}</span>
      <ChatAttachmentList v-if="note.files.length" class="note__files" :attachments="note.files" />
      <span class="note__under selectable" :class="{ 'm-cut': !whole }">{{ note.under }}</span>
    </span>
  </component>
</template>

<style scoped>
.sp__t { white-space: pre-wrap; }
.sp__t.m-cut, .note__under.m-cut { white-space: nowrap; }
.note__under { display: block; white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.note__files { padding: 4px 0; }
</style>
