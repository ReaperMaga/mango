<script setup lang="ts">
import { ShieldQuestion, ShieldCheck, ShieldX, Check, Ban, ListPlus } from 'lucide-vue-next'
import type { Part, Thread } from '~/types/chat'
import { approvalReason, askTitle } from '~/utils/chatTexts'
import { draftProblem, proposeRules, ruleProblem, type RuleDraft, type RuleRef, type RuleScope } from '~/utils/approvalRules'
import { parseEnvPath } from '~/utils/envPath'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import SettingsSegmented from '~/components/settings/SettingsSegmented.vue'

type ApprovalPart = Extract<Part, { type: 'approval' }>
const props = defineProps<{ part: ApprovalPart; agentName: string; thread: Thread }>()
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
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
const formEl = ref<HTMLFormElement | null>(null)

async function propose() {
  drafts.value = (proposal.value?.drafts ?? []).map(d => ({ ...d }))
  tried.value = false
  proposing.value = true
  await nextTick()
  formEl.value?.querySelector<HTMLInputElement>('input[type="text"]')?.focus()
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
  <!-- Pending: a card that asks. Settled: one quiet line, the tool row above tells the rest.
       Answering folds the card away and the line opens in its place. -->
  <UiReveal mode="out-in">
    <div v-if="part.state === 'pending'" class="ap ap--pending" role="group" :aria-label="part.title ? askTitle(part.title) : t('chat.approval.label', { agent: agentName })">
      <div class="ap__head">
        <ShieldQuestion class="ap__icon" />
        <span>{{ part.title ? askTitle(part.title) : t('chat.approval.wants.run', { agent: agentName }) }}</span>
      </div>
      <pre v-if="part.command" class="ap__cmd selectable">{{ part.command }}</pre>
      <p v-if="part.reason" class="ap__reason">{{ approvalReason(part.reason) }}</p>

      <!-- "Always allow": the rules it would save, to check and change before they are saved. -->
      <form v-if="proposing" ref="formEl" class="ap__rule" @submit.prevent="save" @keydown.esc.stop.prevent="proposing = false">
        <p class="ap__rule-title">{{ t('chat.approval.proposal') }}</p>
        <div v-for="(d, i) in drafts" :key="i" class="ap__draft">
          <span class="ap__kind">{{ draftLabel(d) }}</span>
          <input
            v-if="d.kind !== 'mcp' && d.kind !== 'search'"
            v-model="d.pattern"
            class="ap__field selectable"
            type="text"
            spellcheck="false"
            autocomplete="off"
            :aria-label="`${draftLabel(d)}: ${t('rules.pattern')}`"
            :aria-invalid="tried && !!problemOf(d) || undefined"
          >
          <span v-else-if="d.kind === 'mcp'" class="ap__mcp">
            <span class="ap__server" :title="d.server">{{ d.server }}</span>
            <input
              v-model="d.tool"
              class="ap__field ap__field--tool selectable"
              type="text"
              spellcheck="false"
              autocomplete="off"
              :aria-label="t('rules.tool')"
              :aria-invalid="tried && !!problemOf(d) || undefined"
            >
          </span>
          <span v-else class="ap__any">{{ t('rules.anySearch') }}</span>
          <p v-if="tried && problemOf(d)" class="ap__error" role="alert">{{ t(`rules.problem.${problemOf(d)}`) }}</p>
        </div>
        <p v-if="drafts.some(d => d.kind === 'command')" class="ap__reason">{{ t('rules.prefixHint') }}</p>
        <div class="ap__scope">
          <span :id="`ap-scope-${part.id ?? ''}`" class="ap__kind">{{ t('chat.approval.scopeLabel') }}</span>
          <SettingsSegmented v-model="scope" :options="scopes" :labelledby="`ap-scope-${part.id ?? ''}`" />
        </div>
        <p v-if="tried && problem" class="ap__error" role="alert">{{ t(`rules.${problem}`) }}</p>
        <div class="ap__actions">
          <UiButton variant="primary" size="sm" type="submit">{{ t('chat.approval.saveAllow') }}</UiButton>
          <UiButton variant="ghost" size="sm" @click="proposing = false">{{ t('chat.approval.cancel') }}</UiButton>
        </div>
      </form>

      <template v-else>
        <div class="ap__actions">
          <UiButton variant="primary" size="sm" @click="emit('resolve', true)">{{ t('chat.approval.allow') }}</UiButton>
          <UiButton variant="ghost" size="sm" @click="emit('resolve', false)">{{ t('chat.approval.deny') }}</UiButton>
          <UiButton v-if="proposal?.drafts.length" class="ap__always" variant="ghost" size="sm" @click="propose">
            <ListPlus aria-hidden="true" />{{ t('chat.approval.alwaysAllow') }}
          </UiButton>
        </div>
        <p v-if="blocked" class="ap__blocked">{{ blocked }}</p>
      </template>
    </div>
    <p v-else class="ap-done" :class="[`ap-done--${part.state}`, { 'ap-done--rule': part.rules?.length }]">
      <template v-if="part.rules?.length">
        <ShieldCheck v-if="part.state === 'allowed'" />
        <ShieldX v-else />
      </template>
      <template v-else>
        <Check v-if="part.state === 'allowed'" />
        <Ban v-else />
      </template>
      <span>{{ doneText }}</span>
      <template v-for="(r, i) in part.rules ?? []" :key="r.id">
        <button type="button" class="ap-done__rule" :class="{ 'is-code': r.kind !== 'search' }" :title="ruleTip(r)" @click="openRule(r)">{{ ruleLabel(r) }}</button><span v-if="i < (part.rules?.length ?? 0) - 1" class="ap-done__sep">,</span>
      </template>
    </p>
  </UiReveal>
</template>

<style scoped>
/* A card on the panel step with a blush hairline: it needs you. The primary action is the accent fill. */
.ap {
  margin: 4px 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: var(--space-3) var(--space-3) var(--space-3) 14px;
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
  font-size: var(--text-sm);
}
.ap--pending { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-waiting) 45%, transparent); }
.ap__head { display: flex; align-items: center; gap: var(--space-2); font-weight: 580; color: var(--fg); }
.ap__icon { width: 15px; height: 15px; stroke-width: 1.85; color: var(--ripe-waiting); }
.ap__cmd {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  font-size: var(--text-xs);
  color: var(--fg);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 220px;
  overflow: auto;
}
.ap__reason { margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); }
.ap__actions { display: flex; flex-wrap: wrap; gap: 6px; }
/* Set apart from the one-off answers: it changes what happens next time too. */
.ap__always { margin-left: auto; }
.ap__blocked { margin: -4px 0 0; color: var(--fg-faint); font-size: var(--text-xs); text-wrap: pretty; }

/* The proposed rules: label column, field, on a soft rule under the request. */
.ap__rule {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: 10px;
  box-shadow: 0 -1px 0 var(--line-soft);
}
.ap__rule-title { margin: 0; font-weight: 580; color: var(--fg); }
.ap__draft, .ap__scope {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr);
  align-items: center;
  column-gap: var(--space-3);
  row-gap: 4px;
}
.ap__kind { font-size: var(--text-xs); font-weight: 560; color: var(--fg-muted); }
.ap__draft > :nth-child(2) { max-width: 480px; }
.ap__scope > :last-child { justify-self: start; }
.ap__rule { container-type: inline-size; }
@container (max-width: 380px) {
  .ap__scope, .ap__draft { grid-template-columns: minmax(0, 1fr); }
  .ap__draft .ap__error { grid-column: 1; }
  .ap__scope > :last-child { max-width: 100%; }
}
.ap__field {
  width: 100%;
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
.ap__field:hover:not(:focus) { box-shadow: inset 0 0 0 1px var(--line-strong); }
.ap__field:focus-visible { outline: none; }
.ap__field:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.ap__field[aria-invalid='true'] { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.ap__mcp { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.ap__server { max-width: 50%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg); }
.ap__server::after { content: '·'; margin-left: var(--space-2); color: var(--fg-faint); }
.ap__field--tool { flex: 1; }
.ap__any { font-size: var(--text-xs); color: var(--fg); }
.ap__error { grid-column: 2; margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); }

.ap-done {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0 0 2px 24px;
  font-size: var(--text-xs);
  color: var(--fg-faint);
}
.ap-done svg { flex: none; width: 12px; height: 12px; stroke-width: 2; }
.ap-done--allowed svg { color: var(--ripe-queued-fg); }
.ap-done--denied { color: var(--fg-subtle); }
.ap-done--rule.ap-done--denied svg { color: var(--ripe-error-fg); }
.ap-done__rule {
  min-width: 0;
  max-width: 48ch;
  overflow: hidden;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: var(--fg-subtle);
  text-overflow: ellipsis;
  white-space: nowrap;
  text-decoration: underline;
  text-decoration-color: var(--line-strong);
  text-underline-offset: 3px;
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out), text-decoration-color var(--dur-fast) var(--ease-out);
}
.ap-done__rule.is-code { font-family: var(--font-mono); font-size: var(--text-xs); }
.ap-done__rule:hover { color: var(--fg); text-decoration-color: currentColor; }
.ap-done__sep { margin-left: -6px; }
</style>
