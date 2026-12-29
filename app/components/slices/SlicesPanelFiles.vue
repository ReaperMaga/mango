<script setup lang="ts">
import { shownPath, type ChangeDetail } from '~/slices/detail'

/** The files of a slice's change. A click opens that file's diff. */
const props = defineProps<{ change: ChangeDetail }>()
defineEmits<{ open: [path: string] }>()
const { t } = useI18n()
/** Enough to see what it is about; more are a click away. */
const FEW = 12
const all = ref(false)
const cut = computed(() => props.change.files.length > FEW + 2 && !all.value)
const rows = computed(() => (cut.value ? props.change.files.slice(0, FEW) : props.change.files).map(f => {
  const at = f.path.lastIndexOf('/') + 1
  return { ...f, shown: shownPath(f.path), name: shownPath(f.path.slice(at)), dir: shownPath(f.path.slice(0, Math.max(0, at - 1))) }
}))
</script>

<template>
  <ul class="ff">
    <li v-for="f in rows" :key="f.path">
      <button type="button" class="m-row m-row--flat" :title="f.shown" @click="$emit('open', f.path)">
        <span class="ff__m"><span class="ff__n m-cut" :class="{ 'is-gone': f.kind === 'deleted' }">{{ f.name }}</span><span v-if="f.dir" class="ff__d m-small m-quiet"><bdi>{{ f.dir }}</bdi></span></span>
        <span class="m-row__e ff__e tabular"><span v-if="f.added" class="ff__add">+{{ f.added }}</span><span v-if="f.removed" class="ff__del">−{{ f.removed }}</span></span>
      </button>
    </li>
  </ul>
  <button v-if="cut" type="button" class="m-row m-row--flat m-row--end0 m-quiet" @click="all = true">{{ t('slices.side.allFiles', { n: change.files.length }, change.files.length) }}</button>
  <p v-if="change.left.length" class="m-note m-small">{{ t('slices.side.left', { files: change.left.map(shownPath).join(', ') }) }}</p>
</template>

<style scoped>
.ff { margin: 0; padding: 0; list-style: none; }
.ff__m { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.ff__n { flex: 0 1 auto; max-width: 100%; }
.ff__n.is-gone { text-decoration: line-through; }
/* The end of a folder says more than its beginning: it is cut at the front, and its own order of letters stays. */
.ff__d { flex: 0 1000 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; }
.ff__e { gap: 6px; }
.ff__add { color: var(--diff-add-fg); }
.ff__del { color: var(--diff-del-fg); }
</style>
