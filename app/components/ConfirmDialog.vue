<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { AGENTS } from '~/types/chat'
import { chatTitle } from '~/utils/chatTexts'

/**
 * The yes/no question `ws.confirmThen` raises before a chat is archived or deleted (Settings > General
 * turns it off, and so does "Don't ask again" here), or a notice with one button (`ws.notice`).
 * A question about a chat (`subject`) shows the chat itself above what happens to it.
 * Enter presses the action (it has the focus), Escape cancels.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()

const dontAsk = ref(false)
watch(() => ws.confirm, () => { dontAsk.value = false })

const subject = computed(() => {
  const chat = ws.confirm?.subject ? threads.byId(ws.confirm.subject) : null
  if (!chat) return null
  const agent = AGENTS[chat.agent]?.name ?? chat.agent
  return {
    status: chat.archived ? 'archived' as const : chat.status,
    title: chatTitle(chat.title),
    meta: `${agent} · ${t('shell.confirm.messages', chat.messages.length)}`,
  }
})

function close() {
  ws.confirm = null
}
function accept() {
  const ask = ws.confirm
  ws.confirm = null
  if (ask?.kind && dontAsk.value) {
    if (ask.kind === 'archive') ws.confirmArchive = false
    else ws.confirmDelete = false
    ws.persist()
  }
  ask?.run()
}
</script>

<template>
  <UiDialog :open="!!ws.confirm" :title="ws.confirm?.title ?? ''" :width="440" @close="close">
    <template v-if="ws.confirm">
      <div v-if="subject" class="cd__subject">
        <UiRipenessDot :status="subject.status" />
        <span class="m-cut">{{ subject.title }}</span>
        <span class="m-small m-quiet">{{ subject.meta }}</span>
      </div>
      <p class="cd__body">{{ ws.confirm.body }}</p>
    </template>
    <template v-if="ws.confirm?.kind" #note>
      <UiCheckbox v-model="dontAsk" :label="t('shell.confirm.dontAsk')" />
    </template>
    <template #footer>
      <UiButton v-if="!ws.confirm?.info" variant="ghost" kbd="Esc" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton :variant="ws.confirm?.danger ? 'danger-solid' : 'primary'" kbd="Enter" data-autofocus @click="accept">{{ ws.confirm?.label }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.cd__subject { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; }
.cd__body { color: var(--fg-muted); text-wrap: pretty; white-space: pre-line; overflow-wrap: anywhere; }
</style>
