<script setup lang="ts">
import { waitingFor, type Thread } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { useOrchestrator } from '~/stores/orchestrator'
import { openRun, projectRunAt, runLine, sliceAsking } from '~/composables/projectRun'
import { titleOf } from '~/utils/orchestration'
import { redactCredentials } from '~/utils/runRedaction'
import { shortAgo, useNow } from '~/utils/time'
import { baseName } from '~/utils/paths'
import UiRipenessDot from '~/components/ui/RipenessDot.vue'

/**
 * What waits for the person, in every project: chats with an approval or a question, and runs that need them. A run of
 * slices opens its page, where that stands at the top; one of the earlier kind opens the dialog of its decisions.
 * One thing opens at once; several open a list first. Nothing is shown while nothing waits.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const orch = useOrchestrator()
const now = useNow(30_000)

/** Runs of slices in the projects open here. */
const sliced = computed(() => ws.openProjects.flatMap((p) => {
  const at = projectRunAt(p.path)
  const line = at?.kind === 'slices' ? runLine(at, now.value) : null
  return at?.kind === 'slices' && line?.needs ? [{ at, line, asking: sliceAsking(at.run).map(who => at.run.chats[who]!) }] : []
}))
/** Sub-agent chats belong to their parent's run, and what a run's chats ask is counted with the run. */
const chats = computed(() => {
  const counted = new Set(sliced.value.flatMap(x => x.asking))
  return threads.threads.filter(c => !c.archived && !c.parentId && c.status === 'waiting' && !counted.has(c.id))
})
const runs = computed(() => orch.runs.filter(run => !run.archived)
  .map(run => ({ run, n: run.decisions?.filter(d => d.status === 'pending').length ?? 0 }))
  .filter(x => x.n))
const count = computed(() => chats.value.length + runs.value.reduce((sum, x) => sum + x.n, 0) + sliced.value.reduce((sum, x) => sum + x.line.needs, 0))

const projectName = (path: string) => ws.openProjects.find(p => p.path === path)?.name ?? baseName(path)
function openChat(c: Thread) {
  if (c.projectPath !== ws.activeProjectPath) ws.setActiveProject(c.projectPath)
  threads.show(c.id)
}
const Dot = () => h(UiRipenessDot, { status: 'waiting' })
const items = computed<MenuItem[]>(() => [
  ...runs.value.map(({ run, n }) => ({
    label: redactCredentials(titleOf(run)),
    hint: `${t('shell.activity.decisions', n)} · ${projectName(run.projectPath)}`,
    icon: Dot,
    onSelect: () => showDecisionInbox(run.id),
  })),
  ...sliced.value.map(({ at, line }) => ({
    label: line.title,
    hint: `${line.text} · ${projectName(line.projectPath)}`,
    icon: Dot,
    onSelect: () => openRun(at),
  })),
  ...chats.value.map(c => ({
    label: chatTitle(c.title),
    hint: `${t(waitingFor(c) === 'answer' ? 'shell.chat.needsAnswer' : 'shell.chat.needsApproval')} · ${projectName(c.projectPath)}`,
    aside: shortAgo(c.updatedAt, now.value),
    icon: Dot,
    onSelect: () => openChat(c),
  })),
])
</script>

<template>
  <UiMenu v-if="count" :items="items" :width="320" placement="bottom-end" :label="t('shell.activity.title')">
    <template #default="{ toggle, open }">
      <UiButton
        variant="ghost"
        size="sm"
        :title="items.length === 1 ? items[0]!.label : undefined"
        :aria-haspopup="items.length > 1 ? 'menu' : undefined"
        :aria-expanded="items.length > 1 ? open : undefined"
        @click="items.length === 1 ? items[0]!.onSelect?.() : toggle()"
      >
        <span class="is-wait">{{ t('shell.activity.needs', count) }}</span>
      </UiButton>
    </template>
  </UiMenu>
</template>
