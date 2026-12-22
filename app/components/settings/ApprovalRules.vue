<script setup lang="ts">
import { Pencil, Trash2 } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { MAX_RULES, ruleText, type ApprovalRule } from '~/utils/approvalRules'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsRow from './SettingsRow.vue'
import ApprovalRuleForm from './ApprovalRuleForm.vue'

/**
 * Approval rules of one scope: every project's (`project` null, Settings > Chats) or one project's own
 * (its page in Settings > Projects). A row reads as what it does to what; editing and adding happen in
 * place, in a small form under the row or at the end of the list. A rule a chat linked to is lit.
 */
const props = defineProps<{ project: string | null }>()
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()

const scope = computed(() => (props.project === null ? 'global' as const : 'project' as const))
const rules = computed(() => (props.project === null ? ws.approvalRules : ws.projectPrefs[props.project]?.approvalRules ?? []))
const anchor = computed(() => (props.project === null ? 'approval-rules' : 'project-rules'))

/* ---------- the form: a new rule, or one being edited ---------- */

/** The rule being edited (its id), '+' while adding one, or null. */
const editing = ref<string | null>(null)
const group = ref<{ $el: HTMLElement } | null>(null)
const root = computed(() => group.value?.$el ?? null)

function close() {
  editing.value = null
}
function save(rule: Omit<ApprovalRule, 'id'>) {
  if (editing.value === '+' && rules.value.length >= MAX_RULES) return
  if (editing.value === '+') ws.addRule(scope.value, props.project, rule)
  else if (editing.value) ws.updateRule(scope.value, props.project, { ...rule, id: editing.value })
  close()
  // An allow or deny may answer a request that waits right now.
  void threads.settleByRules()
}
function remove(r: ApprovalRule) {
  if (editing.value === r.id) close()
  ws.removeRule(scope.value, props.project, r.id)
}

/* ---------- how a row reads ---------- */

const label = (r: ApprovalRule) => (r.kind === 'search' ? t('rules.anySearch') : ruleText(r))
const words = (r: ApprovalRule) => [label(r), t(`rules.action.${r.action}`), t(`rules.kind.${r.kind}`)].join(' ')

/* ---------- a rule a chat linked to ---------- */

const lit = ref<string | null>(null)
function reveal() {
  // A project's page scrolls to its own anchors (SettingsProjects); Chats has none, so the list does it.
  if (props.project === null && ws.settingsAnchor === 'approval-rules') {
    ws.settingsAnchor = null
    const go = () => (root.value?.querySelector('.is-lit') ?? root.value)?.scrollIntoView({ block: 'center' })
    requestAnimationFrame(go)
    // Again once the section has settled in.
    setTimeout(go, 400)
  }
  if (ws.litRule && rules.value.some(r => r.id === ws.litRule)) {
    lit.value = ws.litRule
    ws.litRule = null
    setTimeout(() => { lit.value = null }, 2400)
  }
}
onMounted(reveal)
watch([() => ws.settingsAnchor, () => ws.litRule], reveal)
</script>

<template>
  <SettingsGroup ref="group" class="rules" :data-anchor="anchor" :title="t('rules.title')">
    <template v-if="rules.length && editing !== '+' && rules.length < MAX_RULES" #actions>
      <UiButton size="sm" variant="ghost" @click="editing = '+'">{{ t('rules.addMore') }}</UiButton>
    </template>

    <SettingsItem
      v-for="r in rules"
      :key="r.id"
      class="rules__row"
      :class="{ 'is-lit': lit === r.id }"
      :keywords="words(r)"
    >
      <template #name><span class="rules__pattern selectable" :class="{ 'm-mono': r.kind !== 'search' }" :title="label(r)">{{ label(r) }}</span></template>
      <template #meta>
        <span :class="{ 'is-deny': r.action === 'deny' }">{{ t(`rules.action.${r.action}`) }}</span> · {{ t(`rules.kind.${r.kind}`) }}
      </template>
      <UiIconButton size="sm" :label="t('rules.edit')" :active="editing === r.id" @click="editing = editing === r.id ? null : r.id"><Pencil /></UiIconButton>
      <UiIconButton size="sm" :label="t('rules.remove')" @click="remove(r)"><Trash2 /></UiIconButton>
      <template v-if="editing === r.id" #below>
        <ApprovalRuleForm :rule="r" @save="save" @cancel="close" />
      </template>
    </SettingsItem>

    <ApprovalRuleForm v-if="editing === '+'" @save="save" @cancel="close" />

    <SettingsRow v-if="rules.length >= MAX_RULES" :label="t('rules.limit')" />
    <SettingsRow v-if="!rules.length && editing !== '+'" :label="t('rules.none')" :hint="t('rules.empty')">
      <UiButton @click="editing = '+'">{{ t('rules.addMore') }}</UiButton>
    </SettingsRow>
  </SettingsGroup>
</template>

<style scoped>
.rules { scroll-margin-top: 16px; }
.rules__pattern { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.is-deny { color: var(--ripe-error-fg); }
/* A rule a chat's line linked to: lit for a moment. */
.rules__row { transition: background-color var(--dur-med) var(--ease-out); }
.rules__row.is-lit { background: var(--bg-active); transition-duration: var(--dur-fast); }
</style>
