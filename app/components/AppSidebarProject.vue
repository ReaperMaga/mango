<script setup lang="ts">
import { Check, ChevronRight, FolderCog, FolderGit2, MoreHorizontal, Network, Plus, Server, X } from 'lucide-vue-next'
import { envState, remotePlace } from '~/composables/envProjects'
import { openOrchestrator } from '~/composables/orchestratorWords'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { vcsTerms } from '~/utils/vcs'
import type { ProjectInfo } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import type { sidebarActivity } from '~/utils/sidebar'

const props = defineProps<{
  project: ProjectInfo
  expanded: boolean
  identity: string
  activity: ReturnType<typeof sidebarActivity>
}>()
const emit = defineEmits<{ toggle: []; create: [] }>()
const ws = useWorkspace()
const threads = useThreads()
const { t } = useI18n()
const current = computed(() => ws.activeProjectPath === props.project.path)
/** Where a remote project runs: the instance or machine beside the name, the whole place and its state in the tooltip. */
const remote = computed(() => {
  const place = remotePlace(props.project.path)
  if (!place) return null
  const state = envState(place.hostId, place.instance)
  return { ...place, state, title: [t('shell.titlebar.remoteFolder', { where: place.where, dir: place.dir }), state.label] }
})
const menuLabel = computed(() => t('shell.sidebar.projectActions', { name: props.identity }))
const summary = computed(() => {
  const { waiting, failed, running } = props.activity
  return [
    waiting && t('shell.sidebar.waitingCount', waiting),
    failed && t('shell.sidebar.failedCount', failed),
    running && t('shell.sidebar.runningCount', running),
  ].filter(Boolean)
})
const menu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const items = computed<MenuItem[]>(() => {
  const { path, name, vcs, isGit } = props.project
  const terms = vcsTerms(vcs)
  const actions: MenuItem[] = [{ label: t('shell.chat.new'), icon: Plus, onSelect: () => emit('create') }]
  if (isGit && terms.worktrees) actions.push({
    label: t('shell.chat.newInTerm', { term: terms.worktree }), icon: FolderGit2,
    onSelect: () => {
      ws.setActiveProject(path)
      threads.createAwaitingWorktree(path)
    },
  })
  actions.push({ label: t('orchestrator.name'), hint: t('orchestrator.newHint'), icon: Network, onSelect: () => openOrchestrator(path, { enable: true }) })
  return [
    ...actions,
    { divider: true, label: t('shell.titlebar.projectSettings'), icon: FolderCog, onSelect: () => ws.openSettings('projects', path) },
    { label: t('shell.titlebar.closeProject', { name }), icon: X, onSelect: () => ws.closeProject(path) },
  ]
})
</script>

<template>
  <div class="project" @contextmenu.prevent.stop="menu?.showAt($event.clientX, $event.clientY)">
    <button type="button" class="project__action" :aria-expanded="expanded" :aria-label="t('shell.sidebar.chatsIn', { name: identity })" @click="emit('toggle')">
      <ChevronRight class="project__caret" :class="{ expanded }" />
    </button>
    <button
      type="button" class="project__name" :aria-current="current || undefined"
      :title="[...(remote?.title ?? [project.path]), ...summary].join('\n')" @click="ws.setActiveProject(project.path)"
    >
      <UiProjectBadge size="sm" :name="project.name" :path="project.path" :hue="ws.projectPrefs[project.path]?.color" />
      <span class="project__label">{{ identity }}</span>
      <span v-if="remote" class="project__remote" :class="`is-${remote.state.tone}`">
        <Server aria-hidden="true" /><span class="project__remote-where" aria-hidden="true">{{ remote.label }}</span>
        <span class="sr-only">{{ t('shell.titlebar.remote', { where: remote.where }) }}</span>
      </span>
      <Check v-if="current" class="project__check" />
      <span v-if="!expanded && summary.length" class="project__activity" :class="{ waiting: activity.waiting, failed: !activity.waiting && activity.failed }">
        <span aria-hidden="true">{{ summary[0] }}</span><span class="sr-only">{{ summary.join(', ') }}</span>
      </span>
    </button>
    <UiMenu ref="menu" v-slot="{ toggle, open }" :items="items" :label="identity" placement="bottom-end" :width="260" :max-width="440">
      <button type="button" class="project__action project__more" :class="{ open }" aria-haspopup="menu" :aria-expanded="open" :aria-label="menuLabel" :title="menuLabel" @click="toggle"><MoreHorizontal /></button>
    </UiMenu>
    <button type="button" class="project__action" :title="t('shell.sidebar.newInProject', { name: identity })" :aria-label="t('shell.sidebar.newInProject', { name: identity })" @click="emit('create')"><Plus /></button>
  </div>
</template>

<style scoped>
.project { display: flex; align-items: center; height: var(--space-8); color: var(--fg-subtle); }
.project button { border-radius: var(--radius-xs); }
.project button:hover { color: var(--fg); background: var(--bg-hover); }
.project svg { width: 15px; height: 15px; flex: none; }
.project__action { display: grid; place-items: center; flex: none; width: var(--space-6); height: var(--space-6); }
.project__more { opacity: 0; }
.project:hover .project__more, .project:focus-within .project__more, .project__more.open { opacity: 1; }
.project__caret { transition: transform var(--dur-fast) var(--ease-out); }
.project__caret.expanded { transform: rotate(90deg); }
.project__name {
  min-width: 0;
  flex: 1;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 100%;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--fg-muted);
}
.project__name[aria-current] { color: var(--fg); }
.project__check { color: var(--accent-ink); }
.project__label, .project__activity { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
/* A remote project: the server mark and the instance (or machine) it runs in, quieter than the name.
   The name gives way first: the place stays readable unless it is very long itself. */
.project__remote {
  flex: none;
  max-width: 40%;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--fg-faint);
}
.project .project__remote svg { width: 13px; height: 13px; stroke-width: 1.85; }
.project__remote.is-bad svg { color: var(--ripe-error-fg); }
.project__remote-where { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.project__activity { margin-left: auto; font-size: var(--text-xs); font-weight: 500; color: var(--ripe-running-fg); }
.project__activity.waiting { color: var(--ripe-waiting-fg); }
.project__activity.failed { color: var(--ripe-error-fg); }
</style>
