<script setup lang="ts">
import { Activity, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, CodeXml, History, MessageSquare, Pencil } from 'lucide-vue-next'
import type { RunPerson } from '~/composables/runPeople'
import type { RunData } from '~/composables/runWorkspace'
import { stepDot, useStepWords } from '~/composables/runStepWords'
import { useThreads } from '~/stores/threads'
import { useOrchestrator } from '~/stores/orchestrator'
import { officeAgents } from '~/utils/officeLayout'
import { officeActivity } from '~/utils/officeActivity'
import { dockQuestion } from '~/utils/runDock'
import { scrubText } from '~/utils/runGraph'
import { shortAgo, useNow } from '~/utils/time'

const props = defineProps<{ data: RunData; people: RunPerson[]; editable: boolean }>()
const { t, who, eventText, phaseName, roleText, fullTitle, personaFocus } = useStepWords(() => props.data)
const threads = useThreads()
const orch = useOrchestrator()
const ui = runView(props.data.run)
const now = useNow(15_000)
const run = computed(() => props.data.run)
const folded = reactive(new Set<string>())
const members = computed(() => {
  const appearance = officeAgents(props.people)
  return props.people.map((p, i) => ({ ...p, face: appearance[i]!, label: who(p.id) }))
})
const groups = computed(() => (['lead', 'worker', 'reviewer'] as const).map(role => ({
  role, members: members.value.filter(p => p.role === role),
})).filter(group => group.members.length))
const order = computed(() => groups.value.flatMap(g => g.members))
const current = computed(() => order.value.find(p => p.id === ui.desk))
const focus = computed(() => {
  const persona = run.value.personas.find(p => p.id === ui.desk)
  return persona && scrubText(personaFocus(persona), 240)
})
const activity = computed(() => officeActivity(run.value.events, ui.desk).map(e => ({
  at: e.at,
  member: members.value.find(p => p.id === e.persona),
  summary: [eventText(e), e.phase !== undefined && phaseName(run.value.phases[e.phase])].filter(Boolean).join(' · '),
})))
const canWrite = computed(() => current.value && orch.canMessage(run.value.id)
  && (run.value.format === 2 || current.value.role === 'lead') && !dockQuestion(run.value)
  && !ui.text && !ui.files.length && !ui.asking && !ui.about)

async function message() {
  const recipient = current.value
  if (!recipient || !canWrite.value) return
  showRun(run.value)
  await nextTick()
  if (canWrite.value && current.value?.id === recipient.id) {
    writeTo(run.value, { to: recipient.role === 'lead' ? '' : recipient.id })
  }
}
function visit(id: string) {
  ui.desk = id
  showRun(run.value)
}
function step(by: number) {
  const list = order.value
  const i = list.findIndex(p => p.id === ui.desk)
  visit(list[(i + by + list.length) % list.length]!.id)
}
</script>

<template>
  <template v-if="current">
    <div class="m-head">
      <UiButton variant="ghost" size="sm" @click="ui.desk = null"><ArrowLeft />{{ t('orchestrator.overview.team') }}</UiButton>
      <span v-if="order.length > 1" class="m-head__e">
        <UiIconButton :label="t('teamUI.office.previous')" @click="step(-1)"><ChevronLeft /></UiIconButton>
        <UiIconButton :label="t('teamUI.office.next')" @click="step(1)"><ChevronRight /></UiIconButton>
      </span>
    </div>
    <div class="m-row is-two desk">
      <span class="desk__face"><OrchestratorOfficeFace :agent="current.face" /></span>
      <span class="m-row__m">
        <span class="m-row__t m-name m-cut">{{ current.label }}</span>
        <span class="m-row__s">{{ roleText(current.role) }} · {{ current.about }}</span>
      </span>
      <UiRipenessDot :status="current.dot" />
    </div>
    <p v-if="focus" class="m-note m-second selectable">{{ focus }}</p>
    <p class="m-note" :class="current.live?.tone">{{ current.status }}</p>
    <button v-if="current.latest" type="button" class="m-row" :title="fullTitle(current.latest)" @click="selectStep(run, current.latest.id)">
      <UiRipenessDot :status="stepDot(current.latest.state)" />
      <span class="m-cut">{{ fullTitle(current.latest) }}</span>
      <ChevronRight />
    </button>
    <div class="m-acts desk__actions">
      <UiButton v-if="current.chat" size="sm" @click="threads.show(current.chat)"><MessageSquare />{{ t('runUI.chat') }}</UiButton>
      <UiButton v-if="canWrite" size="sm" @click="message">{{ t('teamUI.office.message') }}</UiButton>
      <UiIconButton v-if="editable && !current.group" :label="t('orchestrator.setup.edit', { name: current.label })" @click="ui.person = current.id"><Pencil /></UiIconButton>
    </div>
  </template>
  <template v-else>
    <div class="m-head"><h3>{{ t('orchestrator.overview.team') }}</h3>{{ people.length }}</div>
    <section v-for="group in groups" :key="group.role" :aria-label="roleText(group.role)">
      <button
        v-if="group.role !== 'lead'" type="button" class="m-head desk__group" :aria-expanded="!folded.has(group.role)"
        @click="folded.has(group.role) ? folded.delete(group.role) : folded.add(group.role)"
      >
        <CodeXml v-if="group.role === 'worker'" /><ClipboardCheck v-else />
        <b>{{ t(group.role === 'worker' ? 'teamUI.office.workers' : 'teamUI.office.reviewers') }}</b>
        {{ group.members.length }}<ChevronRight v-if="folded.has(group.role)" /><ChevronDown v-else />
      </button>
      <template v-if="!folded.has(group.role)">
        <button
          v-for="p in group.members" :key="p.id" type="button" class="m-row is-two desk"
          :title="[p.label, p.about, p.activity].join('\n')" @click="visit(p.id)"
        >
          <span class="desk__face"><OrchestratorOfficeFace :agent="p.face" /></span>
          <span class="m-row__m">
            <span class="m-row__t"><b class="m-cut">{{ p.label }}</b><span v-if="p.role === 'lead' && p.label !== roleText(p.role)" class="m-small m-quiet">{{ roleText(p.role) }}</span></span>
            <span class="m-row__s" :class="p.live?.tone">{{ p.activity }}</span>
          </span>
          <UiRipenessDot :status="p.dot" />
        </button>
      </template>
    </section>
  </template>
  <template v-if="activity.length">
    <div class="m-gap" />
    <div class="m-head">
      <Activity /><h3>{{ t('teamUI.office.activity') }}</h3>
      <span class="m-head__e"><UiIconButton :label="t('teamUI.menu.log')" @click="ui.dialog = 'log'"><History /></UiIconButton></span>
    </div>
    <div v-for="(item, i) in activity" :key="i" class="m-row is-two" :title="item.summary">
      <span v-if="item.member" class="desk__mini"><OrchestratorOfficeFace :agent="item.member.face" /></span>
      <Activity v-else />
      <span class="m-row__m"><span class="m-row__t m-name m-cut">{{ item.member?.label ?? t('orchestrator.name') }}</span><span class="m-row__s">{{ item.summary }}</span></span>
      <span class="m-row__e">{{ shortAgo(item.at, now) }}</span>
    </div>
  </template>
</template>

<style scoped>
.desk { grid-template-columns: 32px minmax(0, 1fr) 16px; }
.desk .m-row__t { color: var(--fg); }
.desk__mini { display: flex; width: 16px; height: 16px; }
.desk__face { display: flex; width: 32px; height: 32px; }
.desk__group { margin-top: 8px; }
.desk__group:hover { color: var(--fg); background: var(--bg-hover); }
.desk__actions { flex-wrap: wrap; margin: 8px; }
</style>
