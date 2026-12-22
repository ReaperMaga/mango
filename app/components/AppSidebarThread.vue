<script setup lang="ts">
import { importChat, lastRequest } from '~/composables/orchestratorImport'
import { Network } from 'lucide-vue-next'
import { pluginMenuItems } from '~/plugin-host/menus'
import { defineComponent, h } from 'vue'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, CircleCheck, Columns2, Ellipsis, FolderMinus, Pencil, Trash2, AppWindow, Undo2 } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads, isBusy } from '~/stores/threads'
import { AGENTS, displayStatus, hasUnreadResult, waitingFor, type Thread } from '~/types/chat'
import { shortAgo } from '~/utils/time'
import { stateOf } from '~/utils/linkState'
import { itemNumber } from '~/utils/forge'
import type { MenuItem } from '~/types/ui'
import { chatTitle, toolLabel } from '~/utils/chatTexts'
import { activeResponse } from '~/utils/replies'
import { baseName } from '~/utils/paths'
import { vcsTerms } from '~/utils/vcs'
import { useWindows } from '~/stores/windows'
import RipenessDot from '~/components/ui/RipenessDot.vue'
import { useSidebarRows } from '~/composables/sidebarRows'
import type { TreeLine } from '~/utils/treeLines'

/**
 * One chat's row in the sidebar: its mark, its title and its age. A second line only while something goes on, in the
 * colour of its state; who the chat is with, its branch and its pull request are in the tooltip. A component of its own
 * so that a change to one chat renders that row only. What changes on a click (the chat in view, a drag) the row reads
 * for itself, for the same reason (`composables/sidebarRows.ts`). Dragging is the sidebar's: the row reports the press
 * that may start one, and its opening is the sidebar's to allow (the click that ends a drag is not a click).
 */
const props = defineProps<{
  chat: Thread
  /** The section the row is in: a drag reorders within it. */
  group: string
  /** How deep in the tree the row is (0 = the top, no lines). */
  depth: number
  lines: TreeLine[]
}>()

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const win = useWindows()
const rows = useSidebarRows()

const current = computed(() => props.chat.id === threads.activePane.threadId)
const visible = computed(() => rows.visible.value.has(props.chat.id))
const dragging = computed(() => rows.drag.id === props.chat.id)
const drop = computed(() => (rows.drag.overId === props.chat.id ? rows.drag.where : null))

const shown = computed(() => displayStatus(props.chat))
const busy = computed(() => isBusy(props.chat))

/** "worktree", or "workspace" for a Unity VCS chat. */
const term = computed(() => vcsTerms(ws.openProjects.find(p => p.path === props.chat.projectPath)?.vcs).worktree)

/** The pull request or merge request (or, without one, the issue) the chat is linked to: the newest one, and how many others. */
const linked = computed(() => {
  const links = props.chat.links
  if (!links?.length) return ''
  const main = [...links].reverse().find(l => l.kind === 'pr') ?? links[links.length - 1]!
  const state = stateOf(main.kind, main.state, null, main.provider)
  const others = links.length - 1
  return `${state.noun} ${itemNumber(main)}${main.state ? `, ${state.word}` : ''}${main.title ? `: ${main.title}` : ''}${others ? ` ${t('shell.sidebar.andMore', { n: others })}` : ''}`
})

/** Who the chat is with. */
const agentName = computed(() => {
  const name = AGENTS[props.chat.agent].name
  return props.chat.simulated ? `${name} · ${t('shell.sidebar.simulated')}` : name
})

/** The tool the running turn is using now, said as its row in the chat says it: "Editing GitPanel.vue". */
function currentTool(chat: Thread): string | null {
  const last = activeResponse(chat.messages, threads.live[chat.id]?.steeredFrom)
  if (!last) return null
  for (let i = last.parts.length - 1; i >= 0; i--) {
    const p = last.parts[i]!
    if (p.type !== 'tool' || p.status !== 'running') continue
    const verb = p.label ? toolLabel(p.label) : t(`chat.tool.doing.${p.tool}`)
    const raw = (p.target || '').split('\n')[0]!.trim()
    const target = p.tool === 'read' || p.tool === 'edit' || p.tool === 'write' ? baseName(raw) : raw
    return target ? `${verb} ${target}` : verb
  }
  return null
}

/** What went wrong, from the run's own notice: "Failed · Claude Code is not signed in". */
function failure(chat: Thread): string {
  const last = chat.messages[chat.messages.length - 1]
  const notice = last?.parts.findLast(p => p.type === 'notice' && p.level === 'error')
  const why = notice?.type === 'notice' ? notice.text.split('\n')[0]!.trim().replace(/\.$/, '') : ''
  return why ? `${t('shell.status.error')} · ${why}` : t('shell.status.error')
}

/** What is going on, in its state's colour. Null while nothing is: the row is one line then. */
const doing = computed<{ text: string; tone: string } | null>(() => {
  const chat = props.chat
  const live = threads.live[chat.id]
  const background = live?.tasks.filter(x => x.status === 'running').length ?? 0
  switch (shown.value) {
    case 'waiting': return { text: t(waitingFor(chat) === 'answer' ? 'shell.chat.needsAnswer' : 'shell.chat.needsApproval'), tone: 'is-wait' }
    case 'error': return { text: failure(chat), tone: 'is-fail' }
    case 'working':
      if (chat.status === 'queued') return { text: t('shell.chat.starting'), tone: '' }
      if (chat.status !== 'running') return null
      if (background) return { text: live?.idle ? t('shell.sidebar.waitingOnTasks', background) : t('shell.sidebar.inBackground', { n: background }), tone: 'is-run' }
      return { text: currentTool(chat) ?? t('shell.chat.working'), tone: 'is-run' }
    default: return null
  }
})
const age = computed(() => shortAgo(props.chat.updatedAt, rows.now.value))
const unread = computed(() => hasUnreadResult(props.chat) || (!props.chat.archived && !props.chat.seen && props.chat.status === 'waiting'))

/** Everything the row leaves out, a line each. */
const tip = computed(() => {
  const chat = props.chat
  return [
    chatTitle(chat.title),
    doing.value?.text,
    `${agentName.value} · ${age.value}`,
    chat.worktree ? t('shell.sidebar.ownTerm', { term: term.value, path: chat.worktree }) : chat.awaitingWorktree ? t('shell.sidebar.awaiting', { term: term.value }) : '',
    chat.worktree && chat.branch ? t('shell.sidebar.branch', { branch: chat.branch }) : '',
    linked.value,
  ].filter(Boolean).join('\n')
})

/* ---------- inline rename ---------- */
const renaming = ref(false)
const renameText = ref('')
const renameField = ref<{ focus: () => void; select: () => void } | null>(null)
async function startRename() {
  renaming.value = true
  renameText.value = props.chat.title
  await nextTick()
  renameField.value?.focus()
  renameField.value?.select()
}
function commitRename() {
  if (renaming.value) threads.rename(props.chat.id, renameText.value)
  renaming.value = false
}

function onPointerDown(e: PointerEvent) {
  if (renaming.value) return
  rows.press(props.chat, e, e.currentTarget as HTMLElement)
}

/* ---------- the row's menu: built when it opens, not on every render ---------- */
const menu = ref<{ showAt: (x: number, y: number) => void; toggle: () => void } | null>(null)
const menuOn = ref(false)
const menuItems = computed<MenuItem[]>(() => (menuOn.value ? threadMenu() : []))
async function withMenu(then: (m: NonNullable<typeof menu.value>) => void) {
  menuOn.value = true
  await nextTick()
  if (menu.value) then(menu.value)
}
/** A right-click opens the same menu the three dots open. */
function openContextMenu(e: MouseEvent) {
  if (renaming.value) return
  const { clientX: x, clientY: y } = e
  void withMenu(m => m.showAt(x, y))
}
function toggleMenu(open: boolean, toggle: () => void) {
  if (open) toggle()
  else void withMenu(() => toggle())
}

/* The marks beside the status choices: the ripeness dot for Working and Settled, the archive box for Archived. */
const statusMark = {
  working: defineComponent({ render: () => h(RipenessDot, { status: 'working', size: 11 }) }),
  done: defineComponent({ render: () => h(RipenessDot, { status: 'done', size: 11 }) }),
  archived: Archive,
}

function threadMenu(): MenuItem[] {
  const chat = props.chat
  const shownNow = displayStatus(chat)
  const busyNow = isBusy(chat)
  const order = threads.forProject(chat.projectPath).map(x => x.id)
  return [
    { label: t('common.actions.rename'), icon: Pencil, onSelect: () => startRename() },
    { label: t('shell.chat.toSide'), icon: Columns2, onSelect: () => threads.split(chat.id) },
    { ...win.moveChatAction(chat.id), icon: AppWindow, divider: false },
    { label: t('setupUI.open'), hint: t('setupUI.chatHint'), icon: Network, disabled: !lastRequest(chat), onSelect: () => importChat(chat) },
    ...(chat.archived ? [] : [
      { label: t('shell.chat.moveUp'), icon: ArrowUp, kbd: 'Alt+↑', divider: true, disabled: order.indexOf(chat.id) <= 0, onSelect: () => threads.move(chat.id, -1) },
      { label: t('shell.chat.moveDown'), icon: ArrowDown, kbd: 'Alt+↓', disabled: order.indexOf(chat.id) === order.length - 1, onSelect: () => threads.move(chat.id, 1) },
    ]),
    ...(rows.hasChildren.value.has(chat.id) && rows.subsChoice.get(chat.id) !== false
      ? [{ label: t('shell.sidebar.hideUnder'), onSelect: () => { rows.subsChoice.set(chat.id, false) } }]
      : []),
    // Status: one of a set.
    { group: t('shell.chat.statusGroup'), label: t('shell.status.working'), check: 'radio', icon: statusMark.working, checked: shownNow === 'working' || shownNow === 'waiting', disabled: busyNow, onSelect: () => threads.setStatus(chat.id, 'working') },
    { label: t('shell.status.done'), check: 'radio', icon: statusMark.done, checked: shownNow === 'done', disabled: busyNow, onSelect: () => threads.setStatus(chat.id, 'done') },
    { label: t('shell.status.archived'), check: 'radio', icon: statusMark.archived, checked: shownNow === 'archived', disabled: busyNow, onSelect: () => { if (!chat.archived) ws.confirmThen('archive', { title: t('shell.chat.archiveTitle'), body: t('shell.chat.archiveBody', { title: chatTitle(chat.title) }), label: t('shell.chat.archiveLabel'), subject: chat.id }, () => threads.archive(chat.id)) } },
    ...(chat.worktree ? [{ label: t('shell.remove.menu', { term: term.value }), icon: FolderMinus, divider: true, disabled: busyNow, onSelect: () => rows.removeWorktree(chat) }] : []),
    { label: t('shell.chat.delete'), icon: Trash2, danger: true, divider: !chat.worktree, onSelect: () => ws.confirmThen('delete', { title: t('shell.chat.deleteTitle'), body: t('shell.chat.deleteBody', { title: chatTitle(chat.title) }), label: t('shell.chat.delete'), danger: true, subject: chat.id }, () => threads.remove(chat.id)) },
    ...pluginMenuItems('thread', { threadId: chat.id }),
  ]
}
</script>

<template>
  <div
    class="m-row sb__thread"
    :class="{
      'is-two': doing,
      'is-naming': renaming,
      'is-kid': depth,
      'is-new': unread,
      'is-on': current,
      'is-beside': visible && !current,
      'is-old': chat.archived || chat.status === 'done',
      'is-dragging': dragging,
      'is-drop-before': drop === 'before',
      'is-drop-after': drop === 'after',
      'is-menu': menuOn,
    }"
    :style="{ '--d': depth }"
    role="button"
    tabindex="0"
    :aria-current="current || undefined"
    :data-thread-id="chat.id"
    :data-group="group"
    :title="renaming ? undefined : tip"
    @pointerdown="onPointerDown"
    @keydown.alt.up.prevent="threads.move(chat.id, -1)"
    @keydown.alt.down.prevent="threads.move(chat.id, 1)"
    @click="rows.open(chat)"
    @keydown.enter.self.prevent="rows.open(chat)"
    @keydown.f2.self.prevent="startRename()"
    @dblclick="startRename()"
    @contextmenu.prevent.stop="openContextMenu"
  >
    <UiRipenessDot :status="chat.archived ? 'archived' : chat.status" :unseen="unread" />
    <UiInput
      v-if="renaming"
      ref="renameField"
      v-model="renameText"
      row
      class="sb__rename"
      :aria-label="t('shell.sidebar.chatTitle')"
      @click.stop
      @dblclick.stop
      @pointerdown.stop
      @keydown.enter.stop.prevent="commitRename"
      @keydown.esc.stop.prevent="renaming = false"
      @blur="commitRename"
    />
    <template v-else>
      <span v-if="doing" class="m-row__m">
        <span class="m-row__t"><span class="m-cut">{{ chatTitle(chat.title) }}</span></span>
        <span class="m-row__s"><span :class="doing.tone">{{ doing.text }}</span> · {{ age }}</span>
      </span>
      <!-- The age is on the row only when the title leaves room for it. -->
      <span v-else class="sb__calm"><span class="m-row__t"><span class="m-cut">{{ chatTitle(chat.title) }}</span></span><span class="sb__age m-row__rest">{{ age }}</span></span>
      <span class="m-row__e sb__actions" @click.stop @dblclick.stop @keydown.stop>
        <span class="m-row__hover">
          <UiIconButton v-if="chat.archived" :label="t('shell.chat.unarchive')" @click="threads.unarchive(chat.id)"><ArchiveRestore /></UiIconButton>
          <UiIconButton
            v-else-if="!busy"
            :label="chat.status === 'done' ? t('shell.chat.markWorking') : t('shell.chat.markSettled')"
            @click="threads.setStatus(chat.id, chat.status === 'done' ? 'working' : 'done')"
          >
            <Undo2 v-if="chat.status === 'done'" /><CircleCheck v-else />
          </UiIconButton>
          <UiMenu ref="menu" :items="menuItems" placement="bottom-end" :width="240" :max-width="400" :label="t('shell.chat.actions')" @closed="menuOn = false">
            <template #default="{ open, toggle }">
              <UiIconButton :label="t('shell.chat.actions')" aria-haspopup="menu" :aria-expanded="open" @click="toggleMenu(open, toggle)"><Ellipsis /></UiIconButton>
            </template>
          </UiMenu>
        </span>
      </span>
    </template>
    <UiTreeLines v-if="depth" :lines="lines" />
  </div>
</template>

<style scoped>
.is-beside { background: var(--bg-hover); }
.is-old .m-row__t { color: var(--fg-subtle); }
.is-old:is(:hover, .is-on) .m-row__t { color: var(--fg); }
/* One line: the title and, when it fits beside it, the age. */
.sb__calm { grid-column: 2 / -1; display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: 8px; height: 20px; min-width: 0; overflow: hidden; }
.sb__calm > .m-row__t { max-width: 100%; }
.sb__age { font-size: var(--text-xs); line-height: 20px; color: var(--fg-subtle); font-variant-numeric: tabular-nums; }
.is-on .sb__age { color: var(--fg-muted); }
/* The buttons take room only while they show. */
.sb__actions { display: none; }
.sb__thread:is(:hover, :focus-within, .is-menu) .sb__actions { display: flex; }
.sb__thread:is(:hover, :focus-within, .is-menu) .sb__calm { grid-column: 2; }
.is-two > .m-row__m { grid-column: 2 / -1; }
.is-two:is(:hover, :focus-within, .is-menu) > .m-row__m { grid-column: 2; }
.sb__rename { grid-column: 2 / -1; width: auto; margin: 0 -4px 0 -8px; }
/* The row keeps its height while its name is typed. */
.is-two.is-naming { align-items: center; padding-block: 0; }
.is-two.is-naming > :first-child { margin-top: 0; }
/* Reordering: the row being moved fades, a line shows where it will land. */
.is-dragging { opacity: 0.45; }
.is-drop-before::before, .is-drop-after::before { content: ''; position: absolute; z-index: 1; left: calc(8px + var(--d, 0) * 16px); right: 8px; height: 2px; border-radius: 1px; background: var(--accent); pointer-events: none; }
.is-drop-before::before { top: -1px; }
.is-drop-after::before { bottom: -1px; }
</style>
