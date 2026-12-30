<script setup lang="ts">
import { ArrowUp, ChevronDown, Mic, Paperclip, Square, X } from 'lucide-vue-next'
import { useAttachmentInput } from '~/composables/useAttachmentInput'
import { useWorkspace } from '~/stores/workspace'
import { useVoice } from '~/stores/voice'
import { useModels } from '~/stores/models'
import { useCommands } from '~/stores/commands'
import { useAgentCalls } from '~/stores/agentCalls'
import { useProviders } from '~/stores/providers'
import { useDictation } from '~/composables/useDictation'
import { isMod, modLabel } from '~/composables/useShortcuts'
import type { ComposerMenu } from '~/composables/composerMenus'
import { AGENTS, type AgentId, type Attachment, type ContextUsage, type Thread } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import { steerReply } from '~/utils/replies'
import ChatCommandMenu, { type CommandMatch } from '~/components/chat/ChatCommandMenu.vue'
import ChatContextMenu from '~/components/chat/ChatContextMenu.vue'
import EffortButton from '~/components/model/EffortButton.vue'
import ModelPicker from '~/components/model/ModelPicker.vue'
import type UiMenu from '~/components/ui/UiMenu.vue'
import { contextLevel, contextPercent, formatTokens } from '~/agents/context'

/**
 * Message composer. With a thread it sends to that thread; without one
 * (empty pane) it emits `start` so the parent can create the thread first.
 */
const props = withDefaults(defineProps<{
  /** The folder the agent runs in: its CLI there, with the settings there, says which models there are and which one is "Default". */
  where: string | null
  /** The project, when that folder is a worktree of it. */
  project?: string | null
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
  dictationPhase.value === 'idle')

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
    if (!e.repeat && !e.isComposing) void toggleDictation()
    return
  }
  if (e.key === 'Escape' && dictationPhase.value !== 'idle') {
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

// Preview the words separately so editing, cancelling and switching chats
// never puts a partial transcript in the draft or deletes a selection.
const live = ref('')
const preview = ref<HTMLElement | null>(null)
watch(live, () => {
  if (preview.value) preview.value.scrollTop = preview.value.scrollHeight
}, { flush: 'post' })

function insertText(words: string, complete: boolean) {
  const el = ta.value
  if (!el) return
  const value = text.value
  const from = el.selectionStart
  const to = el.selectionEnd
  const before = value.slice(0, from)
  const after = value.slice(to)
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const trail = after && !/^\s/.test(after) ? ' ' : ''
  text.value = before + lead + words + trail + after
  const caret = (before + lead + words + trail).length
  nextTick(() => {
    if (ta.value !== el) return
    el.focus()
    el.setSelectionRange(caret, caret)
    if (complete && voice.sendAfter && !props.explicitSend) submit()
  })
}

const dictation = useDictation(insertText, words => { live.value = words ?? '' })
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
    if (!ta.value || dictationPhase.value !== 'idle') return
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
defineExpose({ focus: () => ta.value?.focus(), openMenu })

/* ---------- the model: the lists come from the CLI itself (stores/models.ts) ---------- */

const models = useModels()
watch(() => [props.agent, props.where, models.changes] as const, ([agent, where]) => {
  if (where && props.project) models.inherit(where, props.project)
  void models.refresh(agent, where)
}, { immediate: true })
watch(() => [props.agent, ws.activeProjectPath] as const, ([agent, cwd]) => void commands.refresh(agent, cwd), { immediate: true })

/** The CLIs, and the providers that are set up (where they may run); the chat's own stays listed. */
const providers = useProviders()
onMounted(() => void providers.load())
const agents = computed(() => providers.offered(props.where, props.agent))

/** A model picked: the chat's own agent keeps its effort if the new model takes it. */
function pickModel(agent: AgentId, id: string) {
  if (agent !== props.agent) {
    emit('update:agent', agent, id)
    return
  }
  emit('update:model', id)
  if (props.effort && !models.efforts(agent, id, props.where).includes(props.effort)) emit('update:effort', null)
}

/** What picking another agent means for this chat. */
function blocked(id: AgentId) {
  return props.busy && id !== props.agent ? t('chat.run.stopToSwitch', { agent: AGENTS[props.agent].name, other: AGENTS[id].name }) : undefined
}
/** What an agent reads when a run starts (agents/index.ts) holds for the turn under way. */
const later = computed(() => (props.busy ? t('chat.run.nextMessage') : undefined))
function pickNote(id: AgentId) {
  return id === props.agent ? later.value : props.started ? t('chat.run.newConversation') : undefined
}
const modelLabel = computed(() => t('chat.picker.model', { model: models.name(props.agent, props.model, props.where) }))

/* ---------- permissions, least to most independent ---------- */

const modeRows = computed<MenuItem[]>(() => (['plan', 'ask', 'edits', 'auto'] as const).map(mode => ({
  label: t(`general.modes.${mode}.label`),
  hint: t(`chat.run.modes.${mode}`),
  check: 'radio',
  checked: mode === props.mode,
  onSelect: () => { if (mode !== props.mode) emit('update:mode', mode) },
})))
const modeText = computed(() => t(`general.modes.${props.mode}.label`))
const modeLabel = computed(() => t('chat.composer.permissions', { mode: modeText.value }))

/* ---------- the buttons under the message, and their menus ---------- */

const picker = ref<InstanceType<typeof ModelPicker> | null>(null)
const picking = ref(false)
const modelButton = ref<{ $el: HTMLElement } | null>(null)
const effortMenu = ref<InstanceType<typeof EffortButton> | null>(null)
const modeMenu = ref<InstanceType<typeof UiMenu> | null>(null)
const contextMenu = ref<InstanceType<typeof ChatContextMenu> | null>(null)
const reading = ref(false)

/** By a shortcut or the arrows: opens a menu, or closes it when it is the open one. There is never more than one. */
function openMenu(menu: ComposerMenu) {
  const again = { model: picking.value, effort: effortMenu.value?.isOpen, mode: modeMenu.value?.isOpen }[menu]
  const button = modelButton.value!.$el
  // The open one gives the focus back first, so that the next one gives it back to the same place.
  if (picking.value) picker.value?.toggle(button)
  effortMenu.value?.close(true)
  modeMenu.value?.close(true)
  contextMenu.value?.close(true)
  if (again) return
  if (menu === 'model') picker.value?.toggle(button)
  else (menu === 'effort' ? effortMenu : modeMenu).value?.show()
}
/** Chosen with the pointer, the next thing is to write. */
function onChosen(keys: boolean) {
  if (!keys) ta.value?.focus()
}

/* ---------- the context reading ---------- */

const contextPct = computed(() => contextPercent(props.context))
const contextTone = computed(() => (props.context ? { ok: '', high: 'is-run', full: 'is-fail' }[contextLevel(props.context)] : ''))
/** Said in words ("46% context"); nothing before the first reading. */
const contextText = computed(() => {
  const c = props.context
  if (!c) return ''
  return contextPct.value !== null ? t('chat.context.share', { pct: contextPct.value }) : t('chat.context.tokens', { used: formatTokens(c.used) })
})
/** The figure alone, for a narrow pane. */
const contextShort = computed(() => (contextPct.value !== null ? t('chat.context.percent', { pct: contextPct.value }) : formatTokens(props.context?.used ?? 0)))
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
    <p v-if="live" ref="preview" class="cp__preview m-second">{{ live }}</p>
    <p v-if="dictationError" class="cp__preview m-small is-fail" role="alert">{{ dictationError }}</p>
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
      <div class="cp__run">
        <UiButton
          ref="modelButton"
          variant="ghost"
          size="sm"
          class="cp__model"
          :title="picking ? undefined : ws.withKey(modelLabel, 'choose-model')"
          :aria-label="modelLabel"
          aria-haspopup="menu"
          :aria-expanded="picking"
          @click="picker?.toggle($event.currentTarget as HTMLElement)"
          @keydown.down.up.prevent="openMenu('model')"
        >
          <UiAgentIcon :agent="agent" /><span class="m-cut">{{ models.name(agent, model, where) }}</span><ChevronDown class="btn__chev" aria-hidden="true" />
        </UiButton>
        <ModelPicker
          ref="picker"
          :where="where"
          :agents="agents"
          :agent="agent"
          :model="model"
          :note="pickNote"
          :blocked="blocked"
          @pick="pickModel"
          @open="o => (picking = o)"
          @chosen="onChosen"
        />
        <EffortButton
          ref="effortMenu"
          class="cp__effort"
          :where="where"
          :agent="agent"
          :model="model"
          :effort="effort"
          :note="later"
          shortcut="choose-effort"
          @pick="e => emit('update:effort', e)"
          @chosen="onChosen"
        />
        <UiMenu ref="modeMenu" class="cp__mode" :items="modeRows" :width="304" :label="t('chat.run.permissions')" :note="later" @chosen="onChosen">
          <template #default="{ toggle, open }">
            <UiButton
              variant="ghost"
              size="sm"
              :title="open ? undefined : ws.withKey(modeLabel, 'choose-permissions')"
              :aria-label="modeLabel"
              aria-haspopup="menu"
              :aria-expanded="open"
              @click="toggle"
              @keydown.down.up.prevent="openMenu('mode')"
            >
              {{ modeText }}<ChevronDown class="btn__chev" aria-hidden="true" />
            </UiButton>
          </template>
        </UiMenu>
      </div>
      <div class="cp__voice m-small m-quiet" :class="{ 'is-on': listening }" role="status" aria-live="polite">
        <template v-if="listening">
          <span class="cp__rec" aria-hidden="true" />
          <span class="tabular" :aria-label="t('chat.composer.recording')">{{ elapsed }}</span>
          <span class="cp__meter" aria-hidden="true"><i v-for="(on, i) in bars" :key="i" :class="{ 'is-on': on }" /></span>
        </template>
        <span v-else-if="dictationPhase === 'transcribing'" class="m-cut">{{ t('chat.composer.transcribing') }}</span>
        <span v-else-if="attachError" class="m-cut is-fail" :title="attachError">{{ attachError }}</span>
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
        :aria-expanded="reading"
        @click="contextMenu?.toggle($event.currentTarget as HTMLElement)"
      >
        <span class="cp__long">{{ contextText }}</span><span class="cp__brief">{{ contextShort }}</span>
      </UiButton>
      <ChatContextMenu ref="contextMenu" :agent="agent" :busy="busy" :context="context" :context-pending="contextPending" @compact="emit('compact')" @open="o => (reading = o)" />
      <UiIconButton v-if="dictationPhase !== 'idle'" :label="t('chat.composer.discard')" shortcut="Esc" @click="dictation.cancel()"><X /></UiIconButton>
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
.cp__run { display: flex; align-items: center; gap: 2px; flex: 0 1000 auto; min-width: 0; }
/* What there is too little room for goes from the model's name first; its mark stays. */
.cp__model { flex: 0 1000 auto; min-width: 30px; }
.cp__model .m-cut { color: var(--fg); }
.cp__effort, .cp__mode, .m-comp__c .cp__cx { flex: none; }
.m-comp__c .cp__cx { padding: 0 4px; font-size: var(--text-xs); color: var(--fg-subtle); }
.m-comp__c .cp__cx.is-run { color: var(--ripe-running-fg); }
.m-comp__c .cp__cx.is-fail { color: var(--ripe-error-fg); }
.cp__send { margin-left: 6px; background: var(--paint-accent); color: var(--accent-fg); }
.cp__send:hover { background: var(--paint-accent-hover); color: var(--accent-fg); }
.cp__send:disabled { opacity: 1; background: var(--bg-active); color: var(--fg-subtle); }

/* Dictation: show the latest lines without changing the editable text. */
.cp__preview { margin: 0 23px 4px; max-height: 3lh; overflow: auto; overflow-wrap: anywhere; }
.cp__voice { flex: 1 1000 auto; min-width: 0; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 0 4px; }
.cp__voice.is-on { flex-shrink: 0; }
.cp__voice:empty { padding: 0; }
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

/*
 * With less room first the word "effort" goes, then the context reading is its figure alone, last the choices stand over
 * the rest, on as many lines as they need. The widths are what the longest words need: for the first two beside a name
 * like "Codex Auto Review", for the last beside one like "Fable 5.2". German and Russian need more than English.
 */
.cp__long { display: var(--cp-long, block); }
.cp__brief { display: var(--cp-brief, none); }
@container (max-width: 620px) {
  .cp__effort { --effort-text: none; --effort-word: block; }
}
@container (max-width: 745px) {
  .cp__effort:is(:lang(de), :lang(ru)) { --effort-text: none; --effort-word: block; }
}
@container (max-width: 585px) {
  .cp__cx { --cp-long: none; --cp-brief: block; }
}
@container (max-width: 695px) {
  .cp__cx:is(:lang(de), :lang(ru)) { --cp-long: none; --cp-brief: block; }
}
@container (max-width: 480px) {
  .m-comp__c { flex-wrap: wrap; height: auto; padding-bottom: 7px; }
  .cp__run { flex: 0 0 100%; flex-wrap: wrap; }
  .cp__cx { --cp-long: initial; --cp-brief: initial; }
}
@container (max-width: 575px) {
  .m-comp__c:is(:lang(de), :lang(ru)) { flex-wrap: wrap; height: auto; padding-bottom: 7px; }
  .cp__run:is(:lang(de), :lang(ru)) { flex: 0 0 100%; flex-wrap: wrap; }
  .cp__cx:is(:lang(de), :lang(ru)) { --cp-long: initial; --cp-brief: initial; }
}
</style>
