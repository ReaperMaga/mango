<script setup lang="ts">
import { fileLook } from '~/plugin-host/fileHooks'

/** Files as a plain list (found by name, or only the changed ones): the name, its folder, and how it changed. */
export interface FoundFile { path: string; word: string | null; tone: string }
const props = defineProps<{ project: string; files: FoundFile[]; current: string | null; label: string }>()
const emit = defineEmits<{ open: [path: string, pin: boolean]; context: [path: string, event: MouseEvent]; press: [path: string, event: PointerEvent]; leave: [] }>()

const root = ref<HTMLElement | null>(null)
const rows = computed(() => props.files.map((f) => {
  const cut = f.path.lastIndexOf('/')
  const name = f.path.slice(cut + 1)
  return { ...f, name, dir: cut > 0 ? f.path.slice(0, cut) : '', icon: fileLook({ projectPath: props.project, path: f.path, name, isDir: false, open: false }).icon }
}))
function focus(i: number) {
  const all = root.value?.querySelectorAll<HTMLElement>('.m-row')
  if (i < 0) return emit('leave')
  all?.[Math.min(i, all.length - 1)]?.focus()
}
function onKey(e: KeyboardEvent, i: number) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  focus(i + (e.key === 'ArrowDown' ? 1 : -1))
}
defineExpose({ focusFirst: () => focus(0) })
</script>

<template>
  <div ref="root" role="group" :aria-label="label">
    <button
      v-for="(f, i) in rows"
      :key="f.path"
      type="button"
      class="m-row"
      :class="{ 'is-on': f.path === current }"
      :title="f.path"
      @click="emit('open', f.path, false)"
      @dblclick="emit('open', f.path, true)"
      @pointerdown="emit('press', f.path, $event)"
      @contextmenu.prevent="emit('context', f.path, $event)"
      @keydown="onKey($event, i)"
    >
      <component :is="f.icon" aria-hidden="true" />
      <span class="m-row__t"><span class="m-cut ff__name">{{ f.name }}</span><span v-if="f.dir" class="ff__dir"><bdi>{{ f.dir }}</bdi></span></span>
      <span class="m-row__e"><span v-if="f.word" :class="f.tone">{{ f.word }}</span></span>
    </button>
  </div>
</template>

<style scoped>
.ff__name { color: var(--fg); }
.ff__dir { flex: 1 1 0; min-width: 0; direction: rtl; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-xs); color: var(--fg-subtle); }
</style>
