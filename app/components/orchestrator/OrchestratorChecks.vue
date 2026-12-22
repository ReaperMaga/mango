<script setup lang="ts">
import type { Attachment } from '~/types/chat'
import type { Orchestration, Phase } from '~/types/orchestration'
import { criterionState } from '~/utils/criterionEvidence'
import { redactCredentials } from '~/utils/runRedaction'
import { evidenceView } from '~/utils/runEvidenceView'
import { useOrchestrator } from '~/stores/orchestrator'

/**
 * What a phase has to prove, each check with how it was proven (or not): open one for its evidence, and to confirm a
 * check only a person can make. Current evidence alone counts (`criterionState`), the rule the phase's end keeps.
 */
const props = defineProps<{ run: Orchestration; phase: Phase; /** Only these criteria (a task's own). */ only?: string[] }>()
const { t } = useI18n()
const orch = useOrchestrator()
const rows = computed(() => (props.phase.criteria ?? []).filter(c => !props.only || props.only.includes(c.id)).map(c => {
  const evidence = (props.phase.evidence ?? []).filter(e => e.criterion === c.id)
  const state = criterionState(props.phase, c)
  const kind = evidence.length ? evidenceView(props.run, props.phase, evidence.at(-1)!).kind : null
  return { c, evidence, state, says: state === 'passed' && kind ? t('teamUI.proof.' + kind) : kind && state === 'unverified' ? t('teamUI.proof.' + kind) : t('teamUI.check.' + state) }
}))
/** Checks a plan of an older format only names. */
const named = computed(() => (props.only || props.phase.criteria?.length ? [] : props.phase.checks ?? []))
const others = computed(() => (props.only ? [] : (props.phase.evidence ?? []).filter(e => !e.file && e.source === 'tool' &&
  (!e.criterion || !props.phase.criteria?.some(c => c.id === e.criterion)))))
const proven = computed(() => rows.value.filter(r => r.state === 'passed').length)
const dot = (s: string) => ({ passed: 'done', failed: 'error', pending: 'idle' } as const)[s] ?? 'waiting'
const tone = (s: string) => ({ failed: 'is-fail', unverified: 'is-wait' } as Record<string, string>)[s]
const open = reactive(new Set<string>())
const toggle = (id: string) => { if (!open.delete(id)) open.add(id) }

const editing = ref('')
const reason = ref('')
const files = ref<Attachment[]>([])
const busy = ref(false)
const sending = ref(false)
const error = ref('')
const revision = ref(0)
const canConfirm = computed(() => props.phase.status !== 'done' && orch.canMessage(props.run.id))
function edit(id: string) {
  editing.value = id
  revision.value = props.phase.revision ?? 0
  reason.value = error.value = ''
  files.value = []
}
async function confirm() {
  if (!reason.value.trim() || busy.value || sending.value) return
  sending.value = true
  try {
    if (revision.value !== (props.phase.revision ?? 0) || !await orch.confirmCriterion(props.run.id, props.phase.id, editing.value, reason.value, files.value)) error.value = t('runUI.stale')
    else edit('')
  } catch (e) { error.value = String(e) } finally { sending.value = false }
}
</script>

<template>
  <template v-if="rows.length || named.length || others.length">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('teamUI.made.checks') }}</h3><span v-if="rows.length" class="tabular">{{ t('teamUI.proven', { n: proven, total: rows.length }) }}</span></div>
    <template v-for="{ c, evidence, state, says } in rows" :key="c.id">
      <button type="button" class="m-row m-row--end0 is-two" :aria-expanded="open.has(c.id)" @click="toggle(c.id)">
        <UiRipenessDot :status="dot(state)" />
        <span class="m-row__m"><span class="ck__t">{{ redactCredentials(c.description) }}</span><span class="m-row__s" :class="tone(state)">{{ says }}</span></span>
      </button>
      <div v-if="open.has(c.id)" class="ck__b">
        <p class="m-small m-quiet">{{ t('runUI.' + (c.method === 'review' ? 'reviewMethod' : c.method)) }}{{ c.required ? ' · ' + t('runUI.required') : '' }}</p>
        <p v-if="!evidence.length" class="m-small m-quiet">{{ t('runUI.noEvidence') }}</p>
        <OrchestratorEvidence v-for="e in evidence" :key="e.id" :run="run" :phase="phase" :evidence="e" />
        <template v-if="c.method === 'manual' && canConfirm">
          <template v-if="editing === c.id">
            <OrchestratorComposer v-model="reason" v-model:attachments="files" v-model:busy="busy" :run="run" :disabled="sending" :maxlength="2000" :placeholder="t('runUI.proof')" @submit="confirm" />
            <p v-if="error" class="is-fail m-small" role="alert">{{ error }}</p>
            <div class="m-acts">
              <UiButton size="sm" variant="primary" :loading="sending" :disabled="busy || !reason.trim()" @click="confirm">{{ t('runUI.check') }}</UiButton>
              <UiButton size="sm" variant="ghost" :disabled="sending" @click="edit('')">{{ t('common.actions.cancel') }}</UiButton>
            </div>
          </template>
          <div v-else><UiButton size="sm" :disabled="!!editing" @click="edit(c.id)">{{ t('runUI.check') }}</UiButton></div>
        </template>
      </div>
    </template>
    <div v-for="x in named" :key="x" class="m-row m-row--end0 is-two"><UiRipenessDot status="idle" /><span class="m-row__m"><span class="ck__t">{{ redactCredentials(x) }}</span><span class="m-row__s">{{ t('runUI.unavailable') }}</span></span></div>
    <template v-if="others.length">
      <button type="button" class="m-row m-row--flat" :aria-expanded="open.has('others')" @click="toggle('others')"><span>{{ t('runUI.otherEvidence') }}</span><span class="m-row__e tabular">{{ others.length }}</span></button>
      <div v-if="open.has('others')" class="ck__b"><OrchestratorEvidence v-for="e in others" :key="e.id" :run="run" :phase="phase" :evidence="e" /></div>
    </template>
  </template>
</template>

<style scoped>
.ck__t { display: block; color: var(--fg); overflow-wrap: anywhere; }
.ck__b { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0 8px 8px 32px; }
.ck__b p { margin: 0; }
</style>
