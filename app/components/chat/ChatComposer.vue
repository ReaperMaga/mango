<script setup lang="ts">
import { ArrowUp, ChevronDown, Clock, CornerDownRight, FileText, Mic, Paperclip, Square, X, Zap } from 'lucide-vue-next'
import type { UnlistenFn } from '@tauri-apps/api/event'
import { FOLLOW_UPS, otherFollowUp, useWorkspace, type FollowUp } from '~/stores/workspace'
import type { MenuItem } from '~/types/ui'
import { useVoice } from '~/stores/voice'
import { useModels } from '~/stores/models'
import { useCommands } from '~/stores/commands'
import { useDictation } from '~/composables/useDictation'
import { isMod, modLabel } from '~/composables/useShortcuts'
import { AGENTS, EFFORT_LABELS, type AgentId, type Attachment, type ContextUsage, type Thread } from '~/types/chat'
import { call, isTauri, pickFiles } from '~/composables/useBackend'
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, blobToBase64, formatSize, makeThumb, pastedName } from '~/utils/attachments'
import { baseName } from '~/utils/paths'
import { openImage } from '~/utils/imageViewer'
import ChatCommandMenu, { type CommandMatch } from '~/components/chat/ChatCommandMenu.vue'
import ChatRunMenu, { type RunMenuFrom } from '~/components/chat/ChatRunMenu.vue'
import ChatContextRing from '~/components/chat/ChatContextRing.vue'
import { contextLevel, contextPercent, formatTokens } from '~/agents/context'
import AgentIcon from '~/components/ui/AgentIcon.vue'

/**
 * Message composer. With a thread it sends to that thread; without one
 * (empty pane) it emits `start` so the parent can create the thread first.
 */
const props = withDefaults(defineProps<{
  agent: AgentId
  model: string
  mode: Thread['mode']
  /** null: the CLI's default effort */
  effort?: string | null
  busy?: boolean
  autofocus?: boolean
  placeholder?: string
  large?: boolean
  /** The chat's context window at its last reading (null: none yet). Left out: no meter (no chat yet). */
  context?: ContextUsage | null
  /** The context window is being read from the CLI. */
  contextPending?: boolean
  /** The chat already has messages (switching agent starts a new conversation). */
  started?: boolean
  /** What was written in this chat, newest first: Arrow Up in an empty field brings it back. */
  history?: string[]
}>(), { effort: null, busy: false, autofocus: false, large: false, started: false, history: () => [] })

const emit = defineEmits<{
  /** `how`: what becomes of it while the agent works, for this message only (else the setting). */
  send: [text: string, attachments: Attachment[], how: FollowUp | undefined]
  stop: []
  /** Compact the conversation (`/compact`), from the context meter. */
  compact: []
  'update:model': [model: string]
  /** A model of another agent: the chat (or the draft) moves to that agent. */
  'update:agent': [agent: AgentId, model: string]
  'update:effort': [effort: string | null]
  'update:mode': [mode: Thread['mode']]
}>()

const { t } = useI18n()
const ws = useWorkspace()
const text = defineModel<string>('text', { default: '' })
const ta = ref<HTMLTextAreaElement | null>(null)

function autosize() {
  const el = ta.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 280)}px`
}
watch(text, () => nextTick(autosize))

const canSend = computed(() => !!(text.value.trim() || attachments.value.length) && !pending.value.length)

/** While the agent works, `how` (else the setting) steers it into the turn, queues it (see ChatQueue) or stops the turn for it. */
function submit(how?: FollowUp) {
  if (!canSend.value) return
  emit('send', text.value, attachments.value, how)
  text.value = ''
  attachments.value = []
  armFiles()
}

/* Arrow Up in an empty field recalls what you sent before, and Arrow Down goes back; typing anything leaves it. */
let recall = -1
let recalled = ''
let unsent = ''
function onHistoryKey(e: KeyboardEvent): boolean {
  if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey || e.isComposing || !props.history.length) return false
  if (recall >= 0 && text.value !== recalled) recall = -1 // edited since: it is a draft again
  if (recall < 0 && (e.key === 'ArrowDown' || text.value.trim() || attachments.value.length)) return false
  e.preventDefault()
  if (recall < 0) unsent = text.value
  recall = Math.max(-1, Math.min(props.history.length - 1, recall + (e.key === 'ArrowUp' ? 1 : -1)))
  recalled = recall < 0 ? unsent : props.history[recall]!
  text.value = recalled
  return true
}

function onKey(e: KeyboardEvent) {
  if (menuOpen.value && onMenuKey(e)) return
  if (onHistoryKey(e)) return
  if (e.code === 'Space' && e.shiftKey && isMod(e)) {
    e.preventDefault()
    toggleDictation()
    return
  }
  if (e.key === 'Escape' && listening.value) {
    // Discard the recording; the pane's Escape (stop the agent) waits for the next press.
    e.preventDefault()
    e.stopPropagation()
    dictation.cancel()
    return
  }
  if (e.key === 'Enter' && !e.isComposing) {
    // Send key "Enter": Enter sends, Shift+Enter breaks the line, Ctrl/Cmd+Enter sends the other way (see Settings > Chats).
    // Send key "Ctrl/Cmd+Enter": that sends, Ctrl/Cmd+Shift+Enter sends the other way, Enter breaks the line.
    const mod = isMod(e)
    if (ws.sendKey === 'enter' ? e.shiftKey && !mod : !mod) return
    e.preventDefault()
    submit((ws.sendKey === 'enter' ? mod : e.shiftKey) ? otherFollowUp(ws.followUp) : undefined)
  }
}

/* ---------- slash commands: typing "/" at the start lists the agent's commands ---------- */

const commands = useCommands()
const menuId = useId()
const focused = ref(false)
/** Escape closes the list until the text stops being a bare command name. */
const dismissed = ref(false)
const activeMatch = ref(0)

/** What follows the slash while only a command name is typed; null otherwise. */
const slashQuery = computed(() => {
  const m = /^\/([\w.:-]*)$/.exec(text.value)
  return m ? m[1]!.toLowerCase() : null
})
watch(slashQuery, (q, before) => {
  if (q === null) dismissed.value = false
  if (q !== before) activeMatch.value = 0
  // Opening the list is the moment to catch up with commands added since the last look.
  if (q === '' && before == null) void commands.refresh(props.agent, ws.activeProjectPath)
})

/** Name prefix first, then a prefix of an alias or of the part after a plugin's "plugin:", then anywhere in the name. */
const matches = computed<CommandMatch[]>(() => {
  const q = slashQuery.value
  if (q === null) return []
  const all = commands.list(props.agent, ws.activeProjectPath)
  if (!q) return all.map(command => ({ command, at: null }))
  const ranked: Array<CommandMatch & { rank: number; order: number }> = []
  all.forEach((command, order) => {
    const name = command.name.toLowerCase()
    const at = name.indexOf(q)
    const tail = name.lastIndexOf(':') + 1
    let rank = -1
    if (at === 0) rank = 0
    else if (tail > 0 && name.startsWith(q, tail)) rank = 1
    else if (command.aliases?.some(a => a.toLowerCase().startsWith(q))) rank = 1
    else if (at > 0) rank = 2
    if (rank >= 0) ranked.push({ command, at: at >= 0 ? at : null, rank, order })
  })
  return ranked.sort((a, b) => a.rank - b.rank || a.order - b.order).map(({ command, at }) => ({ command, at }))
})

const menuOpen = computed(() => focused.value && !dismissed.value && slashQuery.value !== null)
const commandMenu = ref<InstanceType<typeof ChatCommandMenu> | null>(null)
const activeOption = computed(() => (menuOpen.value && matches.value.length ? commandMenu.value?.optionId(activeMatch.value) : undefined))

/** Puts the command in the box; one that takes nothing goes out at once when `send` is set. */
function pickCommand(i: number, send: boolean) {
  const m = matches.value[i]
  if (!m) return
  const name = `/${m.command.name}`
  if (send && !m.command.argumentHint) {
    text.value = name
    nextTick(submit)
    return
  }
  text.value = `${name} `
  nextTick(() => {
    const el = ta.value
    el?.focus()
    el?.setSelectionRange(text.value.length, text.value.length)
  })
}

/** Keys while the list is open. True when the key was the list's. */
function onMenuKey(e: KeyboardEvent): boolean {
  const n = matches.value.length
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    dismissed.value = true
    return true
  }
  if (!n) return false
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    activeMatch.value = (activeMatch.value + (e.key === 'ArrowDown' ? 1 : -1) + n) % n
    return true
  }
  if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault()
    pickCommand(activeMatch.value, false)
    return true
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    // A name typed out in full is sent as typed; otherwise Enter takes the highlighted one.
    const exact = matches.value.findIndex(m => m.command.name.toLowerCase() === slashQuery.value)
    pickCommand(exact >= 0 ? exact : activeMatch.value, true)
    return true
  }
  return false
}

/* ---------- attachments: paste, pick or drop; stored on disk by the backend ---------- */

const attachments = defineModel<Attachment[]>('attachments', { default: () => [] })
/** Files on their way into the store, shown as placeholders. */
const pending = ref<{ key: number; name: string }[]>([])
let pendingKey = 0
const attachError = ref<string | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const formEl = ref<HTMLFormElement | null>(null)
const dropping = ref(false)

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

async function attach(jobs: { name: string; store: () => Promise<Attachment> }[]) {
  if (!jobs.length) return
  attachError.value = null
  const room = Math.max(0, MAX_ATTACHMENTS - attachments.value.length - pending.value.length)
  if (jobs.length > room) attachError.value = t('chat.composer.tooMany', { n: MAX_ATTACHMENTS })
  await Promise.all(jobs.slice(0, room).map(async (job) => {
    const key = ++pendingKey
    pending.value = [...pending.value, { key, name: job.name }]
    armFiles()
    try {
      const a = await job.store()
      attachments.value = [...attachments.value, a]
    } catch (e) {
      attachError.value = t('chat.composer.attachFailed', { name: job.name, error: errText(e) })
    } finally {
      pending.value = pending.value.filter(p => p.key !== key)
      armFiles()
    }
  }))
  ta.value?.focus()
}

/** Bytes from the clipboard or the browser's file input. */
const fromFile = (file: File, index: number) => {
  const name = pastedName(file, index)
  return {
    name,
    store: async (): Promise<Attachment> => {
      if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(t('chat.composer.tooBig', { size: formatSize(file.size), limit: formatSize(MAX_ATTACHMENT_BYTES) }))
      const data = await blobToBase64(file)
      const info = await call('attachment_save', { name, data })
      return { ...info, thumb: await makeThumb(info.mime, data) }
    },
  }
}

/** A file on disk, picked natively or dropped on the window. */
const fromPath = (path: string) => ({
  name: baseName(path),
  store: async (): Promise<Attachment> => {
    const info = await call('attachment_import', { path })
    const thumb = info.mime.startsWith('image/') ? await makeThumb(info.mime, await call('attachment_read', { path: info.path })) : undefined
    return { ...info, thumb }
  },
})

/** Opens the composer's images in the viewer, at `id`. */
function viewAttachment(id: string) {
  const images = attachments.value.filter(a => a.thumb)
  openImage(images, images.findIndex(a => a.id === id))
}

function removeAttachment(id: string) {
  attachments.value = attachments.value.filter(a => a.id !== id)
  armFiles()
  ta.value?.focus()
}

/*
 * The attachment strip opens and closes by sliding its height, but only for this composer's own
 * actions (attach, remove, send): switching chats swaps in another draft and should just show it.
 * Arm after the change, so the flag lives exactly until the render it causes has run.
 */
let filesArmed = false
function armFiles() {
  filesArmed = true
  void nextTick(() => (filesArmed = false))
}

function slideFiles(node: Element, open: boolean, done: () => void) {
  const el = node as HTMLElement
  if (!filesArmed) return done()
  const height = `${el.offsetHeight}px`
  const margin = getComputedStyle(el).marginBottom
  const shut = { height: '0px', marginBottom: '0px', opacity: '0' }
  const full = { height, marginBottom: margin, opacity: '1' }
  Object.assign(el.style, open ? shut : full, { overflow: 'hidden' })
  void el.offsetHeight
  el.style.transition = 'height var(--dur-med) var(--ease-out), margin-bottom var(--dur-med) var(--ease-out), opacity var(--dur-med) var(--ease-out)'
  Object.assign(el.style, open ? full : shut)
  let fallback: ReturnType<typeof setTimeout> | undefined
  const finish = () => {
    clearTimeout(fallback)
    el.removeEventListener('transitionend', onEnd)
    for (const p of ['height', 'marginBottom', 'opacity', 'overflow', 'transition'] as const) el.style[p] = ''
    done()
  }
  function onEnd(e: TransitionEvent) {
    if (e.target === el && e.propertyName === 'height') finish()
  }
  el.addEventListener('transitionend', onEnd)
  // In case no transitionend comes (the element left the document, the height did not change).
  fallback = setTimeout(finish, 600)
}

/** Pasting files (a screenshot, files copied in the file manager) attaches them; pasted text stays text. */
function onPaste(e: ClipboardEvent) {
  const data = e.clipboardData
  const files = [...(data?.files ?? [])]
  if (!files.length || data?.getData('text/plain')) return
  e.preventDefault()
  void attach(files.map(fromFile))
}

async function pick() {
  if (!isTauri()) {
    fileInput.value?.click()
    return
  }
  try {
    void attach((await pickFiles()).map(fromPath))
  } catch (e) {
    attachError.value = errText(e)
  }
}

function onFileInput(e: Event) {
  const input = e.target as HTMLInputElement
  void attach([...(input.files ?? [])].map(fromFile))
  input.value = ''
}

/*
 * Dropping files from the OS. The desktop webview takes HTML5 drag and drop over (AGENTS.md),
 * so this listens to the window's own drop events and checks whether they land on this
 * composer's pane (the nearest [data-drop-zone], else the composer itself).
 */
let unlistenDrop: UnlistenFn | undefined
let unmounted = false
function overZone(pos: { x: number; y: number }) {
  const zone = (formEl.value?.closest('[data-drop-zone]') ?? formEl.value) as HTMLElement | null
  if (!zone) return false
  const r = zone.getBoundingClientRect()
  const x = pos.x / window.devicePixelRatio
  const y = pos.y / window.devicePixelRatio
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
}
onMounted(async () => {
  if (!isTauri()) return
  const { getCurrentWebview } = await import('@tauri-apps/api/webview')
  const off = await getCurrentWebview().onDragDropEvent(({ payload: p }) => {
    if (p.type === 'leave') dropping.value = false
    else if (p.type === 'enter' || p.type === 'over') dropping.value = overZone(p.position)
    else if (p.type === 'drop') {
      const hit = overZone(p.position)
      dropping.value = false
      if (hit) void attach(p.paths.map(fromPath))
    }
  })
  if (unmounted) off()
  else unlistenDrop = off
})
onBeforeUnmount(() => {
  unmounted = true
  unlistenDrop?.()
})

let attachErrorTimer: ReturnType<typeof setTimeout> | undefined
watch(attachError, (msg) => {
  clearTimeout(attachErrorTimer)
  if (msg) attachErrorTimer = setTimeout(() => (attachError.value = null), 8000)
})
onBeforeUnmount(() => clearTimeout(attachErrorTimer))

/* ---------- voice input ---------- */

const voice = useVoice()

/**
 * The words shown while recording: where they go (the text around them) and
 * what the field held after the last update. Typing in the field during a
 * recording ends the live preview; the final text is then inserted at the caret.
 */
let live: { before: string, after: string, shown: string } | null = null

/** Shows the words said so far in place; `null` takes the preview back out. */
function showLive(words: string | null) {
  if (live && text.value !== live.shown) live = null // the user edited: leave their text alone
  if (words === null) {
    if (live) text.value = live.before + live.after
    live = null
    return
  }
  if (!live) {
    const el = ta.value
    const value = text.value
    const from = el?.selectionStart ?? value.length
    const to = el?.selectionEnd ?? value.length
    live = { before: value.slice(0, from), after: value.slice(to), shown: value }
  }
  const { before, after } = live
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const trail = after && !/^\s/.test(after) ? ' ' : ''
  live.shown = text.value = before + lead + words + trail + after
}

/** Puts dictated text where the caret is, with a space on either side where needed. */
function insertText(words: string) {
  const el = ta.value
  let value = text.value
  let from = el?.selectionStart ?? value.length
  let to = el?.selectionEnd ?? value.length
  if (live && value === live.shown) {
    // Replace the preview with the final text.
    value = live.before + live.after
    from = to = live.before.length
  }
  live = null
  const before = value.slice(0, from)
  const after = value.slice(to)
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const trail = after && !/^\s/.test(after) ? ' ' : ''
  text.value = before + lead + words + trail + after
  const caret = (before + lead + words + trail).length
  nextTick(() => {
    el?.focus()
    el?.setSelectionRange(caret, caret)
    if (voice.sendAfter) submit()
  })
}

const dictation = useDictation(insertText, showLive)
const { phase: dictationPhase, error: dictationError } = dictation
const listening = computed(() => dictationPhase.value === 'recording' || dictationPhase.value === 'starting')
const dictationShortcut = computed(() => `${modLabel()}+Shift+Space`)
const micLabel = computed(() => {
  if (listening.value) return t('chat.composer.stopTranscribe')
  if (dictationPhase.value === 'transcribing') return t('chat.composer.transcribing')
  return voice.ready ? t('chat.composer.dictate') : t('chat.composer.setUpVoice')
})
const elapsed = computed(() => {
  const s = dictation.seconds.value
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})
/** Five bars, each lit once the level passes its step. */
const bars = computed(() => [0.08, 0.2, 0.35, 0.55, 0.75].map(step => dictation.level.value > step))

async function toggleDictation() {
  if (dictationPhase.value === 'idle') {
    await voice.ensureLoaded()
    if (!voice.ready) {
      ws.openSettings('voice')
      return
    }
  }
  dictation.toggle()
  ta.value?.focus()
}

let errorTimer: ReturnType<typeof setTimeout> | undefined
watch(dictationError, (msg) => {
  clearTimeout(errorTimer)
  if (msg) errorTimer = setTimeout(() => (dictationError.value = null), 8000)
})
onBeforeUnmount(() => clearTimeout(errorTimer))

onMounted(() => {
  void voice.ensureLoaded()
  autosize()
  if (props.autofocus) ta.value?.focus()
})
defineExpose({ focus: () => ta.value?.focus() })

/* ---------- model and effort: the lists come from the CLI itself (stores/models.ts) ---------- */

const models = useModels()
/** Where the chat's agent runs decides its models: a remote project's CLI may offer others than this computer's. */
const where = computed(() => ws.activeProjectPath)
watch(() => [props.agent, where.value] as const, ([agent, cwd]) => void models.refresh(agent, cwd), { immediate: true })
watch(() => [props.agent, ws.activeProjectPath] as const, ([agent, cwd]) => void commands.refresh(agent, cwd), { immediate: true })

/** A model picked in the run menu: the chat's own agent keeps its effort if the new model takes it. */
function pickModel(agent: AgentId, id: string) {
  if (agent !== props.agent) {
    emit('update:agent', agent, id)
    return
  }
  emit('update:model', id)
  if (props.effort && !models.efforts(agent, id, where.value).includes(props.effort)) emit('update:effort', null)
}

const efforts = computed(() => models.efforts(props.agent, props.model, where.value))
/** The level the CLI picks when none is chosen, when it says (both report it with their model lists). */
const fallbackEffort = computed(() => models.find(props.agent, props.model, where.value)?.defaultEffort)
/**
 * The level the chat runs at: the chosen one, else the CLI's default.
 * Until the CLI has answered (or for a model it gives no default for) that reads "Default".
 */
const effortText = computed(() => {
  const level = props.effort ?? fallbackEffort.value
  if (!level) return t('chat.effort.default')
  return EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level
})
const effortTitle = computed(() => {
  if (props.effort) return t('chat.effort.is', { level: effortText.value })
  const agent = AGENTS[props.agent].name
  return fallbackEffort.value ? t('chat.effort.isDefaultLevel', { level: effortText.value, agent }) : t('chat.effort.isDefault', { agent })
})
/** The run button: the model, then the effort and the permission mode. */
const runSub = computed(() => [...(efforts.value.length ? [effortText.value] : []), t(`general.modes.${props.mode}.label`)])
const runTitle = computed(() => [
  `${AGENTS[props.agent].name}: ${models.label(props.agent, props.model, where.value)}`,
  ...(efforts.value.length ? [effortTitle.value] : []),
  t('chat.composer.permissions', { mode: t(`general.modes.${props.mode}.label`) }),
].join('\n'))

/* ---------- the run menu and the context ring ---------- */

const runMenu = ref<InstanceType<typeof ChatRunMenu> | null>(null)
const runEl = ref<HTMLElement | null>(null)
const contextEl = ref<HTMLElement | null>(null)
/** Which button the menu is open over, for their pressed look and `aria-expanded`. */
const menuFrom = ref<RunMenuFrom | null>(null)

const contextPct = computed(() => contextPercent(props.context))
const contextTone = computed(() => (props.context ? contextLevel(props.context) : 'ok'))
const contextLabel = computed(() => {
  const name = AGENTS[props.agent].name
  const c = props.context
  if (!c) return t('chat.context.labelEmpty', { text: props.contextPending ? t('chat.context.reading', { agent: name }) : t('chat.context.noReading', { agent: name }) })
  if (contextPct.value === null) return t('chat.context.labelUsed', { used: formatTokens(c.used) })
  return t('chat.context.labelFull', { pct: contextPct.value, total: c.max ? t('chat.context.of', { used: formatTokens(c.used), max: formatTokens(c.max) }) : formatTokens(c.used) })
})

const ph = computed(() => props.placeholder ?? (props.busy
  ? t(`chat.composer.${ws.followUp}Placeholder`, { agent: AGENTS[props.agent].name })
  : t('chat.composer.placeholder', { agent: AGENTS[props.agent].name })))
const sendKeyName = computed(() => (ws.sendKey === 'enter' ? 'Enter' : `${modLabel()}+Enter`))
const otherKeyName = computed(() => (ws.sendKey === 'enter' ? `${modLabel()}+Enter` : `${modLabel()}+Shift+Enter`))
const sendTitle = computed(() => (props.busy
  ? t(`chat.composer.${ws.followUp}Title`, { agent: AGENTS[props.agent].name, key: sendKeyName.value })
  : t('chat.composer.sendTitle', { key: sendKeyName.value })))

/** While the agent works, the arrow beside Send offers every way to send this one message, with its keys. */
const FOLLOW_UP_ICONS = { steer: CornerDownRight, queue: Clock, now: Zap } as const
const followUpItems = computed<MenuItem[]>(() => FOLLOW_UPS.map(f => ({
  label: t(`chat.composer.followUp.${f}`),
  hint: t(`chat.composer.followUp.${f}Hint`, { agent: AGENTS[props.agent].name }),
  icon: FOLLOW_UP_ICONS[f],
  kbd: f === ws.followUp ? sendKeyName.value : f === otherFollowUp(ws.followUp) ? otherKeyName.value : undefined,
  onSelect: () => submit(f),
})))
</script>

<template>
  <form
    ref="formEl"
    class="cp"
    :class="{ 'cp--large': large, 'is-busy': busy, 'is-dropping': dropping }"
    @submit.prevent="submit()"
    @click.self="ta?.focus()"
  >
    <Transition :css="false" @enter="(el, done) => slideFiles(el, true, done)" @leave="(el, done) => slideFiles(el, false, done)">
      <ul v-if="attachments.length || pending.length" class="cp__files" :aria-label="t('chat.attachments')">
        <li
          v-for="a in attachments"
          :key="a.id"
          class="cp__file"
          :class="{ 'cp__file--image': a.thumb }"
          :title="`${a.name} · ${formatSize(a.size)}`"
        >
          <button v-if="a.thumb" type="button" class="cp__thumb-btn" :aria-label="t('chat.view', { name: a.name })" @click="viewAttachment(a.id)">
            <img class="cp__thumb" :src="a.thumb" alt="">
          </button>
          <template v-else>
            <FileText class="cp__file-icon" aria-hidden="true" />
            <span class="cp__file-meta">
              <span class="cp__file-name">{{ a.name }}</span>
              <span class="cp__file-size tabular">{{ formatSize(a.size) }}</span>
            </span>
          </template>
          <button type="button" class="cp__file-x" :aria-label="t('chat.composer.remove', { name: a.name })" @click="removeAttachment(a.id)">
            <X />
          </button>
        </li>
        <li v-for="p in pending" :key="p.key" class="cp__file is-pending" :title="t('chat.composer.attachingName', { name: p.name })">
          <span class="cp__spin" aria-hidden="true" />
          <span class="cp__file-meta">
            <span class="cp__file-name">{{ p.name }}</span>
            <span class="cp__file-size">{{ t('chat.composer.attaching') }}</span>
          </span>
        </li>
      </ul>
    </Transition>
    <p v-if="dropping" class="cp__drop" aria-hidden="true">{{ t('chat.composer.drop') }}</p>
    <input ref="fileInput" type="file" multiple hidden @change="onFileInput">
    <textarea
      ref="ta"
      v-model="text"
      class="cp__input"
      rows="1"
      :placeholder="ph"
      :aria-label="ph"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="menuOpen && matches.length > 0"
      :aria-controls="menuOpen && matches.length ? menuId : undefined"
      :aria-activedescendant="activeOption"
      @keydown="onKey"
      @paste="onPaste"
      @focus="focused = true"
      @blur="focused = false"
    />
    <ChatCommandMenu
      v-if="menuOpen"
      :id="menuId"
      ref="commandMenu"
      :anchor="formEl"
      :matches="matches"
      :active="activeMatch"
      :query="slashQuery ?? ''"
      :agent-name="AGENTS[agent].name"
      @hover="i => (activeMatch = i)"
      @pick="i => pickCommand(i, true)"
    />
    <div class="cp__bar">
      <!-- How the chat runs, behind one button: its menu goes a step deeper per setting (ChatRunMenu). -->
      <button
        ref="runEl"
        type="button"
        class="cp__run"
        :class="{ 'is-open': menuFrom === 'run' }"
        :title="runTitle"
        aria-haspopup="menu"
        :aria-expanded="menuFrom === 'run'"
        @click="runMenu?.toggle('run')"
      >
        <AgentIcon :agent="agent" class="cp__agent" />
        <span class="cp__run-text">{{ models.label(agent, model, where) }}<span v-for="(part, i) in runSub" :key="i" class="cp__run-sub"> · {{ part }}</span></span>
        <ChevronDown class="cp__chev" aria-hidden="true" />
      </button>
      <ChatRunMenu
        ref="runMenu"
        :agent="agent"
        :model="model"
        :mode="mode"
        :effort="effort"
        :efforts="efforts"
        :fallback-effort="fallbackEffort"
        :busy="busy"
        :started="started"
        :context="context"
        :context-pending="contextPending"
        :run-el="runEl"
        :context-el="contextEl"
        @pick="pickModel"
        @update:effort="e => emit('update:effort', e)"
        @update:mode="m => emit('update:mode', m)"
        @compact="emit('compact')"
        @open="f => (menuFrom = f)"
      />

      <span class="cp__spacer" />
      <div class="cp__voice" role="status" aria-live="polite">
        <template v-if="listening">
          <span class="cp__rec" aria-hidden="true" />
          <span class="cp__time tabular" :aria-label="t('chat.composer.recording')">{{ elapsed }}</span>
          <span class="cp__meter" aria-hidden="true">
            <span v-for="(on, i) in bars" :key="i" class="cp__level" :class="{ 'is-on': on }" />
          </span>
        </template>
        <span v-else-if="dictationPhase === 'transcribing'" class="cp__voice-text">
          <span class="cp__spin" aria-hidden="true" />{{ t('chat.composer.transcribing') }}
        </span>
        <span v-else-if="dictationError" class="cp__voice-text cp__voice-text--error" :title="dictationError">
          {{ dictationError }}
        </span>
        <span v-else-if="attachError" class="cp__voice-text cp__voice-text--error" :title="attachError">
          {{ attachError }}
        </span>
      </div>
      <!-- Context: a bare ring; its numbers and Compact are a step of the run menu. The level shows once it is high. -->
      <button
        v-if="context !== undefined && !listening"
        ref="contextEl"
        type="button"
        class="cp__cx"
        :class="[contextTone !== 'ok' && `is-${contextTone}`, { 'is-open': menuFrom === 'context' }]"
        :title="contextLabel"
        :aria-label="contextLabel"
        aria-haspopup="menu"
        :aria-expanded="menuFrom === 'context'"
        @click="runMenu?.toggle('context')"
      >
        <ChatContextRing :pct="contextPct" :level="contextTone" :pending="contextPending && !context" />
        <span v-if="contextTone !== 'ok' && contextPct !== null" class="cp__cx-pct tabular">{{ contextPct }}%</span>
      </button>
      <UiIconButton
        v-if="listening"
        class="cp__keep"
        size="sm"
        :label="t('chat.composer.discard')"
        shortcut="Esc"
        @click="dictation.cancel()"
      >
        <X />
      </UiIconButton>
      <UiIconButton v-else size="sm" :label="t('chat.composer.attach')" @click="pick"><Paperclip /></UiIconButton>
      <button
        type="button"
        class="cp__mic"
        :class="{ 'is-on': listening }"
        :aria-label="micLabel"
        :aria-pressed="listening"
        :title="`${micLabel} (${dictationShortcut})`"
        :disabled="dictationPhase === 'transcribing'"
        @click="toggleDictation"
      >
        <Square v-if="listening" class="cp__mic-stop" />
        <Mic v-else />
      </button>
      <button
        v-if="busy"
        type="button"
        class="cp__send cp__send--stop"
        :aria-label="t('chat.stop')"
        :title="t('chat.composer.stopTitle')"
        @click="emit('stop')"
      >
        <Square />
      </button>
      <UiMenu
        v-if="busy && canSend"
        class="cp__follow"
        :items="followUpItems"
        placement="top-end"
        :width="300"
        :max-width="380"
        :label="t('chat.composer.followUp.menu')"
      >
        <template #default="{ open: menuOpen, toggle }">
          <div class="cp__split" :class="{ 'is-open': menuOpen }">
            <button type="submit" class="cp__send cp__split-main" :aria-label="t(`chat.composer.followUp.${ws.followUp}`)" :title="sendTitle">
              <ArrowUp />
            </button>
            <button
              type="button"
              class="cp__send cp__split-more"
              :aria-label="t('chat.composer.followUp.menu')"
              aria-haspopup="menu"
              :aria-expanded="menuOpen"
              :title="menuOpen ? undefined : t('chat.composer.followUp.menu')"
              @click="toggle"
            >
              <ChevronDown />
            </button>
          </div>
        </template>
      </UiMenu>
      <button
        v-else-if="!busy"
        type="submit"
        class="cp__send"
        :disabled="!canSend"
        :aria-label="t('chat.composer.send')"
        :title="sendTitle"
      >
        <ArrowUp />
      </button>
    </div>
  </form>
</template>

<style scoped>
/* A block one step up from the island, with a hairline edge that takes the accent while you write. */
.cp {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px var(--space-2) var(--space-2) 14px;
  background: var(--bg-panel);
  border-radius: var(--radius-lg);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  cursor: text;
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.cp.is-dropping { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
/* The new-chat screen's composer: more room to write, and a larger hand. */
.cp--large { padding: 14px var(--space-3) 10px var(--space-4); }
.cp { position: relative; }
.cp__drop {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: grid;
  place-items: center;
  margin: 0;
  border-radius: inherit;
  background: color-mix(in oklab, var(--bg-panel) 88%, transparent);
  font-size: var(--text-sm);
  font-weight: 540;
  color: var(--accent-ink);
  pointer-events: none;
}

.cp__files {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 0 0 var(--space-2);
  padding: 0;
  list-style: none;
  cursor: default;
}
.cp__file {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 48px;
  max-width: 220px;
  padding: 0 var(--space-3) 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-raised);
}
.cp__file--image { width: 48px; padding: 0; overflow: hidden; background: var(--bg-inset); }
.cp__thumb-btn { display: block; width: 100%; height: 100%; padding: 0; cursor: zoom-in; }
.cp__thumb-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; border-radius: var(--radius-md); }
.cp__thumb { width: 100%; height: 100%; object-fit: cover; display: block; }
.cp__file-icon { flex: none; width: 18px; height: 18px; stroke-width: 1.75; color: var(--fg-subtle); }
.cp__file-meta { display: flex; flex-direction: column; min-width: 0; line-height: var(--leading-tight); }
.cp__file-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: var(--text-xs); font-weight: 540; color: var(--fg); }
.cp__file-size { font-size: var(--text-2xs); color: var(--fg-subtle); }
.cp__file.is-pending { color: var(--fg-subtle); }
.cp__file.is-pending .cp__file-name { color: var(--fg-muted); }
.cp__file-x {
  position: absolute;
  top: 3px;
  right: 3px;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: var(--radius-pill);
  background: var(--bg-canvas);
  border: 1px solid var(--line);
  color: var(--fg-muted);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.cp__file-x svg { width: 11px; height: 11px; stroke-width: 2.25; }
.cp__file:hover .cp__file-x, .cp__file-x:focus-visible { opacity: 1; }
.cp__file-x:hover { color: var(--fg); }
.cp__file-x:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }

.cp__input {
  width: 100%;
  /* In a chat with history: room for a line or two before it has to grow (the new-chat composer is larger). */
  min-height: 40px;
  max-height: 280px;
  padding: 0 var(--space-1);
  resize: none;
  border: 0;
  background: transparent;
  font-size: var(--text-md);
  line-height: 1.55;
  color: var(--fg);
}
.cp--large .cp__input { min-height: 64px; font-size: var(--text-lg); }
.cp__input:focus-visible { outline: none; }
.cp__input::placeholder { color: var(--fg-faint); }
.cp__bar { display: flex; align-items: center; gap: 2px; cursor: default; }
.cp__spacer { flex: 1; }

/* The run button: the agent's mark, the model, then effort and permissions quieter; a picker-sized ghost button. */
.cp__run {
  flex: 0 1 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  height: 26px;
  padding: 0 7px;
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--fg-muted);
  white-space: nowrap;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.cp__run:hover { background: var(--bg-hover); color: var(--fg); }
/* Open, it stays marked, as every opener is (base.css). */
.cp__run.is-open { background: var(--bg-active); color: var(--fg); }
.cp__run:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -1px; }
.cp__run-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cp__run-sub { font-weight: 450; color: var(--fg-subtle); }
.cp__run .cp__agent { width: 14px; height: 14px; flex: none; }
.cp__run .cp__chev { width: 12px; height: 12px; flex: none; margin-left: -2px; stroke-width: 2; color: var(--fg-faint); }

/* The context ring: bare, an icon button's size; its percentage beside it once the level is high. */
.cp__cx {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 26px;
  height: 26px;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  color: var(--fg-subtle);
  font-size: var(--text-xs);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.cp__cx:hover { background: var(--bg-hover); color: var(--fg); }
.cp__cx.is-open { background: var(--bg-active); color: var(--fg); }
.cp__cx:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -1px; }
.cp__cx.is-high .cp__cx-pct { color: var(--ripe-running-fg); }
.cp__cx.is-full .cp__cx-pct { color: var(--ripe-error-fg); }

/* Narrow panes (split view at small window sizes): the model stays, effort and permissions go, and the attach button. */
@container (max-width: 400px) {
  .cp__run-sub { display: none; }
  .cp__bar :deep(.icon-btn:not(.cp__keep)) { display: none; }
  .cp__voice-text--error { display: none; }
}

.cp__voice {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  /* Gives way before the agent, model and permission chips do. */
  flex-shrink: 100;
  margin-right: var(--space-1);
  font-size: var(--text-xs);
  color: var(--fg-subtle);
}
.cp__voice:empty { display: none; }
.cp__voice-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.cp__voice-text--error { display: block; max-width: 36ch; color: var(--ripe-error-fg); }
.cp__rec {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ripe-error);
  animation: cp-rec 1.4s var(--ease-in-out) infinite;
}
@keyframes cp-rec { 50% { opacity: 0.35; } }
.cp__time { color: var(--fg-muted); }
.cp__meter { display: inline-flex; align-items: center; gap: 2px; height: 12px; }
.cp__level {
  width: 2px;
  border-radius: var(--radius-pill);
  background: var(--line-strong);
  transition: background var(--dur-fast) var(--ease-out);
}
.cp__level:nth-child(1) { height: 4px; }
.cp__level:nth-child(2) { height: 6px; }
.cp__level:nth-child(3) { height: 8px; }
.cp__level:nth-child(4) { height: 10px; }
.cp__level:nth-child(5) { height: 12px; }
.cp__level.is-on { background: var(--fg-muted); }
.cp__spin {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid currentColor;
  border-right-color: transparent;
  animation: cp-spin 0.7s linear infinite;
}
@keyframes cp-spin { to { transform: rotate(360deg); } }

.cp__mic {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin-left: 2px;
  border-radius: var(--radius-sm);
  color: var(--fg-subtle);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.cp__mic svg { width: 16px; height: 16px; stroke-width: 1.85; }
.cp__mic:hover:not(:disabled) { background: var(--bg-hover); color: var(--fg); }
.cp__mic.is-on { background: var(--bg-active); color: var(--fg); }
.cp__mic .cp__mic-stop { width: 10px; height: 10px; fill: currentColor; }
.cp__mic:disabled { opacity: 0.5; }

@media (prefers-reduced-motion: reduce) {
  .cp__rec, .cp__spin { animation: none; }
  .cp__file-x { transition: none; }
}

.cp__send {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin-left: var(--space-1);
  border-radius: var(--radius-md);
  background: var(--paint-accent);
  color: var(--accent-fg);
  transition: background var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.cp__send svg { width: 15px; height: 15px; stroke-width: 2.25; }
.cp__send:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.cp__send:hover:not(:disabled) { background: var(--paint-accent-hover); }
.cp__send:active:not(:disabled) { transform: scale(0.94); }
.cp__send:disabled { background: var(--bg-hover); color: var(--fg-faint); }
/* While the agent works the square stops it in Bruise Red, beside the queueing send arrow once there is text. */
.cp__send.cp__send--stop { background: var(--ripe-error); color: var(--bg-canvas); }
.cp__send.cp__send--stop svg { width: 11px; height: 11px; fill: currentColor; }
.cp__send.cp__send--stop:hover:not(:disabled) { background: var(--ripe-error-fg); }
/* While the agent works: Send in the way chosen in Settings, and an arrow beside it for the other ways, one key. */
.cp__follow { flex: none; margin-left: var(--space-1); }
.cp__split { display: inline-flex; align-items: stretch; }
.cp__split .cp__send { margin-left: 0; }
.cp__split-main { border-radius: var(--radius-md) 0 0 var(--radius-md); }
.cp__split-more {
  width: 18px;
  border-radius: 0 var(--radius-md) var(--radius-md) 0;
  box-shadow: inset 1px 0 0 color-mix(in oklab, var(--accent-fg) 28%, transparent);
}
.cp__split-more svg { width: 12px; height: 12px; stroke-width: 2.25; }
.cp__split.is-open .cp__split-more { background: var(--paint-accent-hover); }
.cp__split .cp__send:active:not(:disabled) { transform: none; }
</style>
