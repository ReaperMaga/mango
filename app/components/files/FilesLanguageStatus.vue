<script setup lang="ts">
import { RotateCw, Settings2, X } from 'lucide-vue-next'
import type { LspServer } from '~/types/ipc'
import type { ProgressTask, SessionView } from '~/lsp/session'
import { useLanguageServers } from '~/lsp/store'
import { languageService } from '~/lsp/service'
import { useOverlay } from '~/composables/useOverlay'
import { useWorkspace } from '~/stores/workspace'
import { baseName } from '~/utils/paths'

/**
 * How the file's language server is doing, in the editor's header, while one is there to speak of.
 * Work that is over in a moment (a check after each save) is not worth a word in the header.
 * A click opens what each server answering the file is doing, piece by piece, with its progress,
 * and lets the user restart it or cancel work it allows to be cancelled.
 */
const props = defineProps<{
  /** The servers answering the file, its own first: the header speaks of that one. */
  servers: LspServer[]
  root: string
}>()

const BUSY_MS = 800
const WIDTH = 340
const GAP = 4
const MARGIN = 8

const { t } = useI18n()
const store = useLanguageServers()
const ws = useWorkspace()
const own = computed(() => props.servers[0]!)
const view = computed(() => store.session(own.value.id, props.root))

const working = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => !!view.value?.busy, (busy) => {
  clearTimeout(timer)
  if (busy) timer = setTimeout(() => (working.value = true), BUSY_MS)
  else working.value = false
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(timer))

const label = computed(() => {
  const v = view.value
  if (!v || v.state === 'stopped') return ''
  const { name } = own.value
  if (v.state === 'starting') return t('files.server.starting', { name })
  if (v.state === 'restarting') return t('files.server.restarting', { name })
  // The reason names the server itself.
  if (v.state === 'failed') return v.error || t('files.server.failed', { name })
  return working.value && v.busy ? t('files.server.busy', { name, work: v.busy }) : name
})
/** Progress counts up by itself: only the state is announced. */
const announced = computed(() => {
  const state = view.value?.state
  if (!state || state === 'stopped') return ''
  if (state === 'ready') return t('files.server.running', { name: own.value.name })
  return label.value
})
const hint = computed(() => view.value?.error ?? (view.value?.busy ? label.value : t('files.server.running', { name: own.value.name })))

/* ---------- the popover */

interface Row { server: LspServer; view: SessionView }
/** Each server answering the file that runs (or failed) here. */
const rows = computed<Row[]>(() => props.servers.flatMap((server) => {
  const v = store.session(server.id, props.root)
  return v && v.state !== 'stopped' ? [{ server, view: v }] : []
}))

const open = ref(false)
useOverlay(() => open.value)
const btn = ref<HTMLButtonElement | null>(null)
const pop = ref<HTMLElement | null>(null)
const pos = ref({ top: 0, right: 0 })

function place() {
  const r = btn.value?.getBoundingClientRect()
  if (!r) return
  const right = Math.max(MARGIN, Math.min(window.innerWidth - r.right, window.innerWidth - WIDTH - MARGIN))
  pos.value = { top: r.bottom + GAP, right }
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
  if (refocus) btn.value?.focus()
}
const toggle = () => (open.value ? close() : show())
// Nothing left to show (the server stopped): the popover goes with it.
watch(label, (v) => { if (!v) close() })

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  e.preventDefault()
  e.stopPropagation()
  close(true)
}
function onDocDown(e: MouseEvent) {
  const at = e.target as Node
  if (open.value && !btn.value?.contains(at) && !pop.value?.contains(at)) close()
}
function onViewportChange(e: Event) {
  if (!open.value || (e.type === 'scroll' && pop.value?.contains(e.target as Node))) return
  close()
}
onMounted(() => {
  document.addEventListener('mousedown', onDocDown, true)
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('blur', onViewportChange)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocDown, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('blur', onViewportChange)
})

const stateWord = (v: SessionView) => t(`files.server.state.${v.state === 'stopped' ? 'ready' : v.state}`)
/** The work's own words: its title, else its message, else that it works. */
const taskTitle = (task: ProgressTask) => task.title || task.message || t('files.server.working')
const taskDetail = (task: ProgressTask) => (task.title ? task.message : '')

function retry(server: LspServer) {
  languageService()?.retry({ server: server.id, root: props.root })
}
function restart(server: LspServer) {
  languageService()?.restart({ server: server.id, root: props.root })
}
function cancel(server: LspServer, task: ProgressTask) {
  languageService()?.cancel({ server: server.id, root: props.root }, task.token)
}
function openSettings() {
  close()
  ws.openSettings('editor')
}
</script>

<template>
  <span v-if="label" class="fls" :class="`is-${view?.state}`">
    <button
      ref="btn"
      type="button"
      class="btn btn--ghost btn--sm fls__btn"
      :title="open ? undefined : hint"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click="toggle"
    >
      <span v-if="view?.state === 'starting' || view?.state === 'restarting' || (working && view?.busy)" class="btn__spin" aria-hidden="true" />
      <span class="m-cut tabular">{{ label }}</span>
    </button>
    <span class="sr-only" role="status">{{ announced }}</span>
    <UiIconButton v-if="view?.state === 'failed'" :label="t('files.server.startAgain', { name: own.name })" @click="retry(own)"><RotateCw /></UiIconButton>

    <Teleport to="body">
      <div
        v-if="open"
        ref="pop"
        class="flsp pop"
        role="dialog"
        :aria-label="t('files.server.popup')"
        tabindex="-1"
        :style="{ top: `${pos.top}px`, right: `${pos.right}px`, width: `${WIDTH}px`, '--pop-origin': 'top right' }"
        @keydown="onKey"
      >
        <section v-for="{ server, view: v } in rows" :key="server.id" class="flsp__server" :aria-label="server.name">
          <div class="flsp__line">
            <span class="m-name">{{ server.name }}</span>
            <span class="m-grow m-cut m-quiet" :title="root">{{ baseName(root) }}</span>
            <span class="flsp__state" :class="`is-${v.state}`">{{ stateWord(v) }}</span>
            <UiIconButton
              size="sm"
              :label="v.state === 'failed' ? t('files.server.startAgain', { name: server.name }) : t('files.server.restart')"
              :disabled="v.state === 'restarting'"
              @click="v.state === 'failed' ? retry(server) : restart(server)"
            ><RotateCw /></UiIconButton>
          </div>

          <p v-if="v.error" class="flsp__error" :class="{ 'is-failed': v.state === 'failed' }">{{ v.error }}</p>

          <ul v-if="v.tasks.length" class="flsp__tasks">
            <li v-for="task in v.tasks" :key="String(task.token)" class="flsp__task">
              <div class="flsp__line">
                <span class="m-grow m-cut">{{ taskTitle(task) }}</span>
                <span v-if="task.percentage !== null" class="m-quiet m-small tabular">{{ task.percentage }}%</span>
                <UiIconButton v-if="task.cancellable" size="sm" :label="t('files.server.cancel', { work: taskTitle(task) })" @click="cancel(server, task)"><X /></UiIconButton>
              </div>
              <span v-if="taskDetail(task)" class="m-cut m-quiet m-small" :title="taskDetail(task)">{{ taskDetail(task) }}</span>
              <div
                class="flsp__track"
                :class="{ 'is-unknown': task.percentage === null }"
                role="progressbar"
                :aria-label="taskTitle(task)"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="task.percentage ?? undefined"
              >
                <i :style="task.percentage === null ? undefined : { transform: `scaleX(${Math.max(task.percentage, 2) / 100})` }" />
              </div>
            </li>
          </ul>
          <p v-else-if="v.state === 'ready'" class="m-quiet">{{ t('files.server.idle') }}</p>
        </section>

        <div class="pop-foot">
          <button type="button" class="pop-row" @click="openSettings">
            <span class="pop-ic"><Settings2 /></span>
            <span class="pop-label">{{ t('files.server.settings') }}</span>
          </button>
        </div>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.fls { display: inline-flex; align-items: center; flex: 0 1 auto; min-width: 0; }
.fls__btn { min-width: 0; max-width: 280px; }
.fls.is-failed .fls__btn { color: var(--ripe-error-fg); }
</style>

<!-- The popover lives in <body>, outside this component's scoped subtree. -->
<style>
.flsp { position: fixed; z-index: 80; display: flex; flex-direction: column; max-width: calc(100vw - 16px); max-height: min(70vh, 520px); overflow-y: auto; cursor: default; font-size: var(--text-sm); line-height: var(--lh-sm); }
.flsp__server { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0 0 4px 8px; }
.flsp__server + .flsp__server { margin-top: 7px; padding-top: 7px; border-top: 1px solid var(--line); }
.flsp__server p { margin: 0; }
.flsp__line { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 24px; }
.flsp__state { flex: none; color: var(--fg-muted); }
:is(.flsp__state, .flsp__error).is-failed { color: var(--ripe-error-fg); }
.flsp__state:is(.is-starting, .is-restarting) { color: var(--ripe-running-fg); }
.flsp__error { display: -webkit-box; overflow: hidden; color: var(--fg-muted); overflow-wrap: anywhere; -webkit-line-clamp: 4; -webkit-box-orient: vertical; }

.flsp__tasks { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin: 0; padding: 0; list-style: none; }
.flsp__task { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; padding-right: 8px; }
.flsp__track { position: relative; height: 4px; border-radius: var(--radius-pill); background: var(--bg-active); overflow: hidden; }
/* Grows by scaling, not by width: no layout on each report. */
.flsp__track i { display: block; height: 100%; border-radius: inherit; background: var(--fg-muted); transform-origin: left; transition: transform var(--dur-med) var(--ease-out); }
/* How far along is not said: a stretch of the bar travels across it. */
.flsp__track.is-unknown i { position: absolute; inset: 0 auto 0 0; width: 32%; animation: flsp-travel 1.4s var(--ease-in-out) infinite; }
@keyframes flsp-travel { from { transform: translateX(-100%); } to { transform: translateX(320%); } }
@media (prefers-reduced-motion: reduce) {
  .flsp__track i { transition: none; }
  .flsp__track.is-unknown i { animation: none; transform: none; opacity: 0.6; }
}
</style>
