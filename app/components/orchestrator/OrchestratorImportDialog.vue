<script setup lang="ts">
import type { Attachment } from '~/types/chat'
import { proposedRun as proposal } from '~/composables/orchestratorImport'
import { openOrchestrator } from '~/composables/orchestratorWords'
import { call } from '~/composables/useBackend'
import { useOrchestrator } from '~/stores/orchestrator'
import { useWorkspace } from '~/stores/workspace'
import { olderAtWork, useSlices } from '~/stores/slices'
import { copyText } from '~/utils/clipboard'
import { envOf } from '~/utils/envShared'
import { MAX_ATTACHMENTS, blobToBase64 } from '~/utils/attachments'

/**
 * A chat, an issue or a failed job becomes the goal of a project's draft, whose page shows it with its source and files
 * before anything starts. It asks only for what cannot be known: the project, when none is given, and what to do when a run
 * there is not over yet or its draft already says something else.
 */
const ws = useWorkspace()
const orch = useOrchestrator()
const slices = useSlices()
const { t } = useI18n()
const path = ref('')
const asking = ref(false)
const failed = ref(false)
const busy = ref(false)
const copied = ref(false)

const isOpen = (p: string | null | undefined) => !!p && ws.openProjects.some(x => x.path === p)
/** The draft it is added to, or the run that is in its way. One that is over makes room. */
const current = computed(() => {
  const run = slices.current(path.value)
  return run?.status === 'done' ? undefined : run
})
const goal = computed(() => proposal.value?.goal.trim() ?? '')
/** The draft has it already: asked for twice. */
const there = computed(() => current.value?.source?.id === proposal.value?.source.id && !!current.value?.goal.includes(goal.value))
const locked = computed(() => !!path.value && (!!current.value && current.value.status !== 'draft' || olderAtWork(path.value)))
const tooLong = computed(() => [current.value?.goal, goal.value].filter(Boolean).join('\n\n').length > 20000)
/** Files belong to the project their chat is in. */
const files = computed(() => (path.value === proposal.value?.path ? proposal.value.files ?? [] : []))
const tooMany = computed(() => (current.value?.attachments?.length ?? 0) + files.value.length + (proposal.value?.excerpts?.length ?? 0) > MAX_ATTACHMENTS)
const allowed = computed(() => isOpen(path.value) && !!goal.value && !locked.value && !tooLong.value && !tooMany.value)

watch([proposal, () => orch.loaded && slices.loaded], ([input, loaded]) => {
  if (!input || !loaded || asking.value || busy.value) return
  failed.value = copied.value = false
  path.value = isOpen(input.path) ? input.path! : ''
  if (allowed.value && (!current.value?.goal.trim() || there.value)) void apply()
  else asking.value = true
})
function close() {
  asking.value = false
  proposal.value = null
}
function open() {
  openOrchestrator(path.value)
  close()
}
async function apply() {
  const request = proposal.value
  if (!request || !allowed.value || busy.value) return
  if (there.value) return open()
  const destination = path.value
  const prior = current.value
  const revision = prior?.updatedAt
  busy.value = true
  failed.value = false
  // Files on their way to an environment can take a moment: then it says so.
  const slow = setTimeout(() => { asking.value = true }, 600)
  try {
    const attachments: Attachment[] = [...files.value]
    for (const [i, excerpt] of (request.excerpts ?? []).entries()) {
      const data = await blobToBase64(new Blob([excerpt], { type: 'text/plain' }))
      attachments.push(await call('attachment_save', { name: `ci-${request.source.id}-${i + 1}.txt`, data }))
    }
    const remote = envOf(destination)
    if (remote) for (const [i, a] of attachments.entries()) attachments[i] = { ...a, path: await call('attachment_put_remote', { ...remote, path: a.path }) }
    // The draft may have changed while the files were on their way.
    if (!allowed.value || current.value?.id !== prior?.id || current.value?.updatedAt !== revision ||
      !slices.importDraft(destination, { title: request.source.title, goal: goal.value, source: request.source, attachments })) throw new Error()
    open()
  } catch {
    failed.value = asking.value = true
  } finally {
    clearTimeout(slow)
    busy.value = false
  }
}
</script>

<template>
  <UiDialog :open="asking" :title="t('setupUI.open')" :width="560" :dismissible="!busy" @close="close">
    <template v-if="proposal">
      <UiField v-if="!isOpen(proposal.path)" :label="t('setupUI.target')">
        <UiSelect v-model="path" :label="t('setupUI.target')" :placeholder="t('common.actions.choose')" :disabled="busy" :options="ws.openProjects.map(p => ({ value: p.path, label: p.path }))" />
      </UiField>
      <p v-if="locked" class="is-wait">{{ t('setupUI.active') }}</p>
      <UiField v-else-if="current?.goal.trim() && !there" :label="[t('setupUI.previous'), current.title].filter(Boolean).join(' · ')" :hint="current.source ? t('setupUI.relink', { name: current.source.title }) : undefined"><pre class="imp selectable">{{ current.goal }}</pre></UiField>
      <UiField :label="[proposal.source.repo, proposal.source.title].filter(Boolean).join(' ')"><pre class="imp selectable">{{ proposal.goal }}</pre></UiField>
      <p v-if="busy" class="is-run" role="status">{{ t('setupUI.busyTransfer') }}</p>
      <p v-else-if="!locked && (tooMany || tooLong || failed)" class="is-fail" role="alert">{{ tooMany ? t('chat.composer.tooMany', { n: MAX_ATTACHMENTS }) : t(tooLong ? 'setupUI.startLimit' : 'setupUI.failed') }}</p>
    </template>
    <template #footer>
      <UiButton variant="ghost" :disabled="busy" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton v-if="locked || tooLong" @click="copyText(goal).then(ok => copied = ok)">{{ t(copied ? 'common.actions.copied' : 'common.actions.copy') }}</UiButton>
      <UiButton v-if="locked" variant="primary" @click="open">{{ t('orchestrator.open') }}</UiButton>
      <UiButton v-else variant="primary" :loading="busy" :disabled="!allowed" @click="apply">{{ t(current?.goal.trim() && !there ? 'setupUI.append' : 'setupUI.open') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.imp { max-height: 160px; margin: 0; padding: 7px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg-inset); font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
p { margin: 0; }
</style>
