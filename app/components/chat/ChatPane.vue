<script setup lang="ts">
import { useOrchestrator } from '~/stores/orchestrator'
import { openOrchestrator } from '~/composables/orchestratorWords'
import type { Directive } from 'vue'
import { ArrowDown, ChevronDown, ChevronUp, CornerDownLeft, CornerLeftUp, FolderGit2, GitPullRequest, List, Network, Pin, Search, Square, X } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads, type Pane } from '~/stores/threads'
import { useModels } from '~/stores/models'
import { AGENTS, awaitsUser, type AgentId, type Attachment, type Message, type Thread } from '~/types/chat'
import { yesNoQuestion } from '~/utils/yesNo'
import { worktreeName } from '~/utils/worktrees'
import { placeKey } from '~/utils/envPath'
import { useProviders } from '~/stores/providers'
import { resolveChatDefaults } from '~/utils/chatDefaults'
import { vcsTerms } from '~/utils/vcs'
import { attachmentDrafts, drafts, replyDrafts } from '~/utils/drafts'
import { isCommand } from '~/utils/replies'
import { DUR, EASE_OUT, motionMs } from '~/utils/motion'
import { findRequest } from '~/utils/chatFind'
import { dayLabel, sameDay, shortAgo, useNow } from '~/utils/time'
import { formatLocale } from '~/i18n'
import { chatTitle } from '~/utils/chatTexts'
import { useWorktrees } from '~/composables/useWorktrees'
import { useGit } from '~/stores/git'
import type { MenuItem } from '~/types/ui'
import { useForge } from '~/stores/forge'

const props = defineProps<{ pane: Pane; split: boolean; active: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
/* Team chats: read-only while a coordinator in the environment (or another computer) drives their run. */
const orch = useOrchestrator()
const thread = computed(() => threads.byId(props.pane.threadId))
/** "worktree", or "workspace" for a Unity VCS project. */
const term = computed(() => t(vcsTerms(ws.openProjects.find(p => p.path === thread.value?.projectPath)?.vcs).pathBranches ? 'chat.terms.workspace' : 'chat.terms.worktree'))
const busy = computed(() => !!thread.value && ['running', 'queued', 'waiting'].includes(thread.value.status))
/** A team chat whose run is driven elsewhere, as that driver last saved it (`threads.shown`): only shown, never stopped from here. */
const drivenTurn = computed(() => {
  const t = thread.value && orch.chatReadOnly(thread.value.id) ? threads.shown(thread.value) : null
  return t && ['running', 'queued', 'waiting'].includes(t.status) ? t : null
})
/** A sub-agent's chat: filled by its parent's run, so it has no composer of its own. */
const parent = computed(() => (thread.value?.parentId ? threads.byId(thread.value.parentId) : null))

/* ---------- empty pane: draft settings live here until the first send ---------- */
const draft = reactive({ agent: threads.defaultAgent as AgentId, model: AGENTS[threads.defaultAgent].models[0]!.id, mode: ws.defaultMode as Thread['mode'], effort: null as string | null })
/*
 * The agent, model and effort an empty pane starts with: the project's own choices, else its
 * environment's, else Mango's default. A provider not allowed in remote environments ("Use in remote environments")
 * cannot run in a remote project, so such a draft starts with Claude Code instead.
 */
const projectPref = computed(() => (ws.activeProjectPath ? ws.projectPrefs[ws.activeProjectPath] : undefined))
const envPref = computed(() => (ws.activeProjectPath ? ws.envPrefs[placeKey(ws.activeProjectPath)] : undefined))
function draftDefaults() {
  const layers = {
    project: projectPref.value,
    environment: envPref.value,
    defaultAgent: threads.defaultAgent,
    models: (agent: AgentId) => useModels().list(agent, ws.activeProjectPath),
  }
  const defaults = resolveChatDefaults(layers)
  return !useProviders().canRunIn(defaults.agent, ws.activeProjectPath)
    ? resolveChatDefaults({ ...layers, only: 'claude' })
    : defaults
}
/** A change of the defaults (not a pick in the composer) starts the draft at them again. */
const defaultSignature = computed(() => JSON.stringify([
  threads.defaultAgent,
  ws.activeProjectPath,
  projectPref.value?.agent, projectPref.value?.model, projectPref.value?.effort,
  envPref.value?.agent, envPref.value?.model, envPref.value?.effort,
]))
watch(defaultSignature, () => {
  const defaults = draftDefaults()
  draft.agent = defaults.agent
  draft.model = defaults.model
  draft.effort = defaults.effort
}, { immediate: true })
watch([() => ws.defaultMode, () => projectPref.value?.mode], ([m, own]) => { draft.mode = own ?? m }, { immediate: true })
/** A model picked together with its agent in the composer. */
function draftAgent(agent: AgentId, model: string) {
  draft.agent = agent
  draft.model = model
  draft.effort = null
}
const draftText = ref('')
const draftFiles = ref<Attachment[]>([])

/* Unsent text is kept per thread, so switching tabs never loses a draft. */
const text = computed({
  get: () => (thread.value ? drafts.get(thread.value.id) ?? '' : ''),
  set: (v: string) => { if (thread.value) v ? drafts.set(thread.value.id, v) : drafts.delete(thread.value.id) },
})

const files = computed({
  get: () => (thread.value ? attachmentDrafts.get(thread.value.id) ?? [] : []),
  set: (v: Attachment[]) => { if (thread.value) v.length ? attachmentDrafts.set(thread.value.id, v) : attachmentDrafts.delete(thread.value.id) },
})

const messagesById = computed(() => new Map(thread.value?.messages.map(m => [m.id, m])))
const replyingTo = computed(() => {
  const id = thread.value && replyDrafts.get(thread.value.id)
  return id ? messagesById.value.get(id) : undefined
})

function selectReply(messageId?: string) {
  if (!thread.value) return
  if (messageId) replyDrafts.set(thread.value.id, messageId)
  else replyDrafts.delete(thread.value.id)
  composer.value?.focus()
}

function takeReply(value: string) {
  if (!thread.value || isCommand(value) || (!value.trim() && !files.value.length)) return
  const id = replyingTo.value?.id
  replyDrafts.delete(thread.value.id)
  if (id) pinned.value = true
  return id
}

function send(value: string, attachments: Attachment[]) {
  if (thread.value) void threads.send(thread.value.id, value, attachments, takeReply(value))
}

/**
 * The agent's last reply ends in a yes/no question and nothing else waits on the user (no run, no approval,
 * no question of its own): the answer row offers No / Yes over the composer. Only a reply that finished
 * normally and ends in its text counts; `utils/yesNo.ts` decides, conservatively.
 */
const yesNo = computed(() => {
  const chat = thread.value
  if (!chat || replyingTo.value || chat.parentId || busy.value || chat.status === 'error') return null
  const last = chat.messages.at(-1)
  if (!last || last.role !== 'agent' || last.idle || (last.outcome && last.outcome !== 'done')) return null
  if (chat.messages.some(m => m.parts.some(awaitsUser))) return null
  const end = last.parts.at(-1)
  return end?.type === 'text' ? yesNoQuestion(end.text) : null
})
/** A button of the answer row: the word goes out as your message. What is written in the composer stays there. */
function answer(word: string) {
  if (thread.value) void threads.send(thread.value.id, word)
}

/** After a break: the conversation is compacted, then what is written here goes out. */
function compactFirst() {
  const chat = thread.value
  if (!chat) return
  const then = { text: text.value, attachments: files.value, replyTo: takeReply(text.value) }
  text.value = ''
  files.value = []
  void threads.compact(chat.id, 'asked', then)
}

const composer = ref<{ focus: () => void } | null>(null)
watch([() => props.pane.threadId, () => props.active], async ([, active]) => {
  if (!active) return
  await nextTick()
  composer.value?.focus()
})

/* ---------- a new chat: the start screen's options and the chats to pick up again ---------- */

/** Nothing said yet: the start screen (question, large composer, options, recent chats) instead of the conversation. */
const fresh = computed(() => !thread.value || (!thread.value.messages.length && !thread.value.parentId && !busy.value))
const wts = useWorktrees()
/** An empty pane's draft goes into a new worktree when it is sent (a chat's own flag: `awaitingWorktree`). */
const draftWorktree = ref(false)
const inWorktree = computed(() => (thread.value ? !!thread.value.awaitingWorktree : draftWorktree.value))
/** Offered while the chat still works in the project folder itself (not in a worktree of its own already). */
const canWorktree = computed(() => wts.supported.value && !thread.value?.worktree)
/** The worktree's folder is named after its branch (`fix/x` in `fix-x`): the note names it once, by its branch. */
const folderIsBranch = computed(() => {
  const c = thread.value
  return !!c?.worktree && !!c.branch && worktreeName(c.worktree) === c.branch.replace(/[\\/]/g, '-')
})

/** The env files Mango copied into this chat's worktree when it made it (names only), said with its note. */
const envCopy = computed(() => (thread.value?.worktree ? thread.value.worktreeEnv ?? null : null))

/*
 * The branch a new worktree starts from, said and changeable before the first send: the chat's own pick
 * (`worktreeFrom`), or an empty pane's until it has a chat; nothing picked is the project's current branch.
 */
const git = useGit()
const draftFrom = ref<string | null>(null)
const pickedFrom = computed(() => (thread.value ? thread.value.worktreeFrom ?? null : draftFrom.value))
const startsFrom = computed(() => pickedFrom.value ?? ws.activeProject?.branch ?? null)
const fromItems = computed<MenuItem[]>(() => {
  const local = git.repo(ws.activeProjectPath)?.branches?.local ?? []
  const names = local.length ? local : startsFrom.value ? [startsFrom.value] : []
  return names.map(name => ({ label: name, labelMono: true, checked: name === startsFrom.value, check: 'radio' as const, onSelect: () => pickFrom(name) }))
})
function pickFrom(name: string) {
  // The project's current branch is the default: keep following it.
  const value = name === ws.activeProject?.branch ? null : name
  if (thread.value) threads.setWorktreeFrom(thread.value.id, value)
  else draftFrom.value = value
}
function openFrom(toggle: () => void, open: boolean) {
  if (!open && ws.activeProjectPath) void git.loadBranches(ws.activeProjectPath)
  toggle()
}

/**
 * "In a new worktree" on a chat that has said nothing yet: the chat is swapped for one that waits for its
 * worktree (or back), in the same place in the strip, keeping its agent, model, permissions and draft. The
 * untouched one it replaces goes, so no empty "New chat" is left behind in the list.
 */
function toggleWorktree() {
  const path = ws.activeProjectPath
  const old = thread.value
  if (!path) return
  if (!old) { draftWorktree.value = !draftWorktree.value; return }
  threads.focusPane(props.pane.id)
  const next = old.awaitingWorktree ? threads.create(path, old.agent) : threads.createAwaitingWorktree(path, old.agent)
  if (next.id === old.id) return
  threads.setModel(next.id, old.model)
  threads.setMode(next.id, old.mode)
  threads.setEffort(next.id, old.effort ?? null)
  const words = drafts.get(old.id)
  const attached = attachmentDrafts.get(old.id)
  if (words) drafts.set(next.id, words)
  if (attached?.length) attachmentDrafts.set(next.id, attached)
  threads.placeTab(next.id, old.id)
  if (old.title === 'New chat' && !old.messages.length) {
    drafts.delete(old.id)
    attachmentDrafts.delete(old.id)
    threads.remove(old.id)
  } else {
    threads.closeTab(old.id)
  }
  nextTick(() => composer.value?.focus())
}

/** Pull requests and issues are linked to a chat: the Pull requests tool window links one to this chat. */
const forge = useForge()
watch(() => ws.activeProjectPath, p => forge.ensure(p), { immediate: true })
const canLink = computed(() => !!thread.value && !!ws.activeProject?.isGit && vcsTerms(ws.activeProject.vcs).forge)
function linkItem() {
  threads.focusPane(props.pane.id)
  ws.openTool('links')
}

/** The project's settled chats, latest first: three to pick up again, or all of them on request. */
const RECENT = 3
const allSettled = ref(false)
const settled = computed(() => (ws.activeProjectPath ? threads.forProject(ws.activeProjectPath) : [])
  .filter(c => c.status === 'done' && c.id !== thread.value?.id)
  .sort((a, b) => b.updatedAt - a.updatedAt))
const recent = computed(() => (allSettled.value ? settled.value : settled.value.slice(0, RECENT)))
const now = useNow()

async function start(text: string, attachments: Attachment[]) {
  if (!ws.activeProjectPath) return
  const chat = draftWorktree.value && wts.supported.value
    ? threads.createAwaitingWorktree(ws.activeProjectPath, draft.agent, draftFrom.value)
    : threads.create(ws.activeProjectPath, draft.agent, ws.activeProject?.branch ?? null)
  draftWorktree.value = false
  draftFrom.value = null
  threads.setModel(chat.id, draft.model)
  threads.setMode(chat.id, draft.mode)
  threads.setEffort(chat.id, draft.effort)
  if (threads.activePane.id !== props.pane.id) threads.show(chat.id, props.pane.id)
  await threads.send(chat.id, text, attachments)
}

/* ---------- scrolling: stick to bottom while new output arrives ---------- */
const scroller = ref<HTMLElement | null>(null)
const pinned = ref(true)
let lastTop = 0
function onScroll() {
  const el = scroller.value
  if (!el) return
  const nearEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  // Only a deliberate scroll up unpins; reflow that grows the content does not.
  if (nearEnd) pinned.value = true
  else if (el.scrollTop < lastTop) pinned.value = false
  lastTop = el.scrollTop
}
const contentSig = computed(() => {
  const chat = thread.value
  if (!chat) return ''
  const last = chat.messages[chat.messages.length - 1]
  const lastPart = last?.parts[last.parts.length - 1]
  const len = lastPart && 'text' in lastPart ? lastPart.text.length : 0
  return `${chat.id}:${chat.messages.length}:${last?.parts.length ?? 0}:${len}:${chat.status}`
})
/** Smooth scrolling, unless motion is reduced (Settings > Appearance, or the system's setting). */
const glide = (): ScrollBehavior => (motionMs(1) < 0.5 ? 'auto' : 'smooth')
/** Following the output: straight to the end, at most once a frame (a smooth scroll per streamed piece only fights itself). */
let frame = 0
function followEnd() {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    const el = scroller.value
    if (el && pinned.value && el.scrollHeight - el.scrollTop - el.clientHeight > 1) el.scrollTop = el.scrollHeight
  })
}
onBeforeUnmount(() => cancelAnimationFrame(frame))
watch(contentSig, async (sig, old) => {
  const [id, count] = sig.split(':')
  const [oldId, oldCount] = old?.split(':') ?? []
  const switched = id !== oldId
  if (!pinned.value && !switched) return
  await nextTick()
  const el = scroller.value
  if (!el) return
  if (switched) {
    pinned.value = true
    el.scrollTop = el.scrollHeight
    // The last position belonged to the chat shown before: measured against it, this one would read as scrolled up.
    lastTop = el.scrollTop
  } else if (count !== oldCount) {
    // A new message (yours, or the reply starting): glide down to it.
    el.scrollTo({ top: el.scrollHeight, behavior: glide() })
  } else {
    followEnd()
  }
}, { flush: 'post', immediate: true })

/* Keep the newest output in view when the pane itself changes size (terminal opens, split, window resize). */
let ro: ResizeObserver | undefined
watch(scroller, (el) => {
  ro?.disconnect()
  if (!el) return
  ro = new ResizeObserver(() => { if (pinned.value) el.scrollTop = el.scrollHeight })
  ro.observe(el)
  // The content column too: reflow and new output change its height, not the scroller's.
  if (el.firstElementChild) ro.observe(el.firstElementChild)
}, { immediate: true, flush: 'post' })
onBeforeUnmount(() => ro?.disconnect())

/* A chat from before Mango kept context readings gets one when it is shown (no turn is run). */
watch(() => thread.value?.id, (id) => { if (id) void threads.readContext(id) }, { immediate: true })

/* Switching chats: the new one fades in over the old instead of swapping in one frame. */
watch(() => thread.value?.id, (id, was) => {
  if (!id || !was) return
  scroller.value?.firstElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motionMs(DUR.fast), easing: EASE_OUT })
}, { flush: 'post' })

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && listOpen.value) { listOpen.value = false; return }
  if (e.key === 'Escape' && replyingTo.value && !e.isComposing) {
    e.preventDefault()
    selectReply()
    return
  }
  if (e.key === 'Escape' && busy.value && thread.value) threads.stop(thread.value.id)
}

/*
 * "Esc to stop" is shown whenever the agent works, so it has to work wherever focus is, not only inside
 * this pane (after a click on the list, a tab or the page it is on the body). The pane in front takes it,
 * unless something else owns Escape there: a menu or dialog (they stop it first), a terminal, an editor, a field.
 */
function onWindowKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || !props.active || !busy.value || !thread.value) return
  const el = e.target as HTMLElement | null
  if (el && el !== document.body && el.closest('[data-drop-zone], .xterm, .monaco-editor, [role="dialog"], [role="menu"], input, textarea, select, [contenteditable="true"]')) return
  e.preventDefault()
  threads.stop(thread.value.id)
}
onMounted(() => window.addEventListener('keydown', onWindowKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKey))

/* ---------- the way back down, and day marks between messages ---------- */

function toLatest() {
  pinned.value = true
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: glide() })
}

/*
 * Messages the chat had when it was shown are simply there; only the ones that arrive after rise into place.
 * Each new one animates itself as it mounts, so the list never measures all of its rows on a re-render
 * (as a TransitionGroup does).
 */
let present = new Set<string>()
watch(() => thread.value?.id, () => { present = new Set(thread.value?.messages.map(m => m.id) ?? []) }, { immediate: true })
const vRise: Directive<HTMLElement, boolean> = {
  mounted(el, { value }) {
    if (value) el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: motionMs(DUR.med), easing: EASE_OUT })
  },
}

/** Whether a day mark goes above message `i`: the first one, and each time the day changes. */
function newDay(i: number) {
  const ms = thread.value?.messages
  if (!ms?.[i]) return false
  return i === 0 || !sameDay(ms[i - 1]!.createdAt, ms[i]!.createdAt)
}

/* ---------- jumping to a message ---------- */

/** Brings a message into view and marks it for a moment; the view stops following new output. */
function reveal(el: Element | null | undefined, block: ScrollLogicalPosition = 'start') {
  if (!el) return
  const view = scroller.value
  if (view && view.scrollHeight > view.clientHeight) pinned.value = false
  el.scrollIntoView({ block, behavior: glide() })
}
function jumpTo(messageId: string) {
  const el = scroller.value?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`)
  if (!el) return
  reveal(el)
  el.classList.remove('is-flash')
  void el.offsetWidth
  el.classList.add('is-flash')
  setTimeout(() => el.classList.remove('is-flash'), 1500)
  listOpen.value = false
}

/* The message list: what you asked, in order, to jump to; pinned ones can be told apart. */
const listOpen = ref(false)
const onlyPinned = ref(false)
/** What you wrote in this chat, newest first: the composer's arrow keys walk through it. */
const history = computed(() => asks.value.map(preview).reverse())
const asks = computed(() => (thread.value?.messages ?? []).filter(m => m.role === 'user' && !m.fromAgent && (m.parts.length || m.attachments?.length)))
const pins = computed(() => (thread.value?.messages ?? []).filter(m => m.pinned))
/** Pinned messages of either side; otherwise your questions. */
const listed = computed(() => (onlyPinned.value ? pins.value : asks.value))
const preview = (m: Message) => m.parts.map(p => (p.type === 'text' ? p.text : '')).join(' ').replace(/\s+/g, ' ').trim() || m.attachments?.[0]?.name || t('chat.attachment')
const prompts = computed(() => asks.value.map(m => {
  const text = preview(m)
  return { id: m.id, text: text.length > 200 ? text.slice(0, 199) + '…' : text }
}))
const clock = (ts: number) => new Date(ts).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })
watch(() => thread.value?.id, () => { listOpen.value = false; onlyPinned.value = false; closeFind() })

/* ---------- find in this chat ---------- */

const findOpen = ref(false)
const query = ref('')
const hits = shallowRef<Range[]>([])
const at = ref(0)
const findField = ref<HTMLInputElement | null>(null)
const hasHighlights = typeof CSS !== 'undefined' && 'highlights' in CSS

function paint() {
  if (!hasHighlights) return
  const all = hits.value
  CSS.highlights.set(`mango-find-${props.pane.id}`, new Highlight(...all.filter((_, i) => i !== at.value)))
  CSS.highlights.set(`mango-find-now-${props.pane.id}`, new Highlight(...(all[at.value] ? [all[at.value]!] : [])))
}
function unpaint() {
  if (!hasHighlights) return
  CSS.highlights.delete(`mango-find-${props.pane.id}`)
  CSS.highlights.delete(`mango-find-now-${props.pane.id}`)
}

/** Every place the words appear in what the chat shows (rows folded away are not in the page, so not searched). */
function search(keep = false) {
  const root = scroller.value?.firstElementChild
  const q = query.value.trim().toLowerCase()
  const found: Range[] = []
  if (root && q) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentElement?.closest('textarea, script, style, [data-nofind]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    })
    for (let n = walker.nextNode(); n && found.length < 500; n = walker.nextNode()) {
      const text = n.nodeValue!.toLowerCase()
      for (let from = text.indexOf(q); from >= 0 && found.length < 500; from = text.indexOf(q, from + q.length)) {
        const r = document.createRange()
        r.setStart(n, from)
        r.setEnd(n, from + q.length)
        found.push(r)
      }
    }
  }
  hits.value = found
  at.value = keep ? Math.min(at.value, Math.max(0, found.length - 1)) : 0
  paint()
  if (!keep) show()
}
/** Scrolls to the current hit. */
function show() {
  const r = hits.value[at.value]
  if (r) reveal(r.startContainer.parentElement, 'center')
}
function step(by: number) {
  const n = hits.value.length
  if (!n) return
  at.value = (at.value + by + n) % n
  paint()
  show()
}
async function openFind() {
  if (!thread.value) return
  findOpen.value = true
  await nextTick()
  findField.value?.focus()
  findField.value?.select()
  if (query.value) search()
}
function closeFind() {
  if (!findOpen.value) return
  findOpen.value = false
  hits.value = []
  unpaint()
  composer.value?.focus()
}
function onFindKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind() }
  else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); step(e.shiftKey ? -1 : 1) }
}
watch(query, () => search())
/* New output while looking: the hits follow it, and the view stays where it is. */
watch(contentSig, () => { if (findOpen.value && query.value) nextTick(() => search(true)) })
watch(findRequest, () => { if (props.active) void openFind() })
onBeforeUnmount(unpaint)
</script>

<template>
  <section class="pane" :class="{ 'is-active': active, 'is-split': split }" data-drop-zone @keydown="onKey">
    <!-- A chat under way -->
    <template v-if="thread && !fresh">
      <!-- Find and the message list: two buttons in the pane's tab strip (ChatArea), their layers float over the top right. -->
      <!-- A team chat says whose it is (the persona) and leads to its Orchestrator. -->
      <Teleport v-if="thread.team" defer :to="`#ca-pane-tools-${pane.id}`"><OrchestratorChatChip :thread="thread" /></Teleport>
      <Teleport v-if="thread.messages.length" defer :to="`#ca-pane-tools-${pane.id}`">
        <UiIconButton size="sm" :label="t('chat.pane.find')" :active="findOpen" @click="findOpen ? closeFind() : openFind()"><Search /></UiIconButton>
        <UiIconButton size="sm" :label="t('chat.pane.messageList')" :active="listOpen" @click="listOpen = !listOpen"><List /></UiIconButton>
      </Teleport>
      <div v-if="findOpen" class="find" role="search">
        <Search class="find__icon" aria-hidden="true" />
        <input
          ref="findField"
          v-model="query"
          class="find__field"
          type="search"
          :placeholder="t('chat.pane.find')"
          :aria-label="t('chat.pane.find')"
          autocomplete="off"
          spellcheck="false"
          @keydown="onFindKey"
        >
        <span class="find__count tabular" aria-live="polite">{{ query.trim() ? (hits.length ? t('chat.pane.matchOf', { at: at + 1, total: hits.length }) : t('chat.pane.noMatches')) : '' }}</span>
        <UiIconButton size="sm" :label="t('chat.pane.prevMatch')" @click="step(-1)"><ChevronUp /></UiIconButton>
        <UiIconButton size="sm" :label="t('chat.pane.nextMatch')" @click="step(1)"><ChevronDown /></UiIconButton>
        <UiIconButton size="sm" :label="t('chat.pane.closeFind')" @click="closeFind"><X /></UiIconButton>
      </div>

      <div v-if="listOpen" class="mlist" role="dialog" :aria-label="t('chat.pane.messages')">
        <div class="mlist__head">
          <button type="button" class="mlist__tab" :class="{ 'is-on': !onlyPinned }" @click="onlyPinned = false">{{ t('chat.pane.asked') }} <span class="tabular">{{ asks.length }}</span></button>
          <button type="button" class="mlist__tab" :class="{ 'is-on': onlyPinned }" @click="onlyPinned = true"><Pin aria-hidden="true" /> {{ t('chat.pane.pinned') }} <span class="tabular">{{ pins.length }}</span></button>
        </div>
        <ul v-if="listed.length" class="mlist__items">
          <li v-for="m in listed" :key="m.id">
            <button type="button" class="mlist__item" @click="jumpTo(m.id)">
              <span class="mlist__text">{{ preview(m) }}</span>
              <span class="mlist__meta tabular">{{ m.role === 'agent' ? `${AGENTS[thread.agent].name} · ` : '' }}{{ clock(m.createdAt) }}</span>
            </button>
          </li>
        </ul>
        <p v-else class="mlist__empty">{{ onlyPinned ? t('chat.pane.nothingPinned') : t('chat.pane.nothingAsked') }}</p>
      </div>

      <div class="pane__stage">
      <div ref="scroller" class="pane__scroll" @scroll.passive="onScroll">
        <div class="pane__col">
          <!-- A worktree made at the first send: what was copied into it, said once above the conversation. -->
          <ChatWorktreeEnv v-if="envCopy" class="pane__env" :copy="envCopy" :project="ws.activeProject?.name ?? ''" />
          <!-- Opening a chat shows its history at once; only messages that arrive after rise in (v-rise). -->
          <template v-for="(m, i) in thread.messages" :key="m.id">
            <p v-if="newDay(i)" v-rise="!present.has(m.id)" class="pane__day tabular">{{ dayLabel(m.createdAt) }}</p>
            <ChatMessage
              v-rise="!present.has(m.id)"
              :message="m"
              :thread="thread"
              :last="i === thread.messages.length - 1"
              :source="m.replyTo ? messagesById.get(m.replyTo) : undefined"
              :replying="m.id === replyingTo?.id"
              @reply="selectReply"
              @jump="jumpTo"
            />
          </template>
        </div>
      </div>
      <ChatPromptJumper
        v-if="scroller && prompts.length"
        :key="thread.id"
        :scroller="scroller"
        :prompts="prompts"
        @jump="jumpTo"
      />
      <Transition name="latest">
        <button v-if="!pinned && thread.messages.length" type="button" class="pane__latest" @click="toLatest">
          <ArrowDown aria-hidden="true" /> {{ busy ? t('chat.pane.follow') : t('chat.pane.jump') }}
        </button>
      </Transition>
      </div>

      <div v-if="thread.parentId" class="pane__composer">
        <Transition name="msg">
          <ChatWorking v-if="busy" :thread="thread" :busy="busy" />
        </Transition>
        <div class="pane__sub" role="note">
          <i18n-t keypath="chat.pane.subNote" tag="p" scope="global" class="pane__sub-text">
            <template #who>{{ thread.agentType ? t('chat.pane.subTyped', { type: thread.agentType }) : t('chat.pane.sub') }}</template>
            <template #parent><button v-if="parent" type="button" class="pane__sub-parent" @click="threads.show(parent.id)">{{ parent.title }}</button><span v-else>{{ t('chat.pane.deletedChat') }}</span></template>
          </i18n-t>
          <UiButton v-if="busy" size="sm" @click="threads.stop(thread.id)"><Square /> {{ t('chat.stop') }}</UiButton>
          <UiButton v-if="parent" size="sm" @click="threads.show(parent.id)"><CornerLeftUp /> {{ t('chat.pane.openParent') }}</UiButton>
        </div>
      </div>

      <!-- A team chat the environment's coordinator (or another computer) is in the middle of: no composer here. -->
      <div v-else-if="orch.chatReadOnly(thread.id)" class="pane__composer">
        <Transition name="msg">
          <ChatWorking v-if="drivenTurn" :thread="drivenTurn" :busy="true" watch-only />
        </Transition>
        <div class="pane__sub" role="note">
          <p class="pane__sub-text">{{ orch.runOfChat(thread.id) && orch.drivenByEnvironment(orch.runOfChat(thread.id)!.run.id) ? t('orchestrator.chat.inEnvironment') : t('orchestrator.chat.elsewhere') }}</p>
          <UiButton v-if="orch.runOfChat(thread.id)" size="sm" @click="openOrchestrator(orch.runOfChat(thread.id)!.run.projectPath)"><Network /> {{ t('orchestrator.open') }}</UiButton>
        </div>
      </div>
      <div v-else class="pane__composer">
        <ChatQueue :thread="thread" />
        <Transition name="msg">
          <ChatWorking v-if="busy" :thread="thread" :busy="busy" />
        </Transition>
        <ChatBreak :thread="thread" :written="!!text.trim() || files.length > 0" @compact="compactFirst" />
        <ChatAnswer v-if="yesNo" :question="yesNo" @answer="answer" />
        <ChatComposer
          ref="composer"
          v-model:text="text"
          v-model:attachments="files"
          :agent="thread.agent"
          :explicit-send="!!thread.team"
          :model="thread.model"
          :mode="thread.mode"
          :effort="thread.effort ?? null"
          :busy="busy"
          :autofocus="active"
          :context="thread.context ?? null"
          :context-pending="!!threads.contextReading[thread.id]"
          :started="thread.messages.length > 0"
          :history="history"
          :replying="!!replyingTo"
          :placeholder="yesNo ? t('chat.composer.answerPlaceholder') : undefined"
          @send="send"
          @compact="threads.send(thread!.id, '/compact')"
          @stop="threads.stop(thread!.id)"
          @update:model="m => threads.setModel(thread!.id, m)"
          @update:agent="(a, m) => threads.setAgent(thread!.id, a, m)"
          @update:mode="m => threads.setMode(thread!.id, m)"
          @update:effort="e => threads.setEffort(thread!.id, e)"
        >
          <template #reply>
            <ChatReply v-if="replyingTo" :source="replyingTo" draft @jump="jumpTo" @cancel="selectReply()" />
          </template>
        </ChatComposer>
      </div>
    </template>

    <!-- A new chat (nothing said yet), or an empty pane: start it right here. -->
    <div v-else class="pane__empty">
      <div class="pane__start">
        <i18n-t keypath="chat.pane.hello" tag="h2" scope="global" class="pane__hello"><template #project><span>{{ ws.activeProject?.name }}</span></template></i18n-t>
        <ChatComposer
          v-if="thread"
          ref="composer"
          v-model:text="text"
          v-model:attachments="files"
          :agent="thread.agent"
          :explicit-send="!!thread.team"
          :model="thread.model"
          :mode="thread.mode"
          :effort="thread.effort ?? null"
          large
          :autofocus="active"
          :history="history"
          @send="(text, attachments) => threads.send(thread!.id, text, attachments)"
          @update:model="m => threads.setModel(thread!.id, m)"
          @update:agent="(a, m) => threads.setAgent(thread!.id, a, m)"
          @update:mode="m => threads.setMode(thread!.id, m)"
          @update:effort="e => threads.setEffort(thread!.id, e)"
        />
        <ChatComposer
          v-else
          ref="composer"
          v-model:text="draftText"
          v-model:attachments="draftFiles"
          :agent="draft.agent"
          v-model:model="draft.model"
          v-model:mode="draft.mode"
          v-model:effort="draft.effort"
          large
          @update:agent="draftAgent"
          :autofocus="active"
          @send="start"
        />

        <div v-if="canWorktree || canLink" class="pane__opts">
          <button v-if="canWorktree" type="button" class="pane__opt" role="switch" :aria-checked="inWorktree" @click="toggleWorktree">
            <FolderGit2 aria-hidden="true" />{{ t('chat.pane.inWorktree', { term: wts.term.value }) }}<span class="pane__switch" aria-hidden="true" />
          </button>
          <button v-if="canLink" type="button" class="pane__opt" @click="linkItem">
            <GitPullRequest aria-hidden="true" />{{ t(`links.panel.link.${forge.providerOf(ws.activeProjectPath)}`) }}
          </button>
        </div>
        <!-- Where a chat in a worktree runs: said once, under its options. -->
        <div v-if="thread?.awaitingWorktree || thread?.worktree || inWorktree" class="pane__note">
          <i18n-t v-if="inWorktree" keypath="chat.pane.awaitingFrom" tag="p" scope="global">
            <template #agent>{{ AGENTS[thread?.agent ?? draft.agent].name }}</template>
            <template #term>{{ term }}</template>
            <template #base>
              <UiMenu :items="fromItems" placement="bottom-start" :width="240" :max-width="420" :max-height="320" search :label="t('chat.pane.startsFrom')">
                <template #default="{ toggle, open }">
                  <button type="button" class="pane__from" :class="{ 'is-open': open }" aria-haspopup="menu" :aria-expanded="open" :title="t('chat.pane.startsFrom')" @click="openFrom(toggle, open)">
                    <code>{{ startsFrom ?? 'HEAD' }}</code><ChevronDown aria-hidden="true" />
                  </button>
                </template>
              </UiMenu>
            </template>
          </i18n-t>
          <i18n-t v-else-if="thread?.worktree" :keypath="thread.branch && !folderIsBranch ? 'chat.pane.readyBranch' : 'chat.pane.readyWorktree'" tag="p" scope="global">
            <template #agent>{{ AGENTS[thread.agent].name }}</template>
            <template #term>{{ term }}</template>
            <template #name><code :title="thread.worktree">{{ folderIsBranch ? thread.branch : worktreeName(thread.worktree) }}</code></template>
            <template #branch><code>{{ thread.branch }}</code></template>
            <template #project>{{ ws.activeProject?.name }}</template>
          </i18n-t>
          <ChatWorktreeEnv v-if="envCopy && !inWorktree" :copy="envCopy" :project="ws.activeProject?.name ?? ''" />
        </div>

        <section v-if="recent.length" class="pane__recent" :aria-labelledby="`pick-up-${pane.id}`">
          <div class="pane__recent-head">
            <h3 :id="`pick-up-${pane.id}`" class="pane__recent-title">{{ t('chat.pane.pickUp') }}</h3>
            <button v-if="settled.length > RECENT" type="button" class="pane__recent-all" :aria-expanded="allSettled" @click="allSettled = !allSettled">
              {{ allSettled ? t('chat.pane.fewerSettled') : t('chat.pane.allSettled', { n: settled.length }) }}
            </button>
          </div>
          <ul class="pane__recent-list" :class="{ 'is-all': allSettled }">
            <li v-for="c in recent" :key="c.id">
              <button type="button" class="pane__row" :title="chatTitle(c.title)" @click="threads.show(c.id, pane.id)">
                <UiRipenessDot :status="c.status" :size="11" />
                <span class="pane__row-title">{{ chatTitle(c.title) }}</span>
                <span class="pane__row-go" aria-hidden="true">{{ t('common.actions.open') }}<CornerDownLeft /></span>
                <time class="pane__row-when tabular" :datetime="new Date(c.updatedAt).toISOString()">{{ shortAgo(c.updatedAt, now) }}</time>
              </button>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pane {
  /*
   * The chat's one column: replies, code, your messages, steps, the status line, the answer row and the
   * composer share both edges (the content width; the column's own padding comes on top).
   */
  --chat-w: 1020px;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  /* The island it sits in paints the ground. */
  background: none;
  position: relative;
}

.pane__stage { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.pane__scroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-gutter: stable both-edges; }
.pane__col :deep(.msg--user) { scroll-margin-top: var(--space-3); }
/* Long chats: a message out of view skips style, layout and paint until it comes near, so opening a large chat
   does not lay all of it out. Each keeps its size once drawn (`auto`), so scrolling back holds still; paint
   reaches a little past the message, where focus rings sit. */
.pane__col > .msg { content-visibility: auto; contain-intrinsic-block-size: auto 120px; overflow-clip-margin: var(--space-2); }

/* Find: a floating bar at the top right of the conversation while it is open (its button sits in the tab strip). */
.find {
  position: absolute;
  z-index: 5;
  top: var(--space-2);
  right: var(--space-4);
  width: min(420px, calc(100% - var(--space-8)));
  display: flex;
  align-items: center;
  gap: var(--space-1);
  height: 32px;
  padding: 0 var(--space-1) 0 var(--space-2);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-raised);
  box-shadow: var(--shadow-pop);
}
.find:focus-within { border-color: var(--accent-line); }
/* Both open: the list goes under the find bar. */
.find ~ .mlist { top: calc(var(--space-2) + 40px); }
.find__icon { flex: none; width: 13px; height: 13px; color: var(--fg-faint); }
.find__field { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: none; color: var(--fg); font: inherit; font-size: var(--text-sm); }
.find__field::-webkit-search-cancel-button { display: none; }
.find__count { flex: none; font-size: var(--text-xs); color: var(--fg-subtle); }

.pane__day { align-self: center; margin: var(--space-2) 0 0; font-size: var(--text-xs); color: var(--fg-faint); }

/* The way back down once the view is no longer following the output. */
.pane__latest {
  position: absolute;
  left: 50%;
  bottom: var(--space-3);
  translate: -50% 0;
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  height: 28px;
  padding: 0 var(--space-3) 0 var(--space-2);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-pill);
  background: var(--bg-raised);
  box-shadow: var(--shadow-soft);
  color: var(--fg-muted);
  font-size: var(--text-xs);
  font-weight: 560;
  transition: color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.pane__latest:hover { color: var(--fg); }
.pane__latest:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pane__latest svg { width: 13px; height: 13px; }
.latest-enter-active, .latest-leave-active { transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out); }
.latest-enter-from, .latest-leave-to { opacity: 0; transform: translateY(4px); }

/* The message list: a floating layer under the bar. */
.mlist {
  position: absolute;
  z-index: 5;
  top: var(--space-2);
  right: var(--space-4);
  width: min(340px, calc(100% - var(--space-6)));
  max-height: min(60%, 420px);
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--bg-raised);
  box-shadow: var(--shadow-pop);
  overflow: hidden;
}
.mlist__head { flex: none; display: flex; gap: var(--space-1); padding: var(--space-1); border-bottom: 1px solid var(--line-soft); }
.mlist__tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: 560;
  color: var(--fg-subtle);
}
.mlist__tab svg { width: 12px; height: 12px; }
.mlist__tab:hover { background: var(--bg-hover); color: var(--fg); }
.mlist__tab.is-on { background: var(--bg-active); color: var(--fg); }
.mlist__tab:focus-visible, .mlist__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.mlist__items { margin: 0; padding: var(--space-1); list-style: none; overflow-y: auto; }
.mlist__item { width: 100%; display: grid; gap: 1px; padding: 6px var(--space-2); border-radius: var(--radius-sm); text-align: left; }
.mlist__item:hover { background: var(--bg-hover); }
.mlist__text { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; font-size: var(--text-sm); color: var(--fg); overflow-wrap: anywhere; }
.mlist__meta { font-size: var(--text-2xs); color: var(--fg-faint); }
.mlist__empty { margin: 0; padding: var(--space-3); font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }
.pane__col {
  max-width: calc(var(--chat-w) + 2 * var(--space-6));
  margin: 0 auto;
  padding: var(--space-5) var(--space-6) var(--space-6);
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.pane__composer {
  flex: none;
  width: 100%;
  max-width: calc(var(--chat-w) + 2 * var(--space-6));
  margin: 0 auto;
  padding: 0 var(--space-6) var(--space-4);
}

.pane__sub {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 44px;
  padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}
.pane__sub-text { flex: 1; min-width: 0; margin: 0; font-size: var(--text-sm); line-height: var(--leading-normal); color: var(--fg-subtle); }
.pane__sub-parent {
  max-width: 100%;
  font-weight: 560;
  color: var(--fg);
  text-decoration: underline;
  text-decoration-color: var(--line-strong);
  text-underline-offset: 3px;
  border-radius: var(--radius-xs);
}
.pane__sub-parent:hover { text-decoration-color: currentColor; }
.pane__sub-parent:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pane__sub :deep(svg) { width: 13px; height: 13px; }

/* ---------- a new chat: the question, a larger composer, its options, the chats to pick up ---------- */
.pane__empty {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--space-10) var(--space-6) var(--space-12);
}
/* Centred while it fits; a short pane scrolls from the top instead of cutting the question off. */
.pane__start {
  width: min(var(--chat-w), 100%);
  margin-block: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.pane__hello {
  margin: 0 0 6px 2px;
  font-size: var(--text-2xl);
  font-weight: 650;
  letter-spacing: -0.025em;
  line-height: var(--leading-tight);
  text-wrap: balance;
  color: var(--fg-muted);
}
.pane__hello span { color: var(--fg); }

.pane__opts { display: flex; flex-wrap: wrap; gap: 6px; padding-left: 2px; }
.pane__opt {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--fg-subtle);
  white-space: nowrap;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.pane__opt:hover { background: var(--bg-hover); color: var(--fg); }
.pane__opt:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.pane__opt svg { width: 13px; height: 13px; stroke-width: 1.85; flex: none; }
/* The worktree option is a switch: a small track whose knob slides over and takes the accent when on. */
.pane__switch {
  position: relative;
  flex: none;
  width: 22px;
  height: 12px;
  border-radius: var(--radius-pill);
  background: var(--line);
  transition: background var(--dur-fast) var(--ease-out);
}
.pane__switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--fg-subtle);
  transition: transform var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}
.pane__opt[aria-checked='true'] { color: var(--fg); box-shadow: inset 0 0 0 1px var(--accent-line); }
.pane__opt[aria-checked='true'] svg { color: var(--accent-ink); }
.pane__opt[aria-checked='true'] .pane__switch { background: var(--paint-accent); }
.pane__opt[aria-checked='true'] .pane__switch::after { transform: translateX(10px); background: var(--accent-fg); }

.pane__note { padding: 0 2px; color: var(--fg-subtle); font-size: var(--text-sm); line-height: var(--leading-normal); }
.pane__note p { margin: 0; max-width: 70ch; text-wrap: pretty; }
.pane__note code { font-size: var(--text-xs); color: var(--fg-muted); }
/* The branch a new worktree starts from: a quiet picker inside the sentence. */
.pane__from {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin: 0 1px;
  padding: 0 4px;
  border-radius: var(--radius-xs);
  vertical-align: baseline;
  transition: background var(--dur-fast) var(--ease-out);
}
.pane__from:hover, .pane__from.is-open { background: var(--bg-hover); }
.pane__from code { color: var(--fg); }
.pane__from svg { width: 12px; height: 12px; stroke-width: 2; color: var(--fg-subtle); }

.pane__recent { margin-top: 26px; }
.pane__recent-head { display: flex; align-items: baseline; gap: var(--space-2); padding: 0 2px 6px; }
.pane__recent-title { margin: 0; font-size: var(--text-xs); font-weight: 600; color: var(--fg-subtle); }
.pane__recent-all {
  margin-left: auto;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--fg-faint);
  transition: color var(--dur-fast) var(--ease-out);
}
.pane__recent-all:hover { color: var(--fg); }
.pane__recent-all:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pane__recent-list { margin: 0; padding: 0; list-style: none; }
.pane__recent-list.is-all { max-height: 360px; overflow-y: auto; }
/* Quiet rows with a hairline between them; the line gives way around the row under the pointer. */
.pane__recent-list li + li { box-shadow: 0 -1px 0 var(--line-soft); }
.pane__recent-list li:hover, .pane__recent-list li:hover + li { box-shadow: none; }
.pane__row {
  display: grid;
  grid-template-columns: 11px minmax(0, 1fr) auto auto;
  gap: 12px;
  align-items: center;
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  text-align: left;
  transition: background var(--dur-fast) var(--ease-out);
}
.pane__row:hover { background: var(--bg-hover); }
.pane__row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.pane__row-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-muted); }
.pane__row:hover .pane__row-title { color: var(--fg); }
.pane__row-when { font-size: var(--text-xs); color: var(--fg-faint); }
.pane__row-go {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--text-xs);
  color: var(--fg-faint);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}
.pane__row-go svg { width: 12px; height: 12px; }
.pane__row:hover .pane__row-go, .pane__row:focus-visible .pane__row-go { opacity: 1; }

/* The working line rises into place like a new message (v-rise). Nothing on leave: a cleared chat should just be clear. */
.msg-enter-active { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
.msg-enter-from { opacity: 0; transform: translateY(6px); }
</style>
