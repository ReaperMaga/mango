<script setup lang="ts">
import { Activity, ArrowUpRight, Bot, ChevronDown, CircleStop, ScrollText, SquareTerminal } from 'lucide-vue-next'
import type { BackgroundTask, Thread } from '~/types/chat'
import { useThreads } from '~/stores/threads'
import { useOverlay } from '~/composables/useOverlay'
import { readTaskOutput, stopTask } from '~/agents'
import { formatDuration } from '~/utils/time'
import { stripCd } from '~/utils/toolRows'
import { useChatFolders } from '~/composables/chatRows'

/**
 * What the chat's run keeps going in the background (commands started with "run in background", commands
 * that outlived their timeout, sub-agents nobody waits for), as one button at the end of the status line:
 * "2 in background". It opens a floating list, one row each: its kind, its name, its command under it, how long it
 * has run, a peek at a command's output in place, a sub-agent's chat, and a stop button. Finished ones stay
 * (with how they ended) until the run ends, so a glance says what happened. The list is teleported
 * to <body> with fixed coordinates, over the composer.
 */
const props = defineProps<{ thread: Thread }>()
const { t } = useI18n()
const threads = useThreads()

const tasks = computed<BackgroundTask[]>(() => threads.live[props.thread.id]?.tasks ?? [])
const running = computed(() => tasks.value.filter(x => x.status === 'running').length)

const label = computed(() => {
  if (!running.value) return t('chat.tasks.backgroundDone')
  return threads.live[props.thread.id]?.idle
    ? t('chat.tasks.answered', { n: running.value })
    : t('chat.tasks.inBackground', { n: running.value })
})

const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined
onMounted(() => { clock = setInterval(() => (now.value = Date.now()), 1000) })
onBeforeUnmount(() => clearInterval(clock))
const elapsed = (task: BackgroundTask) => formatDuration(Math.max(0, (task.endedAt ?? now.value) - task.startedAt))

const ICONS = { command: SquareTerminal, agent: Bot, other: Activity } as const

/** A background sub-agent has a chat of its own. */
const childOf = (task: BackgroundTask) =>
  task.kind === 'agent' && task.toolId ? threads.threads.find(c => c.parentId && c.toolId === task.toolId) ?? null : null

/** The command a task runs: the target of the tool row that started it, without a `cd` into the chat's folder. */
const folders = useChatFolders(() => props.thread)
const commands = computed(() => {
  const out = new Map<string, string>()
  const ids = new Set(tasks.value.flatMap(x => (x.kind !== 'agent' && x.toolId ? [x.toolId] : [])))
  if (!ids.size) return out
  for (const m of props.thread.messages) {
    for (const p of m.parts) {
      if (p.type === 'tool' && p.id && ids.has(p.id) && p.tool === 'bash') out.set(p.id, stripCd(p.target, folders.value))
    }
  }
  return out
})
/** The line under a task's name: how it ended when that needs saying, its command, or what it is doing. */
const subOf = (task: BackgroundTask) => [
  task.status === 'error' || task.status === 'stopped' ? '' : task.status === 'running' ? task.activity : '',
  commandOf(task),
].find(Boolean) ?? ''
const commandOf = (task: BackgroundTask) => (task.toolId ? commands.value.get(task.toolId) ?? '' : '')

/* ---------- the floating list ---------- */

const open = ref(false)
useOverlay(() => open.value)
const button = ref<{ $el: HTMLElement } | null>(null)
const pop = ref<HTMLElement | null>(null)
const pos = ref({ right: 0, bottom: 0, width: 400 })
const WIDTH = 400
const GAP = 4
const MARGIN = 8

/** Over the composer, right edges together, never wider than it. */
function place() {
  const line = (button.value?.$el.closest('.m-comp') ?? button.value?.$el) as HTMLElement | null
  const r = line?.getBoundingClientRect()
  if (!r) return
  const width = Math.min(WIDTH, r.width, window.innerWidth - 2 * MARGIN)
  pos.value = {
    right: Math.max(MARGIN, window.innerWidth - r.right),
    bottom: window.innerHeight - r.top + GAP,
    width,
  }
}
async function show() {
  place()
  open.value = true
  await nextTick()
  pop.value?.focus({ preventScroll: true })
}
function close(refocus = false) {
  if (!open.value) return
  open.value = false
  if (refocus) button.value?.$el.focus()
}
const toggle = () => (open.value ? close() : show())
watch(() => tasks.value.length, (n) => { if (!n) close() })

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  // Escape closes the list; it must not reach the pane, which would stop the agent.
  e.preventDefault()
  e.stopPropagation()
  close(true)
}
function onDocDown(e: PointerEvent) {
  const at = e.target as Node
  if (open.value && !button.value?.$el.contains(at) && !pop.value?.contains(at)) close()
}
function onViewportChange(e: Event) {
  if (!open.value || (e.type === 'scroll' && pop.value?.contains(e.target as Node))) return
  if (e.type === 'scroll') place()
  else close()
}
onMounted(() => {
  document.addEventListener('pointerdown', onDocDown, true)
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('blur', onViewportChange)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocDown, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('blur', onViewportChange)
})

/* ---------- output peek: polled while open and the command runs ---------- */
const peeking = ref<string | null>(null)
const output = ref('')
const outputState = ref<'loading' | 'ready' | 'none'>('loading')
let poll: ReturnType<typeof setTimeout> | undefined
/** The open output's scroller (a function ref: a ref inside v-for would collect an array). */
let outEl: HTMLElement | null = null
const setOutEl = (el: unknown) => { outEl = el instanceof HTMLElement ? el : null }

async function readOutput(id: string) {
  const text = await readTaskOutput(props.thread.id, id)
  if (peeking.value !== id) return
  const el = outEl
  const atEnd = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 24
  if (text === null) { if (outputState.value === 'loading') outputState.value = 'none' }
  else { output.value = text; outputState.value = 'ready' }
  if (atEnd) { await nextTick(); outEl?.scrollTo({ top: outEl.scrollHeight }) }
  const task = tasks.value.find(x => x.id === id)
  if (task?.status === 'running' && open.value) poll = setTimeout(() => readOutput(id), 1500)
}

function togglePeek(task: BackgroundTask) {
  clearTimeout(poll)
  if (peeking.value === task.id) { peeking.value = null; return }
  peeking.value = task.id
  output.value = ''
  outputState.value = 'loading'
  void readOutput(task.id)
}
watch(tasks, (list) => { if (peeking.value && !list.some(x => x.id === peeking.value)) peeking.value = null })
// Closed, the peek stops reading; opened again, it reads where it left off.
watch(open, (o) => {
  clearTimeout(poll)
  if (o && peeking.value) void readOutput(peeking.value)
})
onBeforeUnmount(() => clearTimeout(poll))

/** The end of a terminal's output can carry colour codes: plain text reads better here. */
const plain = computed(() => output.value.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, ''))

function openChild(task: BackgroundTask) {
  const child = childOf(task)
  if (!child) return
  close()
  threads.show(child.id)
}
</script>

<template>
  <template v-if="tasks.length">
    <UiButton ref="button" variant="ghost" size="sm" class="tk" aria-haspopup="dialog" :aria-expanded="open" @click="toggle">
      <span class="tabular" aria-live="polite">{{ label }}</span><ChevronDown class="btn__chev" aria-hidden="true" />
    </UiButton>
    <Teleport to="body">
      <div
        v-if="open"
        ref="pop"
        class="pop is-up tkp"
        role="dialog"
        :aria-label="t('chat.tasks.label')"
        tabindex="-1"
        :style="{ width: `${pos.width}px`, right: `${pos.right}px`, bottom: `${pos.bottom}px` }"
        @keydown="onKey"
      >
        <ul>
          <li v-for="task in tasks" :key="task.id">
            <div class="m-row" :class="{ 'is-two': subOf(task) }">
              <component :is="ICONS[task.kind]" aria-hidden="true" />
              <span class="m-row__m">
                <span class="m-row__t"><span class="m-cut" :title="task.title">{{ task.title }}</span></span>
                <span v-if="subOf(task)" class="m-row__s" :class="{ 'm-mono': commandOf(task) === subOf(task) }" :title="subOf(task)">{{ subOf(task) }}</span>
              </span>
              <span class="m-row__e tabular">
                <span v-if="task.status !== 'running'" :class="{ done: 'is-done', error: 'is-fail', stopped: '' }[task.status]">{{ t(`chat.tasks.${task.status}`) }}</span>
                <span>{{ elapsed(task) }}</span>
                <UiIconButton
                  v-if="task.kind === 'command' || task.kind === 'other'"
                  :label="peeking === task.id ? t('chat.tasks.hideOutput') : t('chat.tasks.showOutput')"
                  :active="peeking === task.id"
                  @click="togglePeek(task)"
                ><ScrollText /></UiIconButton>
                <UiIconButton v-else-if="childOf(task)" :label="t('chat.tasks.openSub')" @click="openChild(task)"><ArrowUpRight /></UiIconButton>
                <UiIconButton v-if="task.status === 'running'" :label="t('chat.stop')" @click="stopTask(thread.id, task.id)"><CircleStop /></UiIconButton>
              </span>
            </div>
            <template v-if="peeking === task.id">
              <pre v-if="outputState === 'ready' && plain" :ref="setOutEl" class="m-code m-code--in selectable">{{ plain }}</pre>
              <p v-else class="m-note m-quiet">{{ outputState === 'loading' ? t('chat.tasks.reading') : outputState === 'ready' ? t('chat.tasks.noOutput') : t('chat.tasks.nothing') }}</p>
            </template>
          </li>
        </ul>
      </div>
    </Teleport>
  </template>
</template>

<style scoped>
.tkp { position: fixed; z-index: 80; max-width: calc(100vw - 16px); cursor: default; }
.tkp ul { margin: 0; padding: 0; list-style: none; max-height: min(420px, 60vh); overflow-y: auto; overscroll-behavior: contain; }
.tkp pre { margin: 4px 0 8px; }
.tkp .m-note { margin: 0; }
</style>
