<script setup lang="ts">
import { RULE_KINDS, ruleProblem, type ApprovalRule, type RuleAction, type RuleKind } from '~/utils/approvalRules'
import SettingsSegmented from './SettingsSegmented.vue'
import SettingsSelect from './SettingsSelect.vue'

const props = defineProps<{ rule?: ApprovalRule }>()
const emit = defineEmits<{ save: [value: Omit<ApprovalRule, 'id'>]; cancel: [] }>()
const { t } = useI18n()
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
  const field = form.value?.querySelector<HTMLElement>('input[type="text"], button[type="submit"]')
  field?.focus({ preventScroll: true })
  form.value?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <form ref="form" class="rules__form" :class="{ 'rules__form--new': !rule }" @submit.prevent="save" @keydown.esc.stop.prevent="emit('cancel')">
    <div class="rules__fields">
      <SettingsSegmented v-model="draft.action" :options="actions" :label="t('rules.actionLabel')" />
      <SettingsSelect v-model="draft.kind" :options="kinds" :label="t('rules.kindLabel')" />
      <input v-if="draft.kind === 'mcp'" v-model="draft.server" class="rules__field rules__field--server" type="text" spellcheck="false" autocomplete="off" :placeholder="t('rules.server')" :aria-label="t('rules.server')" :aria-invalid="tried && !!problem || undefined">
      <input v-if="draft.kind === 'mcp'" v-model="draft.tool" class="rules__field rules__field--tool" type="text" spellcheck="false" autocomplete="off" :placeholder="t('rules.tool')" :aria-label="t('rules.tool')" :aria-invalid="tried && !!problem || undefined">
      <input v-else-if="draft.kind !== 'search'" v-model="draft.pattern" class="rules__field" type="text" spellcheck="false" autocomplete="off" :placeholder="t('rules.pattern')" :aria-label="t('rules.pattern')" :aria-invalid="tried && !!problem || undefined">
    </div>
    <p v-if="tried && problem" class="rules__hint is-error" role="alert">{{ t(`rules.problem.${problem}`) }}</p>
    <p v-else class="rules__hint">{{ t(`rules.hint.${draft.kind}`) }}</p>
    <div class="rules__buttons">
      <UiButton variant="primary" size="sm" type="submit">{{ t(rule ? 'rules.save' : 'rules.add') }}</UiButton>
      <UiButton variant="ghost" size="sm" @click="emit('cancel')">{{ t('rules.cancel') }}</UiButton>
    </div>
  </form>
</template>

<style scoped>
.rules__form {
  scroll-margin-block: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-4) var(--space-3);
}
.rules__form--new { padding-top: var(--space-3); }
.rules__fields { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.rules__field {
  flex: 1 1 200px;
  min-width: 0;
  height: 28px;
  padding: 0 10px;
  font: inherit;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.rules__field--server, .rules__field--tool { flex-basis: 120px; }
.rules__field:hover:not(:focus) { box-shadow: inset 0 0 0 1px var(--line-strong); }
.rules__field:focus-visible { outline: none; }
.rules__field:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.rules__field::placeholder { color: var(--fg-faint); font-family: var(--font-ui); }
.rules__field[aria-invalid='true'] { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.rules__hint { margin: 0; max-width: 72ch; font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }
.rules__hint.is-error { color: var(--ripe-error-fg); }
.rules__buttons { display: flex; gap: 6px; }
</style>
