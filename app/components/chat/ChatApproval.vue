<script setup lang="ts">
import type { Part, Thread } from '~/types/chat'
import { approvalReason, askTitle } from '~/utils/chatTexts'
import { draftProblem, proposeRules, ruleProblem, type RuleDraft, type RuleRef, type RuleScope } from '~/utils/approvalRules'
import { parseEnvPath } from '~/utils/envPath'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'

type ApprovalPart = Extract<Part, { type: 'approval' }>
const props = defineProps<{ part: ApprovalPart; agentName: string; thread: Thread }>()
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
/** What the agent may not do without you: a card that asks while it is open, one quiet line once it is settled. */
const emit = defineEmits<{ resolve: [allow: boolean]; always: [drafts: RuleDraft[], scope: RuleScope] }>()

/* ---------- "Always allow" ---------- */

/** The folder the agent's paths are relative to: the chat's worktree or its project (inside its instance when remote). */
const folder = computed(() => {
  const root = threads.workdirFor(props.thread.id) ?? props.thread.projectPath
  return parseEnvPath(root)?.dir ?? root
})
const proposal = computed(() => (props.part.state === 'pending' ? proposeRules(props.part.ask, ws.rulesFor(props.thread.projectPath), folder.value) : null))
/** Why no rule can allow it, when that is worth saying (not for kinds rules never take). */
const blocked = computed(() => {
  const b = proposal.value?.blocked
  return b && b !== 'kind' && props.part.ask ? t(`chat.approval.blocked.${b}`) : null
})

const proposing = ref(false)
const drafts = ref<RuleDraft[]>([])
const scope = ref<RuleScope>('project')
const tried = ref(false)
const scopes = computed<Array<{ value: RuleScope; label: string }>>(() => [
  { value: 'project', label: t('rules.scope.project') },
  { value: 'global', label: t('rules.scope.global') },
])
const uid = useId()
const formEl = ref<HTMLFormElement | null>(null)

async function propose() {
  drafts.value = (proposal.value?.drafts ?? []).map(d => ({ ...d }))
  tried.value = false
  proposing.value = true
  await nextTick()
  formEl.value?.querySelector<HTMLInputElement>('.m-box input')?.focus()
}
const draftLabel = (d: RuleDraft) => d.kind === 'command' ? t('rules.prefix') : t(`rules.kind.${d.kind}`)
const problemOf = (d: RuleDraft) => ruleProblem(d)
const problem = computed(() => {
  if (!proposing.value || drafts.value.some(problemOf)) return null
  return draftProblem(props.part.ask, drafts.value, ws.rulesFor(props.thread.projectPath), scope.value, folder.value)
})
function save() {
  tried.value = true
  if (!drafts.value.length || drafts.value.some(problemOf) || problem.value) return
  emit('always', drafts.value.map(d => ({ ...d, pattern: d.pattern.trim(), ...(d.tool ? { tool: d.tool.trim() } : {}) })), scope.value)
  proposing.value = false
}

/* ---------- once decided ---------- */

const doneText = computed(() => {
  const p = props.part
  if (p.state === 'cancelled') return t('chat.notAnswered')
  if (p.rules?.length) return p.added ? t('chat.approval.savedRule') : p.state === 'allowed' ? t('chat.approval.byRule') : t('chat.approval.deniedByRule')
  return p.state === 'allowed' ? t('chat.approval.allowed') : t('chat.approval.denied')
})
const ruleLabel = (r: RuleRef) => (r.kind === 'search' ? t('rules.anySearch') : r.text)
const ruleTip = (r: RuleRef) => t('chat.approval.ruleTip', { kind: t(`rules.kind.${r.kind}`), scope: t(`rules.scope.${r.scope}`) })
const openRule = (r: RuleRef) => ws.openApprovalRule(r.scope, props.thread.projectPath, r.id)
</script>

<template>
  <div v-if="part.state === 'pending'" class="m-card" role="group" :aria-label="part.title ? askTitle(part.title) : t('chat.approval.label', { agent: agentName })">
    <div class="m-card__h m-name">{{ part.title ? askTitle(part.title) : t('chat.approval.wants.run', { agent: agentName }) }}</div>
    <div class="m-card__b">
      <pre v-if="part.command" class="m-code m-code--in ap__cmd selectable">{{ part.command }}</pre>
      <p v-if="part.reason" class="m-second">{{ approvalReason(part.reason) }}</p>
      <p v-if="blocked && !proposing" class="m-small m-quiet">{{ blocked }}</p>
      <!-- "Always allow": the rules it would save, to check and change before they are saved. -->
      <form v-if="proposing" :id="`${uid}-rule`" ref="formEl" class="ap__rule" @submit.prevent="save" @keydown.esc.stop.prevent="proposing = false">
        <p class="m-name">{{ t('chat.approval.proposal') }}</p>
        <UiField
          v-for="(d, i) in drafts"
          :key="i"
          :label="draftLabel(d)"
          :note="d.kind === 'mcp' ? d.server : undefined"
          :for="`${uid}-${i}`"
          :hint="d.kind === 'command' ? t('rules.prefixHint') : d.kind === 'search' ? t('rules.anySearch') : undefined"
          :error="tried && problemOf(d) ? t(`rules.problem.${problemOf(d)}`) : null"
        >
          <UiInput v-if="d.kind === 'mcp'" :id="`${uid}-${i}`" v-model="d.tool" mono spellcheck="false" autocomplete="off" :aria-label="t('rules.tool')" />
          <UiInput v-else-if="d.kind !== 'search'" :id="`${uid}-${i}`" v-model="d.pattern" mono spellcheck="false" autocomplete="off" />
        </UiField>
        <UiField :label="t('chat.approval.scopeLabel')" :error="tried && problem ? t(`rules.${problem}`) : null">
          <UiSegmented v-model="scope" :options="scopes" :label="t('chat.approval.scopeLabel')" />
        </UiField>
      </form>
    </div>
    <div v-if="proposing" class="m-acts">
      <span class="m-grow" />
      <UiButton variant="ghost" @click="proposing = false">{{ t('chat.approval.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" :form="`${uid}-rule`">{{ t('chat.approval.saveAllow') }}</UiButton>
    </div>
    <div v-else class="m-acts">
      <UiButton v-if="proposal?.drafts.length" variant="ghost" @click="propose">{{ t('chat.approval.alwaysAllow') }}</UiButton>
      <span class="m-grow" />
      <UiButton @click="emit('resolve', false)">{{ t('chat.approval.deny') }}</UiButton>
      <UiButton variant="primary" @click="emit('resolve', true)">{{ t('chat.approval.allow') }}</UiButton>
    </div>
  </div>
  <p v-else class="ap__done m-small m-quiet">
    {{ doneText }}<template v-for="(r, i) in part.rules ?? []" :key="r.id">{{ i ? ', ' : ' ' }}<button type="button" :class="{ 'm-c': r.kind !== 'search' }" :title="ruleTip(r)" @click="openRule(r)">{{ ruleLabel(r) }}</button></template>
  </p>
</template>

<style scoped>
.m-card p { margin: 0; overflow-wrap: anywhere; text-wrap: pretty; }
/* The command's box half way out, its text on the text edge. */
.ap__cmd { margin: 0 -12px; color: var(--fg); }
.ap__rule { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; margin-top: 8px; padding-top: 16px; border-top: 1px solid var(--line-soft); }
.ap__done { margin: 0; padding: 0 24px; overflow-wrap: anywhere; }
.ap__done button { max-width: 100%; text-align: left; }
.ap__done button:hover { color: var(--fg); }
</style>
