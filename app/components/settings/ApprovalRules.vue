<script setup lang="ts">
import { Pencil, Plus, ShieldCheck, ShieldX, Trash2 } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { MAX_RULES, ruleText, type ApprovalRule } from '~/utils/approvalRules'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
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
    <template #actions>
      <UiButton v-if="editing !== '+' && rules.length < MAX_RULES" size="sm" variant="ghost" @click="editing = '+'"><Plus aria-hidden="true" />{{ t('rules.add') }}</UiButton>
    </template>

    <SettingsItem
      v-for="r in rules"
      :key="r.id"
      class="rules__row"
      :class="{ 'is-lit': lit === r.id }"
      :keywords="words(r)"
    >
      <template #icon>
        <ShieldCheck v-if="r.action === 'allow'" class="rules__mark rules__mark--allow" />
        <ShieldX v-else class="rules__mark rules__mark--deny" />
      </template>
      <template #name><span class="rules__pattern selectable" :class="{ 'is-code': r.kind !== 'search' }" :title="label(r)">{{ label(r) }}</span></template>
      <template #meta>
        <span :class="`rules__action rules__action--${r.action}`">{{ t(`rules.action.${r.action}`) }}</span>
        <span>{{ t(`rules.kind.${r.kind}`) }}</span>
      </template>
      <UiIconButton size="sm" :label="t('rules.edit')" :active="editing === r.id" @click="editing = editing === r.id ? null : r.id"><Pencil /></UiIconButton>
      <UiIconButton size="sm" :label="t('rules.remove')" @click="remove(r)"><Trash2 /></UiIconButton>
      <template v-if="editing === r.id" #below>
        <ApprovalRuleForm :rule="r" @save="save" @cancel="close" />
      </template>
    </SettingsItem>

    <ApprovalRuleForm v-if="editing === '+'" @save="save" @cancel="close" />

    <p v-if="rules.length >= MAX_RULES" class="rules__msg">{{ t('rules.limit') }}</p>
    <p v-if="!rules.length && editing !== '+'" class="rules__msg">{{ t('rules.empty') }}</p>

    <template #note>
      <i18n-t v-if="project === null" keypath="rules.globalNote" scope="global">
        <template #projects><button type="button" class="rules__link" @click="ws.openSettings('projects')">{{ t('settings.nav.projects') }}</button></template>
      </i18n-t>
      <i18n-t v-else keypath="rules.projectNote" scope="global">
        <template #chats><button type="button" class="rules__link" @click="ws.openApprovalRule('global', null)">{{ t('settings.nav.behavior') }}</button></template>
      </i18n-t>
      {{ t('rules.never') }}
    </template>
  </SettingsGroup>
</template>

<style scoped>
.rules { scroll-margin-top: var(--space-4); }
.rules__mark { width: 16px; height: 16px; stroke-width: 1.85; }
.rules__mark--allow { color: var(--ripe-queued-fg); }
.rules__mark--deny { color: var(--ripe-error-fg); }
.rules__pattern { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rules__pattern.is-code { font-family: var(--font-mono); font-size: var(--text-xs); }
.rules__action { font-weight: 560; }
.rules__action--allow { color: var(--ripe-queued-fg); }
.rules__action--deny { color: var(--ripe-error-fg); }
/* A rule a chat's line linked to: lit with the Active Wash, which fades back. */
.rules__row { transition: background-color var(--dur-med) var(--ease-out); }
.rules__row.is-lit { background: var(--bg-active); transition-duration: var(--dur-fast); }

.rules__msg { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }
.rules__link {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: var(--fg-subtle);
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.rules__link:hover { color: var(--fg); }
</style>
