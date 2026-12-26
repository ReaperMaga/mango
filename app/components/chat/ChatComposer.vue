<script setup lang="ts">
import { ArrowUp, ChevronDown, Mic, Paperclip, Square, X } from 'lucide-vue-next'
import { useAttachmentInput } from '~/composables/useAttachmentInput'
import { useWorkspace } from '~/stores/workspace'
import { useVoice } from '~/stores/voice'
import { useModels } from '~/stores/models'
import { useCommands } from '~/stores/commands'
import { useAgentCalls } from '~/stores/agentCalls'
import { useProviders } from '~/stores/providers'
import { askFor } from '~/utils/callAgent'
import { useDictation } from '~/composables/useDictation'
import { isMod, modLabel } from '~/composables/useShortcuts'
import { AGENTS, EFFORT_LABELS, type AgentId, type Attachment, type ContextUsage, type Thread } from '~/types/chat'
import { steerReply } from '~/utils/replies'
import ChatCommandMenu, { type CommandMatch } from '~/components/chat/ChatCommandMenu.vue'
import ModelPicker from '~/components/model/ModelPicker.vue'
import ChatRunMenu, { type RunMenuFrom } from '~/components/chat/ChatRunMenu.vue'
import { contextLevel, contextPercent, formatTokens } from '~/agents/context'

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
  replying?: boolean
  explicitSend?: boolean
  autofocus?: boolean
  placeholder?: string
  /** The chat's context window at its last reading (null: none yet). Left out: no meter (no chat yet). */
  context?: ContextUsage | null
  /** The context window is being read from the CLI. */
  contextPending?: boolean
  /** The chat already has messages (switching agent starts a new conversation). */
  started?: boolean
  /** What was written in this chat, newest first: Arrow Up in an empty field brings it back. */
  history?: string[]
}>(), { effort: null, busy: false, autofocus: false, started: false, history: () => [] })

const emit = defineEmits<{
  send: [text: string, attachments: Attachment[]]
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
  el.style.height = `${Math.min(el.scrollHeight, 296)}px`
}
watch(text, () => nextTick(autosize))

const canSend = computed(() => !!(text.value.trim() || attachments.value.length) && !pending.value.length &&
  (!props.explicitSend || dictationPhase.value === 'idle'))

function submit() {
  if (!canSend.value) return
  emit('send', text.value, attachments.value)
  text.value = ''
  attachments.value = []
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
    if (e.shiftKey || e.altKey || isMod(e) !== (ws.sendKey === 'mod-enter')) return
    e.preventDefault()
    submit()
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
/** `/ask ` and the start of an agent's name: the list offers the agents that can be asked. */
const calls = useAgentCalls()
const askQuery = computed(() => {
  const m = /^\/ask\s+([\w.-]*)$/i.exec(text.value)
  return m ? m[1]!.toLowerCase() : null
})
watch(() => askQuery.value === '', (opened) => { if (opened) void calls.refresh() })
/** What the list matches against: a command name, or `ask <agent>`. */
const menuQuery = computed(() => (askQuery.value !== null ? `ask ${askQuery.value}` : slashQuery.value))
watch(menuQuery, (q, before) => {
  if (q === null) dismissed.value = false
  if (q !== before) activeMatch.value = 0
})
watch(slashQuery, (q, before) => {
  // Opening the list is the moment to catch up with commands added since the last look.
  if (q === '' && before == null) void commands.refresh(props.agent, ws.activeProjectPath)
})

/** Name prefix first, then a prefix of an alias or of the part after a plugin's "plugin:", then anywhere in the name. */
const matches = computed<CommandMatch[]>(() => {
  if (askQuery.value !== null) {
    const q = askQuery.value
    return calls.callable(ws.activeProjectPath)
      .filter(a => !q || a.id.startsWith(q) || a.name.toLowerCase().split(/\s+/).some(w => w.startsWith(q)))
      .map(a => ({
        command: { name: `ask ${a.id}`, description: t('chat.commands.askAgent', { agent: a.name }), argumentHint: t('chat.commands.askQuestion'), mango: true },
        at: a.id.startsWith(q) ? 0 : null,
      }))
  }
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

const menuOpen = computed(() => focused.value && !dismissed.value && (slashQuery.value !== null || (askQuery.value !== null && matches.value.length > 0)))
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

/** "Ask another agent" (the run menu): `/ask <agent> ` goes in front of what is written, ready for the question. */
function askAgent(agent: AgentId) {
  const rest = text.value.replace(/^\/ask\s+\S*\s*/i, '')
  text.value = askFor(agent) + rest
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
    const exact = matches.value.findIndex(m => m.command.name.toLowerCase() === menuQuery.value)
    pickCommand(exact >= 0 ? exact : activeMatch.value, true)
    return true
  }
  return false
}

/* ---------- attachments: paste, pick or drop; stored on disk by the backend ---------- */

const attachments = defineModel<Attachment[]>('attachments', { default: () => [] })
const formEl = ref<HTMLFormElement | null>(null)
const { pending, attachError, fileInput, dropping, pick, onFileInput, onPaste, removeAttachment } =
  useAttachmentInput(attachments, ta, formEl)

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
    if (voice.sendAfter && !props.explicitSend) submit()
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

/** The CLIs, and the providers that are set up (where they may run); the chat's own stays listed. */
const providers = useProviders()
onMounted(() => void providers.load())
const agents = computed(() => providers.offered(where.value, props.agent))

/** A model picked: the chat's own agent keeps its effort if the new model takes it. */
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
/** The level the chat runs at: the chosen one, else the CLI's default; empty until the CLI has answered (or when it gives none). */
const effortText = computed(() => {
  const level = efforts.value.length ? props.effort ?? fallbackEffort.value : null
  return !level ? '' : EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level
})
const modelTitle = computed(() => {
  const agent = AGENTS[props.agent].name
  const effort = !efforts.value.length ? '' : props.effort ? t('chat.effort.is', { level: effortText.value })
    : fallbackEffort.value ? t('chat.effort.isDefaultLevel', { level: effortText.value, agent }) : t('chat.effort.isDefault', { agent })
  return [`${agent}: ${models.label(props.agent, props.model, where.value)}`, effort].filter(Boolean).join('\n')
})
/** What picking another agent means for this chat. */
function blocked(id: AgentId) {
  return props.busy && id !== props.agent ? t('chat.run.stopToSwitch', { agent: AGENTS[props.agent].name, other: AGENTS[id].name }) : undefined
}
function pickNote(id: AgentId) {
  if (id !== props.agent) return props.started ? t('chat.run.newConversation') : undefined
  return props.busy ? t('chat.run.nextMessage') : props.started ? t('chat.picker.current') : undefined
}
const modeText = computed(() => t(`general.modes.${props.mode}.label`))

/* ---------- the menus of the buttons: the model's picker, and ChatRunMenu for the others ---------- */

const picker = ref<InstanceType<typeof ModelPicker> | null>(null)
const picking = ref(false)
const modelButton = ref<{ $el: HTMLElement } | null>(null)
const runMenu = ref<InstanceType<typeof ChatRunMenu> | null>(null)
/** Which button the menu is open over, for their pressed look and `aria-expanded`. */
const menuFrom = ref<RunMenuFrom | null>(null)
/** A narrow pane has no room for the context reading (the container query below): the model picker leads to it then. */
const narrow = ref(false)
function openPicker(e: MouseEvent) {
  narrow.value = (formEl.value?.clientWidth ?? 999) <= 480
  picker.value?.toggle(e.currentTarget as HTMLElement)
}
function openMenu(from: RunMenuFrom, e: MouseEvent) {
  runMenu.value?.toggle(from, e.currentTarget as HTMLElement)
}
function openContext() {
  if (modelButton.value) runMenu.value?.toggle('context', modelButton.value.$el)
}

const contextPct = computed(() => contextPercent(props.context))
const contextTone = computed(() => (props.context ? { ok: '', high: 'is-run', full: 'is-fail' }[contextLevel(props.context)] : ''))
/** Said in words ("46% context"); nothing before the first reading. */
const contextText = computed(() => {
  const c = props.context
  if (!c) return ''
  return contextPct.value !== null ? t('chat.context.share', { pct: contextPct.value }) : t('chat.context.tokens', { used: formatTokens(c.used) })
})
const contextLabel = computed(() => {
  const name = AGENTS[props.agent].name
  const c = props.context
  if (!c) return t('chat.context.labelEmpty', { text: props.contextPending ? t('chat.context.reading', { agent: name }) : t('chat.context.noReading', { agent: name }) })
  if (contextPct.value === null) return t('chat.context.labelUsed', { used: formatTokens(c.used) })
  return t('chat.context.labelFull', { pct: contextPct.value, total: c.max ? t('chat.context.of', { used: formatTokens(c.used), max: formatTokens(c.max) }) : formatTokens(c.used) })
})

const steer = computed(() => props.busy && steerReply(props.agent, !!props.replying, text.value))
const ph = computed(() => props.placeholder ?? (props.busy
  ? t(steer.value ? 'chat.composer.steerPlaceholder' : 'chat.composer.queuePlaceholder', { agent: AGENTS[props.agent].name })
  : props.started ? t('chat.composer.replyPlaceholder') : t('chat.composer.placeholder', { agent: AGENTS[props.agent].name })))
const sendKeyName = computed(() => (ws.sendKey === 'enter' ? 'Enter' : `${modLabel()}+Enter`))
const sendTitle = computed(() => (props.busy
  ? t(steer.value ? 'chat.composer.steerTitle' : 'chat.composer.queueTitle', { agent: AGENTS[props.agent].name, key: sendKeyName.value })
  : t('chat.composer.sendTitle', { key: sendKeyName.value })))
</script>

<template>
  <form ref="formEl" class="m-comp cp" :class="{ 'is-dropping': dropping }" @submit.prevent="submit()">
    <!-- What is going on, one line each: the turn, the queue, a question, what is replied to. -->
    <slot name="status" />
    <ChatAttachmentList
      v-if="attachments.length || pending.length"
      class="cp__files"
      :attachments="attachments"
      :pending="pending"
      removable
      @remove="removeAttachment"
    />
    <p v-if="dropping" class="cp__drop" aria-hidden="true">{{ t('chat.composer.drop') }}</p>
    <input ref="fileInput" type="file" multiple hidden @change="onFileInput">
    <textarea
      ref="ta"
      v-model="text"
      rows="2"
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
      :query="menuQuery ?? ''"
      :agent-name="AGENTS[agent].name"
      @hover="i => (activeMatch = i)"
      @pick="i => pickCommand(i, true)"
    />
    <div class="m-comp__c">
      <UiButton
        ref="modelButton"
        variant="ghost"
        size="sm"
        class="cp__model"
        :title="modelTitle"
        aria-haspopup="dialog"
        :aria-expanded="picking"
        @click="openPicker"
      >
        <UiAgentIcon :agent="agent" /><span class="m-cut">{{ models.label(agent, model, where) }}</span><span v-if="effortText" class="cp__effort">· {{ effortText }}</span><ChevronDown class="btn__chev" aria-hidden="true" />
      </UiButton>
      <ModelPicker
        ref="picker"
        :where="where"
        :agents="agents"
        :agent="agent"
        :model="model"
        :effort="effort"
        :note="pickNote"
        :blocked="blocked"
        :context="narrow && contextText ? contextText : null"
        asks
        @pick="pickModel"
        @effort="e => emit('update:effort', e)"
        @ask="askAgent"
        @context="openContext"
        @open="o => (picking = o)"
      />
      <UiButton
        variant="ghost"
        size="sm"
        :title="t('chat.composer.permissions', { mode: modeText })"
        aria-haspopup="menu"
        :aria-expanded="menuFrom === 'mode'"
        @click="openMenu('mode', $event)"
      >
        {{ modeText }}<ChevronDown class="btn__chev" aria-hidden="true" />
      </UiButton>
      <ChatRunMenu
        ref="runMenu"
        :agent="agent"
        :mode="mode"
        :busy="busy"
        :context="context"
        :context-pending="contextPending"
        @update:mode="m => emit('update:mode', m)"
        @compact="emit('compact')"
        @open="f => (menuFrom = f)"
      />

      <div class="cp__voice m-small m-quiet" role="status" aria-live="polite">
        <template v-if="listening">
          <span class="cp__rec" aria-hidden="true" />
          <span class="tabular" :aria-label="t('chat.composer.recording')">{{ elapsed }}</span>
          <span class="cp__meter" aria-hidden="true"><i v-for="(on, i) in bars" :key="i" :class="{ 'is-on': on }" /></span>
        </template>
        <template v-else-if="dictationPhase === 'transcribing'">{{ t('chat.composer.transcribing') }}</template>
        <span v-else-if="dictationError || attachError" class="m-cut is-fail" :title="(dictationError || attachError)!">{{ dictationError || attachError }}</span>
      </div>
      <UiButton
        v-if="contextText && !listening"
        variant="ghost"
        size="sm"
        class="cp__cx tabular"
        :class="contextTone"
        :title="contextLabel"
        :aria-label="contextLabel"
        aria-haspopup="dialog"
        :aria-expanded="menuFrom === 'context'"
        @click="openMenu('context', $event)"
      >
        {{ contextText }}
      </UiButton>
      <UiIconButton v-if="listening" :label="t('chat.composer.discard')" shortcut="Esc" @click="dictation.cancel()"><X /></UiIconButton>
      <UiIconButton v-else :label="t('chat.composer.attach')" @click="pick"><Paperclip /></UiIconButton>
      <UiIconButton
        :label="micLabel"
        :shortcut="dictationShortcut"
        :active="listening"
        :disabled="dictationPhase === 'transcribing'"
        @click="toggleDictation"
      >
        <Square v-if="listening" /><Mic v-else />
      </UiIconButton>
      <button
        type="submit"
        class="icon-btn cp__send"
        :disabled="!canSend"
        :aria-label="steer ? t('chat.queue.steer') : busy ? t('chat.composer.queue') : t('chat.composer.send')"
        :title="sendTitle"
      >
        <ArrowUp />
      </button>
    </div>
  </form>
</template>

<style scoped>
.cp { position: relative; container-type: inline-size; }
.cp textarea { max-height: 296px; }
.cp__files { padding: 12px 23px 0; }
.cp.is-dropping { border-color: var(--focus-ring); }
.cp__drop { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; margin: 0; border-radius: inherit; background: var(--bg-inset); pointer-events: none; }
.cp__model { flex: 0 1 auto; min-width: 0; }
.cp__effort { flex: none; margin-left: -4px; }
.m-comp__c .cp__cx { padding: 0 4px; font-size: var(--text-xs); color: var(--fg-subtle); }
.m-comp__c .cp__cx.is-run { color: var(--ripe-running-fg); }
.m-comp__c .cp__cx.is-fail { color: var(--ripe-error-fg); }
.cp__send { margin-left: 6px; background: var(--paint-accent); color: var(--accent-fg); }
.cp__send:hover { background: var(--paint-accent-hover); color: var(--accent-fg); }
.cp__send:disabled { opacity: 1; background: var(--bg-active); color: var(--fg-subtle); }

/* Dictation: how long, how loud. */
.cp__voice { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 0 4px; }
.cp__rec { width: 8px; height: 8px; border-radius: 50%; background: var(--ripe-error); animation: cp-rec 1.4s var(--ease-in-out) infinite; }
@keyframes cp-rec { 50% { opacity: 0.35; } }
.cp__meter { display: flex; align-items: center; gap: 2px; height: 12px; }
.cp__meter i { width: 2px; height: 4px; background: var(--line-strong); }
.cp__meter i:nth-child(2) { height: 6px; }
.cp__meter i:nth-child(3) { height: 8px; }
.cp__meter i:nth-child(4) { height: 10px; }
.cp__meter i:nth-child(5) { height: 12px; }
.cp__meter i.is-on { background: var(--fg-muted); }
@media (prefers-reduced-motion: reduce) { .cp__rec { animation: none; } }

/* Narrow panes (split view in a small window): the reading goes first, then the effort; the model picker leads to both. */
@container (max-width: 480px) { .cp__cx { display: none; } }
@container (max-width: 400px) { .cp__effort { display: none; } }
</style>
