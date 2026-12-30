<script setup lang="ts">
import { useOrchestrator } from '~/stores/orchestrator'
import { openOrchestrator } from '~/composables/orchestratorWords'
import { sliceChat } from '~/composables/projectRun'
import { chatReadOnly } from '~/composables/chatReadOnly'
import type { Directive } from 'vue'
import { ArrowDown, ChevronDown, ChevronUp, Pin, Search, X } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads, type Pane } from '~/stores/threads'
import { useModels } from '~/stores/models'
import { AGENTS, awaitsUser, type AgentId, type Attachment, type Message, type Thread } from '~/types/chat'
import { yesNoQuestion } from '~/utils/yesNo'
import { worktreeName } from '~/utils/worktrees'
import { projectIcon } from '~/utils/projectIcon'
import { isEnvPath, placeKey } from '~/utils/envPath'
import { useProviders } from '~/stores/providers'
import { resolveChatDefaults } from '~/utils/chatDefaults'
import { vcsTerms } from '~/utils/vcs'
import { attachmentDrafts, drafts, replyDrafts } from '~/utils/drafts'
import { isCommand } from '~/utils/replies'
import { DUR, EASE_OUT, motionMs } from '~/utils/motion'
import { findRequest } from '~/utils/chatFind'
import { composers, type ComposerMenu } from '~/composables/composerMenus'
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
  const t = thread.value && chatReadOnly(thread.value.id) ? threads.shown(thread.value) : null
  return t && ['running', 'queued', 'waiting'].includes(t.status) ? t : null
})
/** A chat of a run of slices: why nobody writes here, and the copy it works in while there is one. */
const sliced = computed(() => (thread.value?.team ? sliceChat(thread.value.id) : null))
/** Its own folder. A slice's copy goes before its chat does. */
const ownFolder = computed(() => (sliced.value ? sliced.value.folder : thread.value?.worktree))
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
    own: ws.chatDefaults,
    remote: isEnvPath(ws.activeProjectPath),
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
  ws.chatDefaults[draftDefaults().agent],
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
  if (thread.value) void threads.send(thread.value.id, value, attachments, takeReply(value), true)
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

const composer = ref<{ focus: () => void; openMenu: (menu: ComposerMenu) => void } | null>(null)
/* The shortcuts of its menus go to the pane in front. */
watch(composer, (now) => { now ? composers.set(props.pane.id, now) : composers.delete(props.pane.id) })
onBeforeUnmount(() => composers.delete(props.pane.id))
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
const envCopy = computed(() => (thread.value?.worktree && ownFolder.value ? thread.value.worktreeEnv ?? null : null))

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
/* The branches to start from, read once the choice shows. */
watch(inWorktree, (on) => { if (on && ws.activeProjectPath) void git.loadBranches(ws.activeProjectPath) }, { immediate: true })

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

/** The project a message written here goes to: the chat's own, which in a split may not be the active one. */
const home = computed(() => thread.value?.projectPath ?? ws.activeProjectPath)
/** Where its agent runs: the chat's worktree, once there is one. */
const folder = computed(() => threads.workdirFor(thread.value?.id) ?? home.value)
/**
 * The project in the question picks another one: what is written comes along into a chat there. The untouched
 * one it was written in goes, so no empty "New chat" is left behind.
 */
const projectItems = computed<MenuItem[]>(() => ws.openProjects.map(p => ({
  label: p.name,
  icon: projectIcon(p.name, p.path),
  aside: ws.openProjects.some(o => o !== p && o.name === p.name) ? p.path : undefined,
  checked: p.path === home.value,
  check: 'radio' as const,
  onSelect: () => goToProject(p.path),
})))
function goToProject(path: string) {
  if (path === home.value) return
  const old = thread.value
  const words = old ? text.value : draftText.value
  const attached = old ? files.value : draftFiles.value
  ws.setActiveProject(path)
  const next = threads.create(path, old?.agent)
  if (words) drafts.set(next.id, words)
  if (attached.length) attachmentDrafts.set(next.id, attached)
  draftText.value = ''
  draftFiles.value = []
  if (old && old.title === 'New chat' && !old.messages.length) {
    drafts.delete(old.id)
    attachmentDrafts.delete(old.id)
    threads.remove(old.id)
  }
}

/** Pull requests and issues are linked to a chat: the Pull requests tool window links one to this chat. */
const forge = useForge()
watch(() => ws.activeProjectPath, p => forge.ensure(p), { immediate: true })
const canLink = computed(() => !!thread.value && !!ws.activeProject?.isGit && vcsTerms(ws.activeProject.vcs).forge)
function linkItem() {
  threads.focusPane(props.pane.id)
  ws.openTool('links')
}

/** The project's chats with nothing going on, latest first: three to pick up again, or all of them on request. */
const RECENT = 3
const allRecent = ref(false)
const resting = computed(() => (ws.activeProjectPath ? threads.forProject(ws.activeProjectPath) : [])
  .filter(c => (c.status === 'done' || c.status === 'working') && c.messages.length && !c.team && c.id !== thread.value?.id)
  .sort((a, b) => b.updatedAt - a.updatedAt))
const recent = computed(() => (allRecent.value ? resting.value : resting.value.slice(0, RECENT)))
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
  await threads.send(chat.id, text, attachments, undefined, true)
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

/** Whether a day mark goes above message `i`: each time the day changes, and over the first one unless that is today. */
function newDay(i: number) {
  const ms = thread.value?.messages
  if (!ms?.[i]) return false
  return i === 0 ? !sameDay(ms[0]!.createdAt, now.value) : !sameDay(ms[i - 1]!.createdAt, ms[i]!.createdAt)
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
const listEl = ref<HTMLElement | null>(null)
/* Opened from the tab bar's menu: the keyboard goes along, so Escape closes it. */
watch(listOpen, async (on) => { if (on) { await nextTick(); setTimeout(() => listEl.value?.focus()) } })
const onlyPinned = ref(false)
/** What you wrote in this chat, newest first: the composer's arrow keys walk through it. */
const history = computed(() => asks.value.map(preview).reverse())
const asks = computed(() => (thread.value?.messages ?? []).filter(m => m.role === 'user' && !m.fromAgent && (m.parts.length || m.attachments?.length)))
const pins = computed(() => (thread.value?.messages ?? []).filter(m => m.pinned))
const listKind = computed({ get: () => (onlyPinned.value ? 'pinned' : 'asked'), set: (v: string) => { onlyPinned.value = v === 'pinned' } })
const listKinds = computed(() => [
  { value: 'asked', label: `${t('chat.pane.asked')} ${asks.value.length}` },
  { value: 'pinned', label: `${t('chat.pane.pinned')} ${pins.value.length}` },
])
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
const findField = ref<{ focus: () => void; select: () => void } | null>(null)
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
defineExpose({ toggleList: () => { listOpen.value = !listOpen.value } })
</script>

<template>
  <section class="pane" data-drop-zone @keydown="onKey">
    <!-- A chat under way -->
    <template v-if="thread && !fresh">
      <!-- In the pane's bar (ChatArea): whose chat it is (a team chat), and find. Their layers float over the top right. -->
      <Teleport v-if="thread.team" defer :to="`#ca-pane-tools-${pane.id}`"><OrchestratorChatChip :thread="thread" /></Teleport>
      <Teleport v-if="thread.messages.length" defer :to="`#ca-pane-tools-${pane.id}`">
        <UiIconButton class="pane__find-btn" :label="t('chat.pane.find')" :shortcut="ws.keyLabel('find-chat')" :active="findOpen" @click="findOpen ? closeFind() : openFind()"><Search /></UiIconButton>
      </Teleport>
      <div v-if="findOpen" class="pop find" role="search">
        <UiInput
          ref="findField"
          v-model="query"
          row
          :icon="Search"
          :placeholder="t('chat.pane.find')"
          :aria-label="t('chat.pane.find')"
          autocomplete="off"
          spellcheck="false"
          @keydown="onFindKey"
        >
          <template #trail><span class="m-small m-quiet" aria-live="polite">{{ query.trim() ? (hits.length ? t('chat.pane.matchOf', { at: at + 1, total: hits.length }) : t('chat.pane.noMatches')) : '' }}</span></template>
        </UiInput>
        <UiIconButton :label="t('chat.pane.prevMatch')" @click="step(-1)"><ChevronUp /></UiIconButton>
        <UiIconButton :label="t('chat.pane.nextMatch')" @click="step(1)"><ChevronDown /></UiIconButton>
        <UiIconButton :label="t('chat.pane.closeFind')" @click="closeFind"><X /></UiIconButton>
      </div>

      <div v-if="listOpen" ref="listEl" tabindex="-1" class="pop mlist" role="dialog" :aria-label="t('chat.pane.messages')">
        <div class="mlist__head">
          <UiSegmented v-model="listKind" :options="listKinds" :label="t('chat.pane.messages')" />
          <UiIconButton :label="t('common.actions.close')" @click="listOpen = false"><X /></UiIconButton>
        </div>
        <ul v-if="listed.length" class="mlist__items">
          <li v-for="m in listed" :key="m.id">
            <button type="button" class="m-row m-row--flat is-two" @click="jumpTo(m.id)">
              <span class="m-row__m">
                <span class="mlist__text">{{ preview(m) }}</span>
                <span class="m-row__s">{{ m.role === 'agent' ? `${AGENTS[thread.agent].name} · ` : '' }}{{ clock(m.createdAt) }}</span>
              </span>
              <span v-if="m.pinned && !onlyPinned" class="m-row__e"><Pin aria-hidden="true" /></span>
            </button>
          </li>
        </ul>
        <p v-else class="m-note">{{ onlyPinned ? t('chat.pane.nothingPinned') : t('chat.pane.nothingAsked') }}</p>
      </div>

      <div class="pane__stage">
        <div ref="scroller" class="pane__scroll" @scroll.passive="onScroll">
          <div class="m-col pane__col">
            <!-- A worktree made at the first send: what was copied into it, said once above the conversation. -->
            <ChatWorktreeEnv v-if="envCopy" class="pane__env" :copy="envCopy" :project="ws.activeProject?.name ?? ''" />
            <!-- Opening a chat shows its history at once; only messages that arrive after rise in (v-rise). -->
            <template v-for="(m, i) in thread.messages" :key="m.id">
              <p v-if="newDay(i)" v-rise="!present.has(m.id)" class="pane__day m-small m-quiet">{{ dayLabel(m.createdAt) }}</p>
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
          v-if="scroller && prompts.length > 1"
          :key="thread.id"
          :scroller="scroller"
          :prompts="prompts"
          @jump="jumpTo"
        />
        <Transition name="latest">
          <UiButton v-if="!pinned && thread.messages.length" size="sm" class="pane__latest" @click="toLatest">
            <ArrowDown aria-hidden="true" />{{ busy ? t('chat.pane.follow') : t('chat.pane.jump') }}
          </UiButton>
        </Transition>
      </div>

      <div class="m-col pane__dock">
        <!-- A sub-agent's chat, filled by its parent's run: nothing to write here. -->
        <div v-if="thread.parentId" class="m-comp">
          <ChatWorking v-if="busy" :thread="thread" :busy="busy" />
          <div class="m-comp__s pane__sub" role="note">
            <i18n-t keypath="chat.pane.subNote" tag="p" scope="global" class="m-grow m-second">
              <template #who>{{ thread.agentType ? t('chat.pane.subTyped', { type: thread.agentType }) : t('chat.pane.sub') }}</template>
              <template #parent>{{ parent ? chatTitle(parent.title) : t('chat.pane.deletedChat') }}</template>
            </i18n-t>
            <UiButton v-if="parent" @click="threads.show(parent.id)">{{ t('chat.pane.openParent') }}</UiButton>
          </div>
        </div>

        <!-- A team chat the environment's coordinator (or another computer) is in the middle of: no composer here. -->
        <div v-else-if="chatReadOnly(thread.id)" class="m-comp">
          <ChatWorking v-if="drivenTurn" :thread="drivenTurn" :busy="true" watch-only />
          <div class="m-comp__s pane__sub" role="note">
            <p class="m-grow m-second">{{ sliced ? sliced.closed ?? t('slices.shell.environment') : orch.runOfChat(thread.id) && orch.drivenByEnvironment(orch.runOfChat(thread.id)!.run.id) ? t('orchestrator.chat.inEnvironment') : t('orchestrator.chat.elsewhere') }}</p>
            <UiButton v-if="sliced" @click="sliced.open()">{{ t('orchestrator.open') }}</UiButton>
            <UiButton v-else-if="orch.runOfChat(thread.id)" @click="openOrchestrator(orch.runOfChat(thread.id)!.run.projectPath)">{{ t('orchestrator.open') }}</UiButton>
          </div>
        </div>

        <!-- One box: what is going on, the text, the controls. -->
        <ChatComposer
          v-else
          :key="thread.id"
          ref="composer"
          v-model:text="text"
          v-model:attachments="files"
          :where="folder"
          :project="home"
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
          @update:model="m => threads.setModel(thread!.id, m)"
          @update:agent="(a, m) => threads.setAgent(thread!.id, a, m)"
          @update:mode="m => threads.setMode(thread!.id, m)"
          @update:effort="e => threads.setEffort(thread!.id, e)"
        >
          <template #status>
            <ChatWorking v-if="busy" :thread="thread" :busy="busy" />
            <ChatQueue :thread="thread" />
            <ChatBreak :thread="thread" :written="!!text.trim() || files.length > 0" @compact="compactFirst" />
            <ChatAnswer v-if="yesNo" :question="yesNo" @answer="answer" />
            <ChatReply v-if="replyingTo" :source="replyingTo" draft @jump="jumpTo" @cancel="selectReply()" />
          </template>
        </ChatComposer>
      </div>
    </template>

    <!-- A new chat (nothing said yet), or an empty pane: start it right here. -->
    <div v-else class="pane__scroll">
      <div class="m-col pane__start">
        <i18n-t keypath="chat.pane.hello" tag="h1" scope="global" class="m-h1 pane__hello">
          <template #project>
            <UiMenu v-slot="{ toggle }" :items="projectItems" :width="240" :max-width="360" :label="t('chat.pane.pickProject')">
              <button type="button" class="pane__project" :title="t('chat.pane.pickProject')" @click="toggle">{{ (ws.openProjects.find(p => p.path === home) ?? ws.activeProject)?.name }}<ChevronDown aria-hidden="true" /></button>
            </UiMenu>
          </template>
        </i18n-t>
        <ChatComposer
          v-if="thread"
          :key="thread.id"
          ref="composer"
          v-model:text="text"
          v-model:attachments="files"
          :where="folder"
          :project="home"
          :agent="thread.agent"
          :explicit-send="!!thread.team"
          :model="thread.model"
          :mode="thread.mode"
          :effort="thread.effort ?? null"
          :autofocus="active"
          :history="history"
          @send="send"
          @update:model="m => threads.setModel(thread!.id, m)"
          @update:agent="(a, m) => threads.setAgent(thread!.id, a, m)"
          @update:mode="m => threads.setMode(thread!.id, m)"
          @update:effort="e => threads.setEffort(thread!.id, e)"
        />
        <ChatComposer
          v-else
          :key="ws.activeProjectPath ?? undefined"
          ref="composer"
          v-model:text="draftText"
          v-model:attachments="draftFiles"
          v-model:model="draft.model"
          v-model:mode="draft.mode"
          v-model:effort="draft.effort"
          :where="home"
          :agent="draft.agent"
          :autofocus="active"
          @update:agent="draftAgent"
          @send="start"
        />

        <div class="pane__opts">
          <label v-if="canWorktree" class="m-set">
            <span :id="`wt-${pane.id}`">{{ t('chat.pane.inWorktree', { term }) }}<span class="m-set__s">{{ t('chat.pane.inWorktreeHint') }}</span></span>
            <span class="m-set__c"><UiSwitch :model-value="inWorktree" :labelledby="`wt-${pane.id}`" @update:model-value="toggleWorktree" /></span>
          </label>
          <div v-if="canWorktree && inWorktree" class="m-set">
            <span :id="`from-${pane.id}`">{{ t('chat.pane.startsFrom') }}<span class="m-set__s">{{ t('chat.pane.startsFromHint') }}</span></span>
            <span class="m-set__c"><UiSelect :items="fromItems" :text="startsFrom ?? 'HEAD'" mono search :labelledby="`from-${pane.id}`" :label="t('chat.pane.startsFrom')" /></span>
          </div>
          <!-- A chat that already has its own worktree: where it runs, said once. -->
          <div v-if="thread?.worktree && ownFolder && !inWorktree" class="m-set">
            <span>
              <i18n-t :keypath="thread.branch && !folderIsBranch ? 'chat.pane.readyBranch' : 'chat.pane.readyWorktree'" tag="span" scope="global">
                <template #agent>{{ AGENTS[thread.agent].name }}</template>
                <template #term>{{ term }}</template>
                <template #name><code class="m-c" :title="thread.worktree">{{ folderIsBranch ? thread.branch : worktreeName(thread.worktree) }}</code></template>
                <template #branch><code class="m-c">{{ thread.branch }}</code></template>
                <template #project>{{ ws.activeProject?.name }}</template>
              </i18n-t>
              <ChatWorktreeEnv v-if="envCopy" :copy="envCopy" :project="ws.activeProject?.name ?? ''" />
            </span>
          </div>
          <div v-if="canLink" class="m-set">
            <span>{{ t(`chat.pane.link.${forge.providerOf(ws.activeProjectPath)}`) }}<span class="m-set__s">{{ thread?.links?.length ? thread.links.map(l => l.title || l.key).join(' · ') : t('chat.pane.linkHint') }}</span></span>
            <span class="m-set__c"><UiButton @click="linkItem">{{ t('chat.pane.linkButton') }}</UiButton></span>
          </div>
          <div v-if="ws.activeProjectPath" class="m-set">
            <span>{{ t('chat.pane.team') }}<span class="m-set__s">{{ t('slices.setup.how2') }}</span></span>
            <span class="m-set__c"><UiButton @click="openOrchestrator(ws.activeProjectPath)">{{ t('chat.pane.teamButton') }}</UiButton></span>
          </div>
        </div>

        <section v-if="recent.length" :aria-labelledby="`pick-up-${pane.id}`">
          <h2 :id="`pick-up-${pane.id}`" class="m-h2">
            {{ t('chat.pane.pickUp') }}
            <span v-if="resting.length > RECENT" class="m-h2__e"><UiButton variant="ghost" size="sm" :aria-expanded="allRecent" @click="allRecent = !allRecent">{{ allRecent ? t('chat.pane.fewer') : t('chat.pane.showAll', { n: resting.length }) }}</UiButton></span>
          </h2>
          <button v-for="c in recent" :key="c.id" type="button" class="m-set is-go" @click="threads.show(c.id, pane.id)">
            <span class="m-set__i"><UiRipenessDot :status="c.status" /></span>
            <span class="m-cut">{{ chatTitle(c.title) }}</span>
            <time class="m-set__c m-small m-quiet" :datetime="new Date(c.updatedAt).toISOString()">{{ shortAgo(c.updatedAt, now) }}</time>
          </button>
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pane { position: relative; flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.pane__stage { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
/* The bar keeps its room on both sides, so the column stands exactly over the composer. */
.pane__scroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-gutter: stable both-edges; }
.pane__scroll > .m-col { width: min(var(--col), calc(100% - 16px)); }
.pane__col { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 24px 0; }
.pane__col :deep(.msg--user) { scroll-margin-top: 12px; }
/* Long chats: a message out of view skips style, layout and paint until it comes near, so opening a large chat
   does not lay all of it out. Each keeps its size once drawn (`auto`), so scrolling back holds still; paint
   reaches a little past the message, where focus rings sit. */
.pane__col > .msg { content-visibility: auto; contain-intrinsic-block-size: auto 120px; overflow-clip-margin: 8px; }
.pane__day, .pane__env { margin: 0; padding: 0 24px; }
.pane__dock { flex: none; padding-bottom: 16px; }
.pane__sub:last-child { border-bottom: 0; }
.pane__sub p { margin: 0; padding: 6px 0; }

/* Find, and the list of messages: floating at the top right of the conversation while they are open. */
.find, .mlist { position: absolute; z-index: 5; top: 8px; right: 8px; }
.find { display: flex; align-items: center; gap: 2px; width: min(400px, calc(100% - 16px)); }
.find > .m-box { flex: 1; margin-right: 4px; }
.mlist:focus-visible { outline: none; }
.mlist { width: min(360px, calc(100% - 16px)); max-height: min(70%, 480px); display: flex; flex-direction: column; }
.find ~ .mlist { top: 60px; }
.mlist__head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; padding-right: 2px; }
.mlist__head > .seg { flex: 1; }
.mlist__items { margin: 0; padding: 0; list-style: none; overflow-y: auto; }
.mlist__text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; color: var(--fg); overflow-wrap: anywhere; }

/* The way back down once the view is no longer following the output. */
.pane__latest { position: absolute; left: 50%; bottom: 12px; translate: -50% 0; box-shadow: var(--shadow-soft); }
.latest-enter-active, .latest-leave-active { transition: opacity var(--dur-fast) var(--ease-out); }
.latest-enter-from, .latest-leave-to { opacity: 0; }

/* A new chat: the question, the composer, its options, the chats to pick up. */
.pane__start { padding: max(48px, 16vh) 0 48px; }
.pane__hello { margin-bottom: 16px; padding: 0 24px; }
.pane__project { display: inline-flex; align-items: center; gap: 4px; font: inherit; letter-spacing: inherit; border-radius: var(--radius-sm); text-align: left; }
.pane__project svg { width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.pane__project:hover svg { color: var(--fg); }
.pane__hello .menu { vertical-align: baseline; }
.pane__opts { margin-top: 16px; }

@container pane (max-width: 400px) { .pane__find-btn { display: none; } }
</style>
