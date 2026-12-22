<script setup lang="ts">
import { AGENTS, cliOf, waitingFor, type Part, type Thread } from '~/types/chat'
import { formatDuration } from '~/utils/time'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { vcsTerms } from '~/utils/vcs'
import { parseEnvPath } from '~/utils/envPath'
import { toolLabel } from '~/utils/chatTexts'
import { activeResponse } from '~/utils/replies'
import { stripCd } from '~/utils/toolRows'
import { useChatFolders } from '~/composables/chatRows'

/**
 * The first line of the composer's box while the agent works: what it is doing right now (the step under way, in
 * its own words when the call gave some), for how long, and the button that stops it. Present from the moment a
 * message is sent until the turn ends, so the chat never looks idle while something runs. The chat's background
 * tasks sit at its end as one button (ChatTasks); once only they are left, the button is the line.
 */
/** `watchOnly`: a turn another computer (or the environment's coordinator) runs, which nothing here can stop. */
const props = defineProps<{ thread: Thread; busy: boolean; watchOnly?: boolean }>()

const { t } = useI18n()
const agent = computed(() => AGENTS[props.thread.agent].name)
const threads = useThreads()
const ws = useWorkspace()
/** Answered already, and only background tasks keep the run open: the button says the rest. */
const idle = computed(() => !!threads.live[props.thread.id]?.idle)
const tasks = computed(() => threads.live[props.thread.id]?.tasks.length ?? 0)
const steeredFrom = computed(() => threads.live[props.thread.id]?.steeredFrom)
const response = computed(() => activeResponse(props.thread.messages, steeredFrom.value))
const turn = computed(() => props.busy && !idle.value)

/** The run's environment lost its connection: the agent goes on there while Mango reconnects. */
const reconnecting = computed(() => {
  if (!threads.live[props.thread.id]?.reconnecting) return null
  const root = threads.rootOf(props.thread.id) ?? props.thread
  return { name: parseEnvPath(root.projectPath)?.instance }
})

/** Only the conversation is being compacted: by the user's `/compact`, or by itself in a break. */
const compacting = computed(() => {
  const last = props.thread.messages.at(-1)
  if (last?.role !== 'agent' || last.parts.length) return false
  if (last.idle) return true
  const asked = props.thread.messages.at(-2)
  return cliOf(props.thread.agent) === 'claude' && asked?.role === 'user' && asked.parts.some(p => p.type === 'text' && /^\/compact(\s|$)/.test(p.text))
})

/** The folders the agent works in: a command's leading `cd` into one is not worth repeating. */
const folders = useChatFolders(() => props.thread)

type ToolPart = Extract<Part, { type: 'tool' }>
/** Machine text that follows the words: a command, a path, an address. Never a sub-task's description. */
const MACHINE = new Set(['bash', 'read', 'edit', 'write', 'search', 'web'])

const activity = computed<{ label: string; detail?: string }>(() => {
  const chat = props.thread
  if (reconnecting.value) return { label: reconnecting.value.name ? t('chat.working.reconnecting', { name: reconnecting.value.name }) : t('chat.working.reconnectingEnv') }
  if (chat.status === 'queued' && chat.awaitingWorktree) {
    // Unity VCS downloads the branch's files into the new workspace first: minutes on a big project.
    const terms = vcsTerms(ws.openProjects.find(p => p.path === chat.projectPath)?.vcs)
    return { label: terms.pathBranches ? t('chat.working.makingFiles', { term: t('chat.terms.workspace') }) : t('chat.working.making', { term: t('chat.terms.worktree') }) }
  }
  if (chat.status === 'queued') return { label: t('chat.working.starting', { agent: agent.value }) }
  if (chat.status === 'waiting') return { label: t(`chat.working.waitingFor.${waitingFor(chat)}`) }
  if (compacting.value) return { label: t('chat.working.compacting') }
  const part = response.value?.parts.at(-1)
  if (!part && steeredFrom.value === undefined) return { label: t('chat.working.startingUp', { agent: agent.value }) }
  if (!part) return { label: t('chat.working.working') }
  if (part.type === 'thinking' && part.seconds === 0) return { label: t('chat.working.thinking') }
  if (part.type === 'text') return { label: t('chat.working.writing') }
  if (part.type === 'tool' && part.status === 'running') return step(part)
  return { label: t('chat.working.working') }
})

/** Other steps running beside the one named (parallel tool calls): only counted, they join the list when they end. */
const alsoRunning = computed(() => {
  if (props.thread.status !== 'running') return 0
  const last = response.value
  if (!last) return 0
  return Math.max(0, last.parts.filter(p => p.type === 'tool' && p.status === 'running' && !p.childId).length - 1)
})

/** The step under way: its own description, else what kind of thing it does; the command or path after it. */
function step(part: ToolPart): { label: string; detail?: string } {
  const detail = part.tool === 'bash' ? stripCd(part.target, folders.value) : part.target
  if (part.description) return { label: part.description, detail }
  if (part.tool === 'other' || !MACHINE.has(part.tool)) {
    return { label: part.label ? `${toolLabel(part.label)} ${part.target}`.trim() : t('chat.working.other') }
  }
  return detail ? { label: `${t(`chat.tool.doing.${part.tool}`)} ${detail}` } : { label: t(`chat.working.${part.tool}`) }
}

/** The turn started when the user's message was sent. */
const startedAt = computed(() => {
  const msgs = props.thread.messages
  const original = msgs[steeredFrom.value ?? -1]
  if (original) return original.createdAt
  if (msgs.at(-1)?.idle) return msgs.at(-1)!.createdAt
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i]!.role === 'user') return msgs[i]!.createdAt
  return props.thread.updatedAt
})

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => (now.value = Date.now()), 1000) })
onBeforeUnmount(() => clearInterval(timer))
const elapsed = computed(() => formatDuration(Math.max(0, now.value - startedAt.value)))
</script>

<template>
  <div v-if="turn || tasks" class="m-comp__s wk">
    <template v-if="turn">
      <UiRipenessDot :status="thread.status === 'waiting' ? 'waiting' : 'running'" />
      <span class="m-cut" role="status" aria-live="polite" :title="activity.detail ? `${activity.label}\n${activity.detail}` : activity.label">{{ activity.label }}</span>
      <span v-if="reconnecting" class="m-cut m-quiet">{{ t('chat.working.goesOn') }}</span>
      <span class="wk__time m-quiet tabular">{{ elapsed }}</span>
      <span v-if="alsoRunning" class="wk__time m-quiet tabular">{{ t('chat.working.more', { n: alsoRunning }) }}</span>
    </template>
    <span class="wk__end">
      <ChatTasks :thread="thread" />
      <UiButton v-if="turn && !watchOnly" :title="t('chat.composer.stopTitle')" @click="threads.stop(thread.id)">{{ t('chat.stop') }}</UiButton>
    </span>
  </div>
</template>

<style scoped>
.wk { gap: 4px; }
.wk > .ripe { margin-right: 4px; }
.wk__time { flex: none; }
.wk__end { display: flex; align-items: center; gap: 8px; flex: none; margin-left: auto; padding-left: 8px; }
</style>
