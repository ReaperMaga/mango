<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { AGENTS } from '~/types/chat'
import { chatTitle } from '~/utils/chatTexts'

/**
 * The yes/no question `ws.confirmThen` raises before a chat is archived or deleted (Settings > Preferences
 * turns it off, and so does "Don't ask again" here), or a notice with one button (`ws.notify`).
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
    <div v-if="ws.confirm" class="cd">
      <div v-if="subject" class="cd__subject">
        <UiRipenessDot :status="subject.status" />
        <span class="cd__subject-title">{{ subject.title }}</span>
        <span class="cd__subject-meta">{{ subject.meta }}</span>
      </div>
      <p class="cd__body">{{ ws.confirm.body }}</p>
    </div>
    <template v-if="ws.confirm?.kind" #note>
      <label class="cd__again">
        <input v-model="dontAsk" type="checkbox" class="cd__check">
        {{ t('shell.confirm.dontAsk') }}
      </label>
    </template>
    <template #footer>
      <UiButton v-if="!ws.confirm?.info" variant="ghost" kbd="Esc" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton
        :variant="ws.confirm?.danger ? 'danger-solid' : 'primary'"
        kbd="Enter"
        data-autofocus
        @click="accept"
      >
        {{ ws.confirm?.label }}
      </UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.cd { display: flex; flex-direction: column; gap: var(--space-3); }
.cd__subject {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 10px var(--space-3);
  border-radius: var(--island-radius);
  background: var(--bg-panel);
  font-size: var(--text-sm);
}
:root[data-theme='light'] .cd__subject { box-shadow: inset 0 0 0 1px var(--line-soft); }
.cd__subject-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 560;
  color: var(--fg);
}
.cd__subject-meta { flex: none; margin-left: auto; font-size: var(--text-xs); color: var(--fg-faint); white-space: nowrap; }
.cd__body {
  margin: 0;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--fg-muted);
  text-wrap: pretty;
  overflow-wrap: anywhere;
}
.cd__again {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--fg-subtle);
  cursor: pointer;
  white-space: nowrap;
}
.cd__again:hover { color: var(--fg-muted); }
.cd__check {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--accent);
}
.cd__check:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
</style>
