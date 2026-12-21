<script setup lang="ts">
import { importChat, lastRequest } from '~/composables/orchestratorImport'
import { Network } from 'lucide-vue-next'
import { pluginMenuItems } from '~/plugin-host/menus'
import { defineComponent, h } from 'vue'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, CircleCheck, FolderGit2, FolderMinus, MoreHorizontal, Pencil, Trash2, Columns2, AppWindow } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads, isBusy } from '~/stores/threads'
import { AGENTS, displayStatus, hasUnreadResult, waitingFor, type Thread } from '~/types/chat'
import { shortAgo } from '~/utils/time'
import { stateOf } from '~/utils/linkState'
import { itemNumber } from '~/utils/forge'
import type { MenuItem } from '~/types/ui'
import { worktreeName } from '~/utils/worktrees'
import { chatTitle, toolLabel } from '~/utils/chatTexts'
import { activeResponse } from '~/utils/replies'
import { baseName } from '~/utils/paths'
import { vcsTerms } from '~/utils/vcs'
import { useWindows } from '~/stores/windows'
import RipenessDot from '~/components/ui/RipenessDot.vue'
import { useSidebarRows } from '~/composables/sidebarRows'

/**
 * One chat's row in the sidebar. Its own component so that a change to one chat (a streamed reply moves its
 * time, its status) re-renders that row only, not the whole list. What changes on a click (the chat in view,
 * a drag) the row reads for itself, for the same reason (`composables/sidebarRows.ts`). Dragging is the
 * sidebar's: the row reports the press that may start one, and its opening is the sidebar's to allow (the
 * click that ends a drag is not a click).
 */
const props = defineProps<{
  chat: Thread
  /** The section the row is in: a drag reorders within it. */
  group: string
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
/** Unity VCS branches are long paths; the chip shows their last part (`/main/task/fix` → `fix`). */
const chipBranch = (b: string) => (b.startsWith('/') ? b.slice(b.lastIndexOf('/') + 1) : b)

/**
 * The pull request or merge request (or, without one, the issue) the chat is linked to, for the mark on its row:
 * the newest one, plus how many others there are.
 */
const linkMark = computed(() => {
  const links = props.chat.links
  if (!links?.length) return null
  const main = [...links].reverse().find(l => l.kind === 'pr') ?? links[links.length - 1]!
  const state = stateOf(main.kind, main.state, null, main.provider)
  const others = links.length - 1
  const what = `${state.noun} ${itemNumber(main)}${main.state ? `, ${state.word}` : ''}`
  return {
    number: itemNumber(main),
    icon: state.icon,
    tone: state.tone,
    others,
    label: `${what}${main.title ? `: ${main.title}` : ''}${others ? ` ${t('shell.sidebar.andMore', { n: others })}` : ''}`,
  }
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

/**
 * The meta line: what the chat is doing when it is doing something (in its state's colour),
 * otherwise who it is with. The group heading already says the status.
 */
const meta = computed<{ text: string; tone: 'waiting' | 'running' | 'error' | 'quiet'; named: boolean }>(() => {
  const chat = props.chat
  const live = threads.live[chat.id]
  const background = live?.tasks.filter(x => x.status === 'running').length ?? 0
  switch (shown.value) {
    case 'waiting': return { text: t(waitingFor(chat) === 'answer' ? 'shell.chat.needsAnswer' : 'shell.chat.needsApproval'), tone: 'waiting', named: false }
    case 'working':
      if (chat.status === 'running') {
        if (background) return { text: live?.idle ? t('shell.sidebar.waitingOnTasks', background) : t('shell.sidebar.inBackground', { n: background }), tone: 'running', named: false }
        return { text: currentTool(chat) ?? t('shell.chat.working'), tone: 'running', named: false }
      }
      if (chat.status === 'queued') return { text: t('shell.chat.starting'), tone: 'quiet', named: false }
      return { text: agentName.value, tone: 'quiet', named: true }
    case 'error': return { text: failure(chat), tone: 'error', named: false }
    default: return { text: agentName.value, tone: 'quiet', named: true }
  }
})

/* ---------- inline rename ---------- */
const renaming = ref(false)
const renameText = ref('')
const renameField = ref<HTMLInputElement | null>(null)
async function startRename() {
  renaming.value = true
  renameText.value = props.chat.title
  await nextTick()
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
    // Status: one of a set, the check on the left and each status's own mark on the right.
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
    class="sb__thread"
    :class="{
      'is-archived': chat.archived,
      'is-current': current,
      'is-visible': visible,
      'is-unseen': !chat.seen,
      'is-dragging': dragging,
      'is-drop-before': drop === 'before',
      'is-drop-after': drop === 'after',
      'is-menu-open': menuOn,
    }"
    role="button"
    tabindex="0"
    :data-thread-id="chat.id"
    :data-group="group"
    @pointerdown="onPointerDown"
    @keydown.alt.up.prevent="threads.move(chat.id, -1)"
    @keydown.alt.down.prevent="threads.move(chat.id, 1)"
    @click="rows.open(chat)"
    @keydown.enter.prevent="rows.open(chat)"
    @dblclick="startRename()"
    @contextmenu.prevent="openContextMenu"
  >
    <UiRipenessDot :status="chat.archived ? 'archived' : chat.status" :unseen="hasUnreadResult(chat) || (!chat.archived && !chat.seen && chat.status === 'waiting')" />
    <input
      v-if="renaming"
      ref="renameField"
      v-model="renameText"
      class="sb__rename"
      :aria-label="t('shell.sidebar.chatTitle')"
      @click.stop
      @keydown.enter.prevent="commitRename"
      @keydown.esc.prevent="renaming = false"
      @blur="commitRename"
    >
    <span v-else class="sb__titleline">
      <component
        :is="linkMark.icon"
        v-if="linkMark"
        class="sb__link-icon"
        :class="`is-${linkMark.tone}`"
        aria-hidden="true"
      />
      <span class="sb__title">{{ chatTitle(chat.title) }}</span>
    </span>
    <span class="sb__time tabular">{{ shortAgo(chat.updatedAt, rows.now.value) }}</span>
    <span class="sb__subline">
      <UiAgentIcon :agent="chat.agent" class="sb__agent" />
      <span class="sb__sub" :class="`is-${meta.tone}`" :title="meta.tone === 'quiet' ? undefined : meta.text">{{ meta.text }}<span v-if="!meta.named" class="sr-only">, {{ agentName }}</span></span>
      <span v-if="chat.worktree" class="sb__wt" :title="`${t('shell.sidebar.ownTerm', { term, path: chat.worktree })}${chat.branch ? `\n${t('shell.sidebar.branch', { branch: chat.branch })}` : ''}`">
        <FolderGit2 aria-hidden="true" /><span class="sb__wt-name">{{ chat.branch ? chipBranch(chat.branch) : worktreeName(chat.worktree) }}</span>
        <span class="sr-only">{{ t('shell.sidebar.inTerm', { term, name: worktreeName(chat.worktree) }) }}</span>
      </span>
      <span v-else-if="chat.awaitingWorktree" class="sb__wt" :title="t('shell.sidebar.awaiting', { term })">
        <FolderGit2 aria-hidden="true" /><span class="sr-only">{{ t('shell.sidebar.awaitingShort', { term }) }}</span>
      </span>
      <span v-if="linkMark" :key="linkMark.number" class="sb__link tabular" :class="`is-${linkMark.tone}`" :title="linkMark.label">
        {{ linkMark.number }}<span v-if="linkMark.others" class="sb__link-more">+{{ linkMark.others }}</span>
        <span class="sr-only">, {{ linkMark.label }}</span>
      </span>
    </span>
    <div class="sb__actions" @click.stop @dblclick.stop>
      <UiIconButton
        v-if="chat.archived"
        size="sm"
        :label="t('shell.chat.unarchive')"
        @click.stop="threads.unarchive(chat.id)"
      >
        <ArchiveRestore />
      </UiIconButton>
      <UiIconButton
        v-else
        size="sm"
        :label="busy ? t('shell.chat.stillWorking') : chat.status === 'done' ? t('shell.chat.markWorking') : t('shell.chat.markSettled')"
        :active="chat.status === 'done'"
        :disabled="busy"
        @click.stop="threads.setStatus(chat.id, chat.status === 'done' ? 'working' : 'done')"
      >
        <CircleCheck />
      </UiIconButton>
      <UiMenu ref="menu" :items="menuItems" placement="bottom-end" :width="220" :label="t('shell.chat.actions')" @closed="menuOn = false">
        <template #default="{ open, toggle }">
          <UiIconButton size="sm" :label="t('shell.chat.actions')" @click.stop="toggleMenu(open, toggle)"><MoreHorizontal /></UiIconButton>
        </template>
      </UiMenu>
    </div>
  </div>
</template>

<style scoped>
/* Dot, title and time on the first line; under them the agent and what the chat is doing. Inset rows, rounded. */
.sb__thread {
  position: relative;
  display: grid;
  grid-template-columns: 12px minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 9px;
  row-gap: 1px;
  min-height: 44px;
  padding: 6px var(--space-2) 6px 9px;
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}
.sb__thread:hover { background: var(--bg-hover); }
.sb__thread:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
/* Reordering: the row being moved fades, an accent line shows where it will land. */
.sb__thread.is-dragging { opacity: 0.45; }
.sb__thread.is-drop-before::before, .sb__thread.is-drop-after::after {
  content: '';
  position: absolute;
  left: 4px;
  right: 4px;
  height: 2px;
  border-radius: var(--radius-pill);
  background: var(--paint-accent);
  pointer-events: none;
}
.sb__thread.is-drop-before::before { top: -1.5px; }
.sb__thread.is-drop-after::after { bottom: -1.5px; }
.sb__thread.is-visible { background: var(--bg-hover); }
.sb__thread.is-current { background: var(--bg-active); }
/* The row whose menu is open (right-click or its dots) stays marked until the menu closes. */
.sb__thread.is-menu-open { background: var(--bg-active); }
.sb__thread .ripe { grid-column: 1; grid-row: 1; justify-self: center; }
.sb__title {
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.35;
}
/* A result nobody has looked at yet: a heavier title (and the dot's own mark). */
.sb__thread.is-unseen .sb__title { font-weight: 600; word-spacing: 0.05em; }
.sb__subline { grid-column: 2 / 4; grid-row: 2; display: flex; align-items: center; gap: 6px; min-width: 0; }
.sb__subline .sb__sub { flex: 0 1 auto; min-width: 0; }
.sb__agent { flex: none; width: 12px; height: 12px; color: var(--fg-subtle); }
/* The pull request the chat is linked to: its state as the icon's colour, the number in quiet ink. */
.sb__link {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
  font-size: var(--text-2xs);
  line-height: 1.35;
  color: var(--fg-subtle);
}
/* A linked chat leads its title with the pull request's icon, in its state's mark grade. */
.sb__titleline { grid-column: 2; grid-row: 1; display: flex; align-items: center; gap: 5px; min-width: 0; }
.sb__titleline .sb__title { min-width: 0; }
.sb__link-icon { flex: none; width: 13px; height: 13px; stroke-width: 1.9; color: var(--fg-faint); }
.sb__link-icon.is-running { color: var(--ripe-running); }
.sb__link-icon.is-queued { color: var(--ripe-queued); }
.sb__link-icon.is-done { color: var(--ripe-done); }
.sb__link-icon.is-error { color: var(--ripe-error); }
.sb__link-more { margin-left: 2px; color: var(--fg-faint); }
/* A chat with its own worktree: its branch at the right of the meta line, cut short before the status is. */
.sb__wt {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 55%;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: var(--text-2xs);
  line-height: 1.35;
  color: var(--fg-subtle);
}
.sb__wt svg { flex: none; width: 11px; height: 11px; stroke-width: 1.9; }
.sb__wt-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sb__wt + .sb__link { margin-left: 0; }
.sb__thread.is-current .sb__wt { color: var(--fg-muted); }
.sb__thread.is-current .sb__link { color: var(--fg-muted); }
/* What the chat is doing, in its state's text grade: needs you, working, failed; quiet otherwise. */
.sb__sub { font-size: var(--text-xs); color: var(--fg-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.35; }
.sb__sub.is-waiting { color: var(--ripe-waiting-fg); font-weight: 500; }
.sb__sub.is-running { color: var(--ripe-running-fg); }
.sb__sub.is-error { color: var(--ripe-error-fg); font-weight: 500; }
.sb__thread.is-visible .sb__sub.is-quiet,
.sb__thread.is-visible .sb__time { color: var(--fg-subtle); }
.sb__time { grid-column: 3; grid-row: 1; font-size: var(--text-xs); color: var(--fg-faint); }
.sb__actions {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: 1px;
  padding: 1px;
  border-radius: var(--radius-sm);
  background: var(--bg-raised);
  box-shadow: 0 0 0 1px var(--line-soft);
  opacity: 0;
}
.sb__thread:hover .sb__actions, .sb__actions:focus-within, .sb__actions:has(.menu.is-open) { opacity: 1; }
.sb__thread:hover .sb__time { visibility: hidden; }
.sb__actions :deep(.icon-btn.is-active) { background: none; color: var(--ripe-done-fg); }
.sb__actions :deep(.icon-btn.is-active:hover) { background: var(--bg-hover); }

.sb__thread.is-archived .sb__title { color: var(--fg-subtle); }

.sb__rename {
  grid-column: 2;
  grid-row: 1;
  width: 100%;
  height: 20px;
  padding: 0 4px;
  margin-left: -4px;
  font-size: var(--text-sm);
  background: var(--bg-inset);
  border: 1px solid var(--accent-line);
  border-radius: var(--radius-xs);
}
</style>
