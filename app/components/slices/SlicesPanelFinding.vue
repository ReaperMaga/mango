<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { shownPath, type FindingRow } from '~/slices/detail'

/** One thing a reviewer found: what and how bad, and behind it how it shows, what guards it, and what its builder says. */
const props = defineProps<{ row: FindingRow; open?: boolean; /** Its file is in the change, and its diff can be shown. */ linked: boolean }>()
defineEmits<{ dismiss: []; file: [path: string] }>()
const { t } = useI18n()
const on = ref(!!props.open)
const f = computed(() => props.row.finding)
const where = computed(() => (f.value.file ? shownPath(f.value.file) + (f.value.line ? `:${f.value.line}` : '') : ''))
/** The person let it land with this: it is settled, but it is still there. */
const letPass = computed(() => f.value.state === 'accepted')
const says = computed(() => [props.row.open || letPass.value ? t(`slices.side.${f.value.severity}`) : '', f.value.state === 'open' ? '' : t(`slices.side.${f.value.state}`), where.value && !on.value ? baseName(where.value) : ''].filter(Boolean).join(' · '))
const dot = computed(() => (!props.row.open && !letPass.value ? 'done' as const : props.row.open && f.value.severity === 'serious' ? 'error' as const : 'idle' as const))
</script>

<template>
  <div>
    <button type="button" class="m-row is-two" :aria-expanded="on" @click="on = !on">
      <UiRipenessDot :status="dot" aria-hidden="true" />
      <span class="m-row__m"><span class="fi__t" :class="{ 'is-open': row.open }">{{ f.title }}</span><span class="m-row__s">{{ says }}</span></span>
      <span class="m-row__e"><ChevronRight class="fi__v" :class="{ 'is-open': on }" aria-hidden="true" /></span>
    </button>
    <div v-if="on" class="fi__b">
      <ChatMarkdown v-if="f.detail" class="selectable" :text="f.detail" />
      <template v-if="where">
        <button v-if="linked" type="button" class="fi__f" @click="$emit('file', f.file!)"><code>{{ where }}</code></button>
        <code v-else class="fi__w selectable">{{ where }}</code>
      </template>
      <div v-if="f.proof"><h4>{{ t('slices.side.proof') }}</h4><p class="selectable">{{ f.proof }}</p></div>
      <div v-if="f.test"><h4>{{ t('slices.side.guard') }}</h4><code class="fi__w selectable">{{ f.test }}</code></div>
      <div v-if="f.answer"><h4>{{ t('slices.side.answer') }}</h4><p class="selectable">{{ f.answer }}</p></div>
      <div v-if="row.canDismiss"><UiButton size="sm" @click="$emit('dismiss')">{{ t('slices.side.noProblem') }}</UiButton></div>
    </div>
  </div>
</template>

<style scoped>
.fi__t { display: block; overflow-wrap: anywhere; text-wrap: pretty; }
.fi__t.is-open { color: var(--fg); }
.m-row__e > .fi__v { width: 14px; height: 14px; }
.fi__v.is-open { transform: rotate(90deg); }
.fi__b { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0 8px 12px 32px; color: var(--fg-muted); }
.fi__b :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.fi__b h4 { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); font-weight: var(--strong); }
.fi__b p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.fi__f, .fi__w { justify-self: start; max-width: 100%; text-align: left; overflow-wrap: anywhere; }
.fi__f:hover { color: var(--fg); text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
</style>
