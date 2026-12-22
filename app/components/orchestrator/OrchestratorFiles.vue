<script setup lang="ts">
import type { Orchestration, RunChanges } from '~/types/orchestration'
import { baseName } from '~/utils/paths'
import { splitPatch } from '~/utils/runWorkspace'

/** The files a step or a phase changed: each opens its diff. */
const props = defineProps<{ run: Orchestration; phase: string; task?: string; changes?: RunChanges }>()
const { t } = useI18n()
const MAX = 12
const files = computed(() => {
  if (!props.changes) return []
  const patches = splitPatch(props.changes)
  return [...new Set([...props.changes.files, ...patches.flatMap(p => p.file ?? [])])].map(path => {
    const patch = patches.find(p => p.file === path)?.patch ?? ''
    const kind = /^new file mode /m.test(patch) ? 'A' : /^deleted file mode /m.test(patch) ? 'D' : 'M'
    return { path, name: baseName(path), folder: path.slice(0, -baseName(path).length).replace(/[\\/]$/, ''), kind }
  })
})
const all = ref(false)
const tone = { A: 'is-done', D: 'is-fail', M: 'is-run' } as Record<string, string>
</script>

<template>
  <template v-if="files.length">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('runUI.changes') }}</h3><span class="tabular">{{ files.length }}</span></div>
    <button v-for="f in all ? files : files.slice(0, MAX)" :key="f.path" type="button" class="m-row m-row--flat" :title="f.path" @click="openChanges(run, { phase, task, path: f.path })">
      <span class="m-row__t"><span class="fs__n">{{ f.name }}</span><span class="m-small m-quiet m-cut">{{ f.folder }}</span></span>
      <span class="m-row__e"><span :class="tone[f.kind]">{{ f.kind }}</span></span>
    </button>
    <button v-if="!all && files.length > MAX" type="button" class="m-row m-row--flat m-row--end0" @click="all = true"><span>{{ t('orchestrator.overview.showAll', { n: files.length }) }}</span></button>
  </template>
</template>

<style scoped>
.fs__n { flex: none; max-width: 100%; overflow: hidden; text-overflow: ellipsis; color: var(--fg); }
</style>
