<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { shownPath, sliceDetail, type FindingRow } from '~/slices/detail'
import { useThreads } from '~/stores/threads'
import { commitDiffTabId } from '~/utils/commitDiffTabs'

/** One problem a reviewer found, and behind it what is wrong and where, how it shows, what guards it, and what its builder says. */
const props = defineProps<{ run: SliceRun; slice: string; row: FindingRow; /** The slice it is in, where that is not clear from where it stands. */ of?: string }>()
const threads = useThreads()
const { t, settled } = useSliceWords(() => props.run.projectPath)
const { go } = useSliceActs(() => props.run)
const f = computed(() => props.row.finding)
const where = computed(() => (f.value.file ? shownPath(f.value.file) + (f.value.line ? `:${f.value.line}` : '') : ''))
/** Its file's diff can be shown while the file is in the slice's change. */
const change = computed(() => {
  const c = sliceDetail(props.run, props.slice)?.change
  return c?.files.some(x => x.path === f.value.file) ? c : null
})
/** That it is open, or fixed, says the list it is in. */
const note = computed(() => [props.of, f.value.state === 'accepted' || f.value.state === 'dismissed' ? settled(props.row) : ''].filter(Boolean).join(' · '))
const small = computed(() => f.value.severity === 'minor' && f.value.state !== 'fixed' && f.value.state !== 'dismissed')
</script>

<template>
  <SlicesPanelRow :title="f.title" :note="note || undefined" :aside="small ? t('slices.side.minor') : undefined">
    <div class="fi">
      <ChatMarkdown v-if="f.detail" class="selectable" :text="f.detail" />
      <template v-if="where">
        <button v-if="change" type="button" class="fi__f" @click="threads.show(commitDiffTabId(run.projectPath, change.commit, f.file!))"><code>{{ where }}</code></button>
        <code v-else class="fi__w selectable">{{ where }}</code>
      </template>
      <div v-if="f.proof"><h4>{{ t('slices.side.proof') }}</h4><p class="selectable">{{ f.proof }}</p></div>
      <div v-if="f.test"><h4>{{ t('slices.side.guard') }}</h4><code class="fi__w selectable">{{ f.test }}</code></div>
      <div v-if="f.answer"><h4>{{ t('slices.side.answer') }}</h4><p class="selectable">{{ f.answer }}</p></div>
      <div v-if="row.canDismiss"><UiButton size="sm" @click="go({ do: 'act', action: { kind: 'dismiss', slice, finding: f.id } })">{{ t('slices.side.noProblem') }}</UiButton></div>
    </div>
  </SlicesPanelRow>
</template>

<style scoped>
.fi { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0 8px 4px; color: var(--fg-muted); }
.fi :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.fi h4 { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); font-weight: var(--strong); }
.fi p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.fi__f, .fi__w { justify-self: start; max-width: 100%; text-align: left; overflow-wrap: anywhere; }
.fi__f { text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; border-radius: var(--radius-xs); }
.fi__f:hover { color: var(--fg); }
</style>
