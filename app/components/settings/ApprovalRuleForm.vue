<script setup lang="ts">
import { RULE_KINDS, ruleProblem, type ApprovalRule, type RuleAction, type RuleKind } from '~/utils/approvalRules'

const props = defineProps<{ rule?: ApprovalRule }>()
const emit = defineEmits<{ save: [value: Omit<ApprovalRule, 'id'>]; cancel: [] }>()
const { t } = useI18n()
const id = useId()
const form = ref<HTMLFormElement | null>(null)
interface Draft { action: RuleAction; kind: RuleKind; pattern: string; server: string; tool: string }
const draft = reactive<Draft>({
  action: props.rule?.action ?? 'allow',
  kind: props.rule?.kind ?? 'command',
  pattern: props.rule?.pattern ?? '',
  server: props.rule?.server ?? '',
  tool: props.rule?.tool ?? '*',
})
const tried = ref(false)

const actions = computed<Array<{ value: RuleAction; label: string }>>(() => [
  { value: 'allow', label: t('rules.action.allow') },
  { value: 'deny', label: t('rules.action.deny') },
])
const kinds = computed(() => RULE_KINDS.map(k => ({ value: k, label: t(`rules.kind.${k}`) })))
const asRule = (d: Draft): Omit<ApprovalRule, 'id'> => (d.kind === 'mcp'
  ? { action: d.action, kind: d.kind, pattern: '', server: d.server.trim(), tool: d.tool.trim() }
  : { action: d.action, kind: d.kind, pattern: d.kind === 'search' ? '' : d.pattern.trim() })
const problem = computed(() => ruleProblem(asRule(draft)))

function save() {
  tried.value = true
  if (!problem.value) emit('save', asRule(draft))
}
onMounted(() => {
  const field = form.value?.querySelector<HTMLElement>('input, button[type="submit"]')
  field?.focus({ preventScroll: true })
  form.value?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <form ref="form" class="rform" :class="{ 'is-new': !rule }" @submit.prevent="save" @keydown.esc.stop.prevent="emit('cancel')">
    <div class="rform__grid">
      <UiField :label="t('rules.actionLabel')"><UiSegmented v-model="draft.action" :options="actions" :label="t('rules.actionLabel')" /></UiField>
      <UiField :label="t('rules.kindLabel')"><UiSelect v-model="draft.kind" :options="kinds" :label="t('rules.kindLabel')" /></UiField>
      <template v-if="draft.kind === 'mcp'">
        <UiField :label="t('rules.server')" :for="`${id}-server`"><UiInput :id="`${id}-server`" v-model="draft.server" mono :invalid="tried && !!problem" /></UiField>
        <UiField :label="t('rules.tool')" :for="`${id}-tool`"><UiInput :id="`${id}-tool`" v-model="draft.tool" mono :invalid="tried && !!problem" /></UiField>
      </template>
      <UiField v-else-if="draft.kind !== 'search'" class="is-wide" :label="t('rules.pattern')" :for="`${id}-pattern`"><UiInput :id="`${id}-pattern`" v-model="draft.pattern" mono :invalid="tried && !!problem" /></UiField>
    </div>
    <p v-if="tried && problem" class="rform__hint is-error" role="alert">{{ t(`rules.problem.${problem}`) }}</p>
    <p v-else class="rform__hint">{{ t(`rules.hint.${draft.kind}`) }}</p>
    <p class="rform__hint">{{ t('rules.limits') }}</p>
    <div class="rform__end">
      <UiButton variant="ghost" @click="emit('cancel')">{{ t('rules.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit">{{ t(rule ? 'rules.save' : 'rules.add') }}</UiButton>
    </div>
  </form>
</template>

<style scoped>
.rform { display: grid; gap: 8px; scroll-margin-block: 16px; }
.rform.is-new { position: relative; padding: 16px 24px; }
.rform.is-new::before { content: ''; position: absolute; inset: 0 24px auto; border-top: 1px solid var(--line-soft); }
.rform__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
.is-wide { grid-column: 1 / -1; }
.rform__hint { max-width: 72ch; margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-wrap: pretty; }
.rform__hint.is-error { color: var(--ripe-error-fg); }
.rform__end { display: flex; justify-content: flex-end; gap: 8px; }
</style>
