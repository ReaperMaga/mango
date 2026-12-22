<script setup lang="ts">
import { X } from 'lucide-vue-next'
import UiButton from '~/components/ui/UiButton.vue'
import IconButton from '~/components/ui/IconButton.vue'
import { t } from '~/i18n'
import type { LineChange } from '~/utils/lineDiff'

/**
 * What a change marker in the editor's gutter stands for, opened under the change: the lines as
 * they were committed, and Revert to put them back (one undo step). Rendered into a Monaco view zone,
 * outside the app's tree: `useI18n` has no app to ask there.
 */
const props = defineProps<{ change: LineChange; lineHeight: number; maxLines: number }>()
const emit = defineEmits<{ revert: []; close: [] }>()

const title = computed(() => {
  const c = props.change
  if (c.kind === 'add') return t('files.peek.added', c.count)
  if (c.kind === 'del') return t('files.peek.removed', c.old.length)
  return t('files.peek.changed', c.count)
})
</script>

<template>
  <div class="peek" :style="{ '--lh': `${lineHeight}px`, '--rows': Math.min(change.old.length, maxLines) }" @mousedown.stop @keydown.esc.stop="emit('close')">
    <div class="peek__head">
      <span class="peek__title">{{ title }}</span>
      <UiButton size="sm" variant="ghost" :title="t('files.peek.revertTitle')" @click="emit('revert')">{{ t('files.peek.revert') }}</UiButton>
      <IconButton :label="t('files.peek.closeTitle')" @click="emit('close')"><X /></IconButton>
    </div>
    <div v-if="change.old.length" class="peek__old selectable" role="table" :aria-label="t('files.peek.lines')">
      <div v-for="(l, i) in change.old" :key="i" class="peek__line" role="row">
        <span class="peek__sign" aria-hidden="true">−</span><span class="peek__text">{{ l || ' ' }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.peek { box-sizing: border-box; display: flex; flex-direction: column; height: 100%; margin-right: 16px; border: 1px solid var(--line); border-radius: var(--radius-lg); background: var(--bg-canvas); overflow: hidden; font-family: var(--font-ui); cursor: default; }
.peek__head { flex: none; display: flex; align-items: center; gap: 2px; height: 30px; padding: 0 2px 0 16px; }
.peek__title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); color: var(--fg-muted); }
.peek__old { flex: 1; min-height: 0; overflow: auto; border-top: 1px solid var(--line-soft); font: 400 var(--text-code)/var(--lh) var(--font-mono); font-variant-ligatures: none; }
.peek__line { display: flex; min-width: max-content; padding-right: 16px; white-space: pre; background: var(--diff-del-bg); }
.peek__sign { flex: none; width: 32px; padding-left: 16px; color: var(--diff-del-fg); user-select: none; }
.peek__text { color: var(--fg); }
</style>
