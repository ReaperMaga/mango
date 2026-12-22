<script setup lang="ts">
import type { Attachment } from '~/types/chat'
import { proposedRun as proposal } from '~/composables/orchestratorImport'
import { openOrchestrator } from '~/composables/orchestratorWords'
import { call } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { useOrchestrator } from '~/stores/orchestrator'
import { useGit } from '~/stores/git'
import { copyText } from '~/utils/clipboard'
import { envOf } from '~/utils/envShared'
import { MAX_ATTACHMENTS, blobToBase64 } from '~/utils/attachments'

/** A chat, an issue or a failed job as the goal of a run: which project, what goes along, and what the draft there already says. */
const ws = useWorkspace()
const orch = useOrchestrator()
const git = useGit()
const { t } = useI18n()
const path = ref('')
const files = ref<string[]>([])
const excerpts = new Map<number, Attachment>()
const prepared = new Map<string, Attachment>()
const chosen = ref<number[]>([])
const failed = ref(false)
const copying = ref(false)
const copied = ref(false)
const accepted = ref(false)
const current = computed(() => orch.current(path.value))
const locked = computed(() => !!current.value && (current.value.status !== 'draft' || orch.generating[current.value.id] || orch.drivenElsewhere(current.value.id)))
const branch = computed(() => git.status(path.value)?.branch)
const mismatch = computed(() => proposal.value?.source.branch && proposal.value.source.branch !== branch.value)
const context = computed(() => proposal.value?.excerpts ?? proposal.value?.replies ?? [])
const selected = computed(() => context.value.filter((_, i) => chosen.value.includes(i)))
// The goal can become a GitHub issue. Logs travel only as explicitly selected files.
const goal = computed(() => [proposal.value?.goal, ...(proposal.value?.replies ? selected.value : [])].filter(Boolean).join('\n\n'))
const total = computed(() => (current.value?.goalAttachments?.length ?? 0) + files.value.length + (proposal.value?.excerpts ? selected.value.length : 0))
const tooLong = computed(() => [current.value?.goal, goal.value].filter(Boolean).join('\n\n').length > 20000)
const allowed = computed(() => path.value && ws.openProjects.some(p => p.path === path.value) && goal.value.trim()
  && !locked.value && !tooLong.value && total.value <= MAX_ATTACHMENTS && (!mismatch.value || accepted.value))
watch(proposal, input => {
  failed.value = copied.value = accepted.value = false
  chosen.value = []
  files.value = []
  excerpts.clear()
  prepared.clear()
  path.value = input?.path && ws.openProjects.some(p => p.path === input.path) ? input.path : ''
  if (input) void orch.load()
})
watch(path, p => {
  prepared.clear()
  files.value = []
  if (p) void git.refresh(p)
})
watch([path, branch], () => { accepted.value = false })
watch(goal, () => { copied.value = false })
function open() {
  openOrchestrator(path.value)
  proposal.value = null
}
async function apply() {
  const request = proposal.value
  if (!request || !allowed.value || copying.value) return
  const destination = path.value
  const prior = current.value
  const revision = prior?.updatedAt
  copying.value = true
  failed.value = false
  try {
    await orch.load()
    const remote = envOf(destination)
    const attachments: Attachment[] = []
    const local = (request.files ?? []).filter(a => files.value.includes(a.id))
    if (local.length && destination !== request.path) throw new Error()
    for (const [i, excerpt] of (request.excerpts ?? []).entries()) {
      if (!chosen.value.includes(i)) continue
      if (!excerpts.has(i)) {
        const data = await blobToBase64(new Blob([excerpt], { type: 'text/plain' }))
        excerpts.set(i, await call('attachment_save', { name: 'ci-' + request.source.id + '-' + (i + 1) + '.txt', data }))
      }
      local.push(excerpts.get(i)!)
    }
    for (const a of local) {
      if (remote && !prepared.has(a.id)) {
        const path = await call('attachment_put_remote', { ...remote, path: a.path })
        prepared.set(a.id, { ...a, path })
      }
      attachments.push(prepared.get(a.id) ?? a)
    }
    if (!allowed.value || current.value?.id !== prior?.id || current.value?.updatedAt !== revision ||
      !orch.importDraft(destination, { title: request.source.title, goal: goal.value, source: request.source, attachments }, prior?.id)) {
      failed.value = true
      return
    }
    open()
  } catch { failed.value = true }
  finally { copying.value = false }
}
</script>

<template>
  <UiDialog :open="!!proposal" :title="t('setupUI.open')" :width="560" :dismissible="!copying" @close="proposal = null">
    <template v-if="proposal">
      <UiField :label="t('setupUI.target')" :hint="branch || undefined">
        <UiSelect v-model="path" :label="t('setupUI.target')" :placeholder="t('common.actions.choose')" :disabled="copying || ws.openProjects.some(p => p.path === proposal?.path)" :options="ws.openProjects.map(p => ({ value: p.path, label: p.path }))" />
      </UiField>
      <p v-if="locked" class="is-wait">{{ t('setupUI.active') }}</p>
      <UiField v-else-if="current?.goal" :label="`${t('setupUI.previous')} · ${current.title}`" :hint="current.source ? t('setupUI.relink', { name: current.source.title }) : undefined"><pre class="imp selectable">{{ current.goal }}</pre></UiField>
      <UiField :label="[proposal.source.repo, proposal.source.title].filter(Boolean).join(' ')" :hint="t('setupUI.importHint')"><pre class="imp selectable">{{ proposal.goal }}</pre></UiField>
      <div v-for="(snippet, i) in context" :key="i" class="imp__c">
        <UiCheckbox v-model="chosen" :value="i" :label="t(proposal.excerpts ? 'setupUI.excerpt' : 'setupUI.reply')" :disabled="copying" />
        <pre class="imp selectable">{{ snippet }}</pre>
      </div>
      <div v-if="!locked && path === proposal.path && proposal.files?.length" class="imp__c">
        <UiCheckbox v-for="file in proposal.files" :key="file.id" v-model="files" :value="file.id" :label="file.name" :disabled="copying" />
        <p v-if="total && envOf(path)" class="m-small m-quiet">{{ t('orchestrator.setup.remoteFiles') }}</p>
      </div>
      <div v-if="mismatch && path && !locked" class="imp__c">
        <p class="is-wait">{{ t('setupUI.mismatch', { from: proposal.source.branch, to: branch || '—' }) }}</p>
        <UiCheckbox v-model="accepted" :label="t('setupUI.continue')" />
      </div>
      <p v-if="total > MAX_ATTACHMENTS" class="is-fail" role="alert">{{ t('chat.composer.tooMany', { n: MAX_ATTACHMENTS }) }}</p>
      <p v-if="copying" class="is-run" role="status">{{ t('setupUI.busyTransfer') }}</p>
      <p v-if="failed || tooLong" class="is-fail" role="alert">{{ t(tooLong ? 'setupUI.startLimit' : 'setupUI.failed') }}</p>
    </template>
    <template #footer>
      <UiButton variant="ghost" :disabled="copying" @click="proposal = null">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton v-if="locked || tooLong" @click="copyText(goal).then(ok => copied = ok)">{{ t(copied ? 'common.actions.copied' : 'common.actions.copy') }}</UiButton>
      <UiButton v-if="locked" variant="primary" @click="open">{{ t('orchestrator.open') }}</UiButton>
      <UiButton v-else variant="primary" :loading="copying" :disabled="!allowed" @click="apply">{{ t(current ? 'setupUI.append' : 'setupUI.open') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.imp { max-height: 160px; margin: 0; padding: 7px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg-inset); font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
.imp__c { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.imp__c p { margin: 0; }
</style>
