<script setup lang="ts">
import { ChevronDown, Ellipsis } from 'lucide-vue-next'
import type { PermissionMode } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import type { SliceRun, SliceSettings } from '~/types/slices'
import { LIMITS } from '~/slices/contract'
import { branchFrom, setupProblem, validBranch } from '~/slices/view'
import { call } from '~/composables/useBackend'
import { useEffortLevels } from '~/composables/effortLevels'
import { useSlices } from '~/stores/slices'
import { useOrchestrator } from '~/stores/orchestrator'
import { useWorkspace } from '~/stores/workspace'
import { isEnvPath } from '~/utils/envPath'

/** A run before it starts: the goal in the page's one box, and under it one quiet line of how it goes about it. */
const props = defineProps<{ run: SliceRun; active: boolean }>()
const emit = defineEmits<{ history: [] }>()
const slices = useSlices()
const ws = useWorkspace()
const orch = useOrchestrator()
const { t, real, chosen, full, model } = useSliceWords(() => props.run.projectPath)
const uid = useId()
const page = slicePage(props.run.id)
const path = computed(() => props.run.projectPath)
const settings = computed(() => props.run.settings)
const set = (patch: Partial<SliceSettings>) => slices.edit(props.run.id, { settings: patch })

const goal = computed({ get: () => props.run.goal, set: value => slices.edit(props.run.id, { goal: value }) })
const files = computed({ get: () => props.run.attachments ?? [], set: attachments => slices.edit(props.run.id, { attachments }) })
const box = ref<{ focus(): void }>()
watch(() => props.active, on => { if (on) void nextTick(() => box.value?.focus()) }, { immediate: true })

/* ---------- what the folder is like ---------- */
const look = computed(() => slices.looks[path.value])
watch([path, () => props.active], ([p, on]) => { if (on) void slices.look(p) }, { immediate: true })
watch(() => ws.settings, open => { if (!open) void slices.look(path.value) })
const problem = computed(() => setupProblem(look.value, settings.value))
const solving = ref(false)
async function solve() {
  if (solving.value || !problem.value) return
  page.error = ''
  if (problem.value === 'detached') return nameBranch()
  if (problem.value === 'empty' || problem.value === 'busy') return ws.openTool('changes')
  solving.value = true
  try {
    if (problem.value === 'no-git') await call('git_init', { path: path.value })
    await slices.look(path.value)
  } catch (e) { page.error = String(e) } finally { solving.value = false }
}

/* ---------- starting ---------- */
const busy = ref(false)
const asked = ref(false)
const starting = computed(() => slices.busy[props.run.id] === 'starting')
async function start() {
  if (busy.value || starting.value || problem.value) return
  page.error = ''
  asked.value = !goal.value.trim()
  if (asked.value) return box.value?.focus()
  // The box of the run's page comes in this one's place.
  page.focus = true
  try { await slices.start(props.run.id) } catch (e) {
    page.focus = false
    page.error = e instanceof Error ? e.message : String(e)
  }
}
/** The one line under the box: what went wrong, what is in the way, or what is good to know. */
const trouble = computed(() => page.error || slices.trouble[props.run.id] || (asked.value && !goal.value.trim() ? t('slices.setup.noGoal') : ''))
const note = computed(() => [
  look.value?.dirty ? t('slices.setup.dirty', { n: look.value.dirty }, look.value.dirty) : '',
  isEnvPath(path.value) ? t('slices.setup.remote') : '',
].filter(Boolean).join(' '))

/* ---------- the quiet line ---------- */
const naming = ref(false)
const name = ref('')
function nameBranch() {
  name.value = settings.value.newBranch ?? branchFrom(goal.value)
  naming.value = true
}
function useBranch() {
  if (!validBranch(name.value.trim())) return
  set({ newBranch: name.value.trim() })
  naming.value = false
}
const into = computed(() => settings.value.newBranch ?? look.value?.branch ?? '')
const intoItems = computed<MenuItem[]>(() => [
  ...(look.value?.branch ? [{ label: look.value.branch, labelMono: true, hint: t('slices.setup.current'), check: 'radio' as const, checked: !settings.value.newBranch, onSelect: () => set({ newBranch: null }) }] : []),
  { label: settings.value.newBranch ?? t('slices.setup.newBranch'), labelMono: !!settings.value.newBranch, hint: t('slices.setup.newBranchHint'), check: 'radio', checked: !!settings.value.newBranch, onSelect: nameBranch },
])
const atOnce = computed<MenuItem[]>(() => Array.from({ length: LIMITS.atOnce }, (_, i): MenuItem => ({
  label: t('slices.setup.atOnce', { n: i + 1 }, i + 1), check: 'radio', checked: settings.value.atOnce === i + 1, onSelect: () => set({ atOnce: i + 1 }),
})))
const planner = ref<{ toggle(at: HTMLElement): void }>()
const more = ref<{ $el: HTMLElement } | null>(null)
const plannerChoice = computed(() => settings.value.planner ?? settings.value.builder)
const asBuilder = computed(() => ({ name: t('slices.setup.plannerSame'), now: full(settings.value.builder), on: !settings.value.planner }))
const plannerEffort = useEffortLevels(() => ({ where: path.value, ...plannerChoice.value }), effort => set({ planner: { ...plannerChoice.value, effort } }))
const plannerLevels = ref<{ showAt(x: number, y: number): void } | null>(null)
/** Who plans, and how hard it thinks, are rows of the menu behind this button. Each opens a menu where that one was, which gives the button the focus back. */
function fromMore(show: (button: HTMLElement) => void) {
  const button = more.value?.$el.querySelector('button')
  button?.focus({ preventScroll: true })
  if (button) show(button)
}
const choosePlanner = () => fromMore(button => planner.value?.toggle(button))
const choosePlannerEffort = () => fromMore((button) => {
  const at = button.getBoundingClientRect()
  plannerLevels.value?.showAt(at.right - 304, at.bottom + 4)
})
/** What its agents may do without asking. Nobody answers an approval in an environment, so there is nothing to choose there. */
const MODES = ['auto', 'edits', 'ask'] as const satisfies readonly PermissionMode[]
const modes = computed<MenuItem[]>(() => MODES.map((mode): MenuItem => ({
  label: t(`general.modes.${mode}.label`), hint: t(`chat.run.modes.${mode}`), check: 'radio', checked: settings.value.mode === mode,
  onSelect: () => set({ mode, ...(mode === 'auto' ? {} : { askFirst: true }) }),
})))
const earlier = computed(() => orch.archivedFor(path.value).length + slices.earlier(path.value).length)
const menu = computed<MenuItem[]>(() => [
  // Without full rights the plan always waits: then there is nothing to choose.
  ...(settings.value.mode === 'auto' ? [{ label: t('slices.setup.askFirst'), hint: t('slices.setup.askFirstHint'), check: 'checkbox' as const, checked: settings.value.askFirst, onSelect: () => set({ askFirst: !settings.value.askFirst }) }] : []),
  { label: t('slices.setup.planner'), aside: settings.value.planner ? chosen(settings.value.planner) : t('slices.setup.plannerSame'), onSelect: choosePlanner },
  ...(settings.value.planner && plannerEffort.rows.value.length ? [{ label: t('chat.effort.title'), aside: plannerEffort.word.value, onSelect: choosePlannerEffort }] : []),
  { label: t('slices.rules.open'), divider: true, onSelect: () => { rules.value = true } },
])
const rules = ref(false)
/** The keyboard is back where the window was opened from. */
async function closeRules() {
  rules.value = false
  await nextTick()
  more.value?.$el.querySelector('button')?.focus()
}
</script>

<template>
  <div class="su">
    <div class="m-col su__c">
      <h1 class="m-h1 su__h">{{ t('slices.setup.title') }}</h1>
      <SlicesComposer ref="box" v-model="goal" v-model:attachments="files" v-model:busy="busy" tall :project-path="path" :label="t('slices.setup.title')" :placeholder="t('slices.say.goal')" :maxlength="LIMITS.words" :disabled="starting" @submit="start">
        <template v-if="run.source" #status><OrchestratorSource :key="run.source.id" class="su__src" :source="run.source" /></template>
        <template #left>
          <div class="su__who">
            <SlicesModel :project-path="path" :choice="settings.builder" :label="`${t('slices.setup.builder')}: ${full(settings.builder)}`" @change="builder => set({ builder })">
              <UiAgentIcon :agent="settings.builder.agent" /><span class="m-cut su__model">{{ chosen(settings.builder) }}</span>
            </SlicesModel>
          </div>
        </template>
        <template #send><UiButton v-if="!problem" class="su__go" variant="primary" size="sm" :loading="starting" @click="start">{{ t('slices.setup.plan') }}</UiButton></template>
      </SlicesComposer>
      <div v-if="problem" class="su__p" role="status">
        <p class="m-grow">{{ problem === 'error' && look?.error ? look.error : t(`slices.problem.${problem}`) }}</p>
        <UiButton variant="primary" size="sm" :loading="solving" @click="solve">{{ t(`slices.solve.${problem}`) }}</UiButton>
      </div>
      <div class="su__o">
        <div class="su__who">
          <SlicesModel :project-path="path" :choice="settings.reviewer" :label="full(settings.reviewer)" @change="reviewer => set({ reviewer })"><span class="m-cut">{{ t('slices.setup.reviewer', { model: model(real(settings.reviewer)) }) }}</span></SlicesModel>
        </div>
        <UiMenu v-if="into" class="su__into" :items="intoItems" :width="304" :label="t('slices.setup.intoLabel')">
          <template #default="{ toggle, open }"><UiButton variant="ghost" size="sm" :title="into" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><span class="m-cut">{{ t('slices.setup.into', { branch: into }) }}</span><ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
        </UiMenu>
        <UiMenu :items="atOnce" :width="208" :label="t('slices.setup.atOnceLabel')">
          <template #default="{ toggle, open }"><UiButton variant="ghost" size="sm" :title="t('slices.setup.atOnceLabel')" aria-haspopup="menu" :aria-expanded="open" @click="toggle">{{ t('slices.setup.atOnce', { n: settings.atOnce }, settings.atOnce) }}<ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
        </UiMenu>
        <UiMenu v-if="!isEnvPath(path)" :items="modes" :width="304" :label="t('slices.setup.mode')">
          <template #default="{ toggle, open }"><UiButton variant="ghost" size="sm" :title="t(`chat.run.modes.${settings.mode}`)" aria-haspopup="menu" :aria-expanded="open" @click="toggle">{{ t(`general.modes.${settings.mode}.label`) }}<ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
        </UiMenu>
        <UiMenu ref="more" class="su__more" :items="menu" :width="304" placement="bottom-end" :label="t('slices.more')">
          <template #default="{ toggle, open }"><UiIconButton :label="t('slices.more')" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Ellipsis /></UiIconButton></template>
        </UiMenu>
        <SlicesModel ref="planner" :project-path="path" :choice="plannerChoice" :follow="asBuilder" :label="t('slices.setup.planner')" @change="p => set({ planner: p })" @follow="set({ planner: null })" />
        <UiMenu ref="plannerLevels" class="su__at" :items="plannerEffort.rows.value" :width="304" :label="t('chat.effort.title')" />
      </div>
      <p class="su__n m-small" :class="trouble ? 'is-fail' : 'm-quiet'" :role="trouble ? 'alert' : undefined">{{ trouble || note }}</p>
      <UiButton v-if="earlier" class="su__e" variant="ghost" size="sm" @click="emit('history')">{{ t('slices.earlier') }} · {{ earlier }}</UiButton>
      <ul v-else-if="!goal" class="su__how">
        <li>{{ t('slices.setup.how1') }}</li>
        <li>{{ t('slices.setup.how2') }}</li>
        <li>{{ t('slices.setup.how3') }}</li>
      </ul>
    </div>
    <SlicesRules :open="rules" :path="path" @close="closeRules" />
    <UiDialog :open="naming" :title="t('slices.setup.branchTitle')" :width="440" @close="naming = false">
      <form :id="`${uid}f`" @submit.prevent="useBranch">
        <UiField :label="t('slices.setup.branchName')" :for="`${uid}n`" :error="name.trim() && !validBranch(name.trim()) ? t('slices.setup.branchBad') : undefined">
          <UiInput :id="`${uid}n`" v-model="name" mono maxlength="100" :invalid="!!name.trim() && !validBranch(name.trim())" />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="naming = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" type="submit" :form="`${uid}f`">{{ t('slices.setup.use') }}</UiButton>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped>
/* Where a new chat has its box, too. */
.su { flex: 1; min-height: 0; overflow: auto; }
.su__c { padding: max(48px, 16vh) 0 48px; }
.su__h { margin-bottom: 16px; padding: 0 24px; }
.su__how { display: grid; gap: 4px; max-width: 72ch; margin: 12px 0 0; padding: 0 24px; list-style: none; color: var(--fg-muted); text-wrap: pretty; }
.su__go { margin-left: 6px; }
.su__src { padding: 8px 11px 0 23px; }
.su__p { display: flex; align-items: center; gap: 16px; padding: 12px 8px 4px 24px; }
.su__p p { margin: 0; text-wrap: pretty; }
/* Its text starts where the text in the box does. */
.su__o { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; min-width: 0; padding: 8px 8px 0 16px; }
.su__o > * { max-width: 100%; }
/* A model and its effort belong together. */
.su__who { display: flex; min-width: 0; }
/* As in a chat: the model is what is read first. */
.su__model { color: var(--fg); }
@container box (max-width: 520px) { .su__who { --effort-text: none; --effort-word: block; } }
/* In a narrow pane they stand over the box's buttons. */
@container box (max-width: 400px) { .su__who { flex-basis: 100%; } }
.su__into { min-width: 0; }
.su__into > .btn { max-width: 100%; }
.su__more { margin-left: auto; }
.su__at { position: absolute; }
.su__e { margin: 0 0 0 16px; color: var(--fg-muted); }
.su__n { min-height: 24px; margin: 0; padding: 4px 24px 0; text-wrap: pretty; overflow-wrap: anywhere; }
</style>
