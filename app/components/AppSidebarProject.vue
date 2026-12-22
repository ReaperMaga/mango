<script setup lang="ts">
import { Ellipsis, Focus, Layers, Plus } from 'lucide-vue-next'
import { envState, remotePlace } from '~/composables/envProjects'
import { activityWord, projectActivity } from '~/composables/projectActivity'
import { openOrchestrator } from '~/composables/orchestratorWords'
import { useSidebarRows } from '~/composables/sidebarRows'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { useWindows } from '~/stores/windows'
import { useWorkspace } from '~/stores/workspace'
import { baseName } from '~/utils/paths'
import { sidebarTeam } from '~/utils/sidebar'
import { vcsTerms } from '~/utils/vcs'
import type { ProjectInfo } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'

/**
 * A project's row: its folder and name, where it runs when that is not this computer, and at its end the most urgent
 * thing going on while its chats are folded. Its chats hang under it (AppSidebarChats).
 */
const props = defineProps<{
  project: ProjectInfo
  /** Its name, told apart from another open project of the same name. */
  identity: string
  expanded: boolean
  /** The only project in the sidebar: always open. */
  alone?: boolean
}>()
const emit = defineEmits<{ create: [] }>()

const ws = useWorkspace()
const threads = useThreads()
const orch = useOrchestrator()
const win = useWindows()
const rows = useSidebarRows()
const { t } = useI18n()

const path = computed(() => props.project.path)
const current = computed(() => ws.activeProjectPath === path.value)
const remote = computed(() => {
  const place = remotePlace(path.value)
  return place && { ...place, state: envState(place.hostId, place.instance) }
})
const activity = computed(() => (props.expanded ? null : activityWord(projectActivity([path.value]))))
/** Nothing going on, but its environment is not running: that is what to know. */
const trouble = computed(() => {
  const state = remote.value?.state
  if (!state || state.tone === 'ready' || state.tone === 'unknown') return null
  return { text: state.label, tone: state.tone === 'bad' ? 'is-fail' : '' }
})
const end = computed(() => activity.value ?? trouble.value)
const title = computed(() => {
  const r = remote.value
  return r ? [t('shell.titlebar.remoteFolder', { where: r.where, dir: r.dir }), r.state.label].join('\n') : path.value
})

const toggle = () => rows.fold(path.value, 'open', !props.expanded)
/** The project in view folds; another one comes into view first. */
function press() {
  if (props.alone) return
  if (current.value) toggle()
  else ws.setActiveProject(path.value)
}

/* ---------- its name, in place ---------- */
const naming = ref(false)
const name = ref('')
const field = ref<{ focus: () => void; select: () => void } | null>(null)
async function rename() {
  naming.value = true
  name.value = props.project.name
  await nextTick()
  field.value?.focus()
  field.value?.select()
}
function keepName() {
  if (!naming.value) return
  naming.value = false
  const v = name.value.trim()
  // Empty, or the folder's own name: back to automatic.
  ws.setProjectPref(path.value, { name: !v || v === baseName(remote.value?.dir ?? path.value) ? null : v })
}

/* ---------- its menu ---------- */
const menu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const counts = computed(() => {
  const run = orch.current(path.value)
  const settledRun = run ? sidebarTeam(orch.chatsOf(run.id), run.status).groupSettled : false
  return {
    settled: threads.forProject(path.value).filter(c => c.status === 'done').length + (settledRun ? 1 : 0),
    archived: threads.archivedFor(path.value).length,
  }
})
const items = computed<MenuItem[]>(() => {
  const { path: at, name: own, vcs, isGit } = props.project
  const terms = vcsTerms(vcs)
  const folds = ws.sidebarFolds[at]
  const only = ws.sidebarOnly === at
  /** Its settled or archived chats, shown under it or put away again. */
  const past = (id: 'settled' | 'archived', show: string, hide: string): MenuItem[] => {
    const on = !!folds?.[id]
    if (!counts.value[id]) return []
    return [{ label: on ? hide : show, aside: on ? undefined : String(counts.value[id]), onSelect: () => { rows.fold(at, id, !on); if (!on && !props.expanded) rows.fold(at, 'open', true) } }]
  }
  const blocked = win.moveBlocker(at)
  return [
    { label: t('shell.chat.new'), kbd: current.value ? ws.keyLabel('new-chat') : undefined, onSelect: () => emit('create') },
    ...(isGit && terms.worktrees
      ? [{ label: t('shell.chat.newInTerm', { term: terms.worktree }), kbd: current.value ? ws.keyLabel('new-chat-worktree') : undefined, onSelect: () => { ws.setActiveProject(at); threads.createAwaitingWorktree(at) } }]
      : []),
    { label: t('shell.sidebar.newRun'), onSelect: () => openOrchestrator(at, { enable: true }) },
    { label: only ? t('shell.sidebar.showAll') : t('shell.sidebar.showOnly', { name: own }), divider: true, onSelect: () => ws.showOnly(only ? null : at) },
    { label: t('shell.sidebar.rename'), onSelect: () => void rename() },
    ...past('settled', t('shell.sidebar.settledChats'), t('shell.sidebar.hideSettled')),
    ...past('archived', t('shell.sidebar.archivedChats'), t('shell.sidebar.hideArchived')),
    ...(ws.openProjects.length > 1 || win.isMain
      ? [{ label: t('shell.titlebar.openInNewWindow'), hint: blocked?.hint, disabled: !!blocked, divider: true, onSelect: () => win.openInNewWindow(at) }]
      : []),
    { label: t('shell.titlebar.projectSettings'), divider: !(ws.openProjects.length > 1 || win.isMain), onSelect: () => ws.openSettings('projects', at) },
    { label: t('shell.titlebar.closeProject', { name: own }), onSelect: () => ws.closeProject(at) },
  ]
})
</script>

<template>
  <div
    class="m-row sbp__row"
    :class="{ 'is-here': current }"
    :role="alone ? undefined : 'button'"
    :tabindex="alone ? undefined : 0"
    :aria-expanded="alone ? undefined : expanded"
    :aria-label="t('shell.sidebar.chatsIn', { name: identity })"
    :title="title"
    @click="press"
    @keydown.enter.self.prevent="press"
    @keydown.space.self.prevent="press"
    @contextmenu.prevent.stop="menu?.showAt($event.clientX, $event.clientY)"
  >
    <UiFolderIcon class="sbp__folder" @click.stop="alone || toggle()" />
    <UiInput
      v-if="naming"
      ref="field"
      v-model="name"
      row
      class="sbp__name"
      :aria-label="t('shell.sidebar.projectName')"
      @click.stop
      @keydown.enter.stop.prevent="keepName"
      @keydown.esc.stop.prevent="naming = false"
      @keydown.space.stop
      @blur="keepName"
    />
    <span v-else class="m-row__t sbp__t">
      <span class="m-name m-cut">{{ identity }}</span>
      <span v-if="remote" class="sbp__where"><Layers aria-hidden="true" /><span class="m-cut">{{ remote.label }}</span></span>
    </span>
    <span v-if="!naming" class="m-row__e">
      <span v-if="end" class="m-row__rest" :class="end.tone">{{ end.text }}</span>
      <span class="m-row__hover" @click.stop @keydown.stop>
        <UiIconButton v-if="!alone && ws.openProjects.length > 1" :label="t('shell.sidebar.showOnly', { name: identity })" @click="ws.showOnly(path)"><Focus /></UiIconButton>
        <UiIconButton :label="t('shell.sidebar.newInProject', { name: identity })" @click="emit('create')"><Plus /></UiIconButton>
        <UiMenu ref="menu" v-slot="{ toggle: show, open }" :items="items" :label="identity" placement="bottom-end" :width="264" :max-width="440">
          <UiIconButton :label="t('shell.sidebar.projectActions', { name: identity })" aria-haspopup="menu" :aria-expanded="open" @click="show()"><Ellipsis /></UiIconButton>
        </UiMenu>
      </span>
    </span>
  </div>
</template>

<style scoped>
.sbp__row { min-height: 32px; }
.sbp__folder { color: var(--fg-subtle); }
.is-here > .sbp__folder, .sbp__row:hover > .sbp__folder { color: var(--fg-muted); }
.sbp__t { align-items: center; }
.is-here .m-name { color: var(--fg); }
.sbp__where { display: flex; align-items: center; gap: 4px; flex: 0 1 auto; min-width: 32px; max-width: 45%; font-size: var(--text-xs); color: var(--fg-subtle); }
.sbp__where svg { width: 12px; height: 12px; stroke-width: 1.75; flex: none; }
.sbp__name { grid-column: 2 / -1; width: auto; margin: 0 -4px 0 -8px; }
</style>
