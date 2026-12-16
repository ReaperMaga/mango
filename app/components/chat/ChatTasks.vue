<script setup lang="ts">
import { Activity, ArrowUpRight, Bot, ChevronDown, CircleAlert, CircleCheck, CircleSlash, CircleStop, ScrollText, SquareTerminal } from 'lucide-vue-next'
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
 * "2 in background". It opens a floating list, one row each: its kind, its name, its command, how long it
 * has run, a peek at a command's output in place, a sub-agent's chat, and a stop button. Finished ones stay
 * (dimmed, with how they ended) until the run ends, so a glance says what happened. The list is teleported
 * to <body> with fixed coordinates, over the status line it belongs to, its right edge on the line's.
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
const END_ICONS = { done: CircleCheck, error: CircleAlert, stopped: CircleSlash } as const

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
const commandOf = (task: BackgroundTask) => (task.toolId ? commands.value.get(task.toolId) ?? '' : '')

/* ---------- the floating list ---------- */

const open = ref(false)
useOverlay(() => open.value)
const button = ref<HTMLButtonElement | null>(null)
const pop = ref<HTMLElement | null>(null)
const pos = ref({ right: 0, bottom: 0, width: 400 })
const WIDTH = 400
const GAP = 6
const MARGIN = 8

/** Over the status line, right edges together; as wide as the mockup's list, never wider than the line. */
function place() {
  const line = (button.value?.closest('.wk') ?? button.value) as HTMLElement | null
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
  if (refocus) button.value?.focus()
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
  if (open.value && !button.value?.contains(at) && !pop.value?.contains(at)) close()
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
    <button
      ref="button"
      type="button"
      class="tk"
      :class="{ 'is-open': open }"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click="toggle"
    >
      <Activity aria-hidden="true" />
      <span class="tk__count tabular" aria-live="polite">{{ label }}</span>
      <ChevronDown class="tk__chev" aria-hidden="true" />
    </button>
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
        <ul class="tkp__list" role="list">
          <li v-for="task in tasks" :key="task.id" class="tkp__item" :class="`is-${task.status}`">
            <div class="tkp__row">
              <component
                :is="task.status === 'running' ? ICONS[task.kind] : END_ICONS[task.status]"
                class="tkp__icon"
                :aria-label="task.status === 'running' ? undefined : t(`chat.tasks.${task.status}`)"
                :aria-hidden="task.status === 'running' ? 'true' : undefined"
                :role="task.status === 'running' ? undefined : 'img'"
              />
              <span class="tkp__name" :title="task.title">{{ task.title }}</span>
              <code v-if="commandOf(task)" class="tkp__sub" :title="commandOf(task)">{{ commandOf(task) }}</code>
              <span v-else-if="task.status === 'running' && task.activity" class="tkp__sub tkp__sub--words" :title="task.activity">{{ task.activity }}</span>
              <span v-else-if="task.status === 'error' || task.status === 'stopped'" class="tkp__sub tkp__sub--words">{{ t(`chat.tasks.${task.status}`) }}</span>
              <span v-else class="tkp__sub" />
              <span class="tkp__time tabular">{{ elapsed(task) }}</span>
              <span class="tkp__acts">
                <UiIconButton
                  v-if="task.kind === 'command' || task.kind === 'other'"
                  size="sm"
                  :label="peeking === task.id ? t('chat.tasks.hideOutput') : t('chat.tasks.showOutput')"
                  :active="peeking === task.id"
                  @click="togglePeek(task)"
                >
                  <ScrollText />
                </UiIconButton>
                <UiIconButton v-else-if="childOf(task)" size="sm" :label="t('chat.tasks.openSub')" @click="openChild(task)">
                  <ArrowUpRight />
                </UiIconButton>
                <UiIconButton v-if="task.status === 'running'" size="sm" :label="t('chat.stop')" @click="stopTask(thread.id, task.id)">
                  <CircleStop />
                </UiIconButton>
              </span>
            </div>
            <div v-if="peeking === task.id" class="tkp__out selectable">
              <pre v-if="outputState === 'ready' && plain" :ref="setOutEl">{{ plain }}</pre>
              <p v-else class="tkp__note">{{ outputState === 'loading' ? t('chat.tasks.reading') : outputState === 'ready' ? t('chat.tasks.noOutput') : t('chat.tasks.nothing') }}</p>
            </div>
          </li>
        </ul>
      </div>
    </Teleport>
  </template>
</template>

<style scoped>
/* The status line's one button: a quiet picker-sized chip. */
.tk {
  flex: none;
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 7px;
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--fg-muted);
  white-space: nowrap;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.tk__count { overflow: hidden; text-overflow: ellipsis; }
.tk:hover { background: var(--bg-hover); color: var(--fg); }
.tk.is-open { background: var(--bg-active); color: var(--fg); }
.tk:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tk svg { width: 14px; height: 14px; stroke-width: 1.75; color: var(--fg-subtle); }
.tk .tk__chev { width: 12px; height: 12px; margin-left: -2px; color: var(--fg-faint); }

/* The list: a floating layer over the status line. */
.tkp {
  position: fixed;
  z-index: 80;
  max-width: calc(100vw - 16px);
  border-radius: var(--radius-lg);
  cursor: default;
}
.tkp__list { margin: 0; padding: 0; list-style: none; max-height: min(420px, 60vh); overflow-y: auto; overscroll-behavior: contain; }
.tkp__row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 30px;
  padding: 0 var(--space-1) 0 var(--space-2);
  border-radius: var(--radius-sm);
}
.tkp__row:hover { background: var(--bg-active); }
.tkp__icon { width: 14px; height: 14px; flex: none; stroke-width: 1.75; color: var(--fg-subtle); }
.tkp__name { flex: 0 1 auto; min-width: 0; max-width: 55%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--fg); }
.tkp__sub { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-xs); color: var(--fg-faint); }
.tkp__time { flex: none; font-size: var(--text-xs); color: var(--fg-subtle); }
.tkp__acts { flex: none; display: inline-flex; justify-content: flex-end; min-width: 48px; }
.tkp__acts :deep(svg) { width: 13px; height: 13px; }

/* Finished: dimmed, with how it ended in place of its kind. */
.tkp__item:not(.is-running) .tkp__name { color: var(--fg-subtle); font-weight: 450; }
.tkp__item.is-done .tkp__icon { color: var(--ripe-done); }
.tkp__item.is-error .tkp__icon { color: var(--ripe-error); }
.tkp__item.is-error .tkp__sub--words { color: var(--ripe-error-fg); }
.tkp__item.is-stopped .tkp__icon { color: var(--fg-faint); }

.tkp__out {
  margin: 2px 0 var(--space-1);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  overflow: hidden;
}
.tkp__out pre {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  max-height: 180px;
  overflow: auto;
  font-size: var(--text-xs);
  line-height: 1.6;
  color: var(--fg-muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.tkp__note { margin: 0; padding: var(--space-2) var(--space-3); font-size: var(--text-xs); color: var(--fg-faint); }
</style>
