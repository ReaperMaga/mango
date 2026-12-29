<script setup lang="ts">
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { Check, PlanEdit, Slice, SliceRun } from '~/types/slices'
import { LIMITS } from '~/slices/contract'
import { checkTrouble, isReworking, mayFollow, newId, projectTroubles } from '~/slices/view'
import { useSlices } from '~/stores/slices'
import { useWorkspace } from '~/stores/workspace'

/**
 * The plan before anything is built: what must be true, how that is proven, and the slices that get there. Every line is
 * changed where it stands; there is no other mode. What the planner changed after the person's words is marked.
 */
const props = defineProps<{ run: SliceRun }>()
const slices = useSlices()
const { t, trouble, terms } = useSliceWords(() => props.run.projectPath)
const { tryTo, page } = useSliceActs(() => props.run)
const plan = computed(() => props.run.plan!)
/** Where it lands, who reads it and what agents may do: agreed to with the plan, changed beside it. */
const agreed = computed(() => terms(props.run, t(`general.modes.${props.run.settings.mode}.label`)))
function showTerms() {
  slices.select(props.run.id, null)
  useWorkspace().openTool('run')
}
const isNew = (what: 'checks' | 'slices', id: string) => !!plan.value.changed?.[what].includes(id)
/** Nothing that must be true needs it, and no other slice waits for it. */
const idle = (s: Slice) => !s.checks.length && !props.run.slices.some(x => x.after.includes(s.id))
/** The planner is at it again, or this is an earlier run: it is read, not changed. */
const old = computed(() => !!props.run.archived || isReworking(props.run))
const edit = (change: PlanEdit) => tryTo(() => slices.act(props.run.id, { kind: 'edit', edit: change }))
const titleOf = (id: string) => props.run.slices.find(s => s.id === id)?.title ?? ''
const troubles = computed(() => projectTroubles(props.run))
const picked = (id: string) => { const q = plan.value.questions.find(x => x.id === id)!; return page.value.picked[id] ?? q.answer ?? q.assumed }

/* ---------- the line being changed ---------- */
interface Draft { kind: 'title' | 'check' | 'slice' | 'project'; id: string; added: boolean; title: string; text: string; command: string; checks: string[]; after: string[] }
const draft = ref<Draft | null>(null)
const isOpen = (kind: Draft['kind'], id = '') => draft.value?.kind === kind && draft.value.id === id
function open(kind: Draft['kind'], more: Partial<Draft> = {}) {
  void keep()
  draft.value = { kind, id: '', added: false, title: '', text: '', command: '', checks: [], after: [], ...more }
}
const openCheck = (c: Check) => open('check', { id: c.id, text: c.text, command: c.command ?? '' })
const openSlice = (s: Slice) => open('slice', { id: s.id, title: s.title, text: s.brief, checks: [...s.checks], after: [...s.after] })
const openProject = () => open('project', { text: props.run.project.map(p => p.command).join('\n'), command: props.run.setup ?? '' })
watch(old, now => { if (now) draft.value = null })

const line = (s: string) => s.replace(/\s+/g, ' ').trim()
/** Keeps what was written, when it says something else than before. An emptied line stays as it was: removing has its own button. */
async function keep() {
  const d = draft.value
  if (!d) return
  draft.value = null
  if (d.kind === 'title') {
    const title = line(d.title)
    if (title && title !== props.run.title) await edit({ what: 'title', title })
  } else if (d.kind === 'project') {
    const commands = d.text.split('\n').map(line).filter(Boolean).slice(0, LIMITS.project)
    const setup = line(d.command) || null
    if (setup !== props.run.setup || commands.join('\n') !== props.run.project.map(p => p.command).join('\n')) await edit({ what: 'project', setup, commands })
  } else if (d.kind === 'check') {
    const text = line(d.text)
    const command = line(d.command) || null
    const was = props.run.checks.find(c => c.id === d.id)
    if (!text) return
    if (d.added) await edit({ what: 'add-check', id: d.id, text, command })
    else if (was && (was.text !== text || was.command !== command)) await edit({ what: 'check', id: d.id, text, command })
  } else {
    const title = line(d.title)
    const was = props.run.slices.find(s => s.id === d.id)
    if (!title) return
    const change = { id: d.id, title, brief: d.text.trim() || title, checks: d.checks, after: d.after }
    if (d.added) await edit({ what: 'add-slice', ...change })
    else if (was && (was.title !== title || was.brief !== change.brief || was.checks.join() !== d.checks.join() || was.after.join() !== d.after.join())) await edit({ what: 'slice', ...change })
  }
}
/** Asked once more, in its place, for a few seconds. */
const sure = ref(false)
let calm: ReturnType<typeof setTimeout> | undefined
watch(() => draft.value?.id, () => { sure.value = false })
onBeforeUnmount(() => clearTimeout(calm))
function remove() {
  clearTimeout(calm)
  if (!sure.value) {
    sure.value = true
    calm = setTimeout(() => { sure.value = false }, 4000)
    return
  }
  const d = draft.value
  draft.value = null
  if (d && !d.added) void edit({ what: d.kind === 'slice' ? 'remove-slice' : 'remove-check', id: d.id })
}
/** Another place in the list, at once: its fields stay open where it goes. */
const at = computed(() => props.run.slices.findIndex(s => s.id === draft.value?.id))
const move = (by: number) => { if (draft.value) void edit({ what: 'move-slice', id: draft.value.id, to: at.value + by }) }
const flip = (list: string[], id: string) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id])
const choices = (all: { id: string; label: string }[], of: 'checks' | 'after'): MenuItem[] => all.map(x => ({
  label: x.label, check: 'checkbox', checked: !!draft.value?.[of].includes(x.id), keepOpen: true, onSelect: () => { if (draft.value) draft.value[of] = flip(draft.value[of], x.id) },
}))
const afterItems = computed(() => {
  const all = draft.value?.added ? props.run.slices : mayFollow(props.run, draft.value?.id ?? '')
  return choices(all.map(s => ({ id: s.id, label: s.title })), 'after')
})
const checkItems = computed(() => choices(props.run.checks.map(c => ({ id: c.id, label: c.text })), 'checks'))
const named = (ids: string[], of: (id: string) => string) => (ids.length > 1 ? `${ids.length}` : ids[0] ? of(ids[0]) : t('slices.edit.none'))
const textOf = (id: string) => props.run.checks.find(c => c.id === id)?.text ?? ''
</script>

<template>
  <div class="pl" :class="{ 'is-old': old }">
    <SlicesEdit class="pl__title" :open="isOpen('title')" :fixed="old" :label="t('slices.edit.change', { text: t('slices.edit.title') })" @open="open('title', { title: run.title })" @keep="keep" @cancel="draft = null">
      <h1 class="m-h1">{{ run.title || t('slices.untitled') }}</h1>
      <template #fields><UiInput v-model="draft!.title" :maxlength="LIMITS.title" :aria-label="t('slices.edit.title')" /></template>
    </SlicesEdit>
    <button type="button" class="pl__terms m-second" @click="showTerms">{{ agreed }}</button>
    <p v-if="plan.said" class="pl__said selectable">{{ plan.said }}</p>

    <template v-if="plan.questions.length">
      <h2 class="m-h2">{{ t('slices.assumed') }}</h2>
      <fieldset v-for="q in plan.questions" :key="q.id" class="pl__q" :disabled="old">
        <legend>{{ q.text }}</legend>
        <div class="pl__a">
          <UiRadio v-for="o in [...new Set([q.assumed, ...q.options])]" :key="o" :name="`${run.id} ${q.id}`" :model-value="picked(q.id)" :value="o" :label="o" @update:model-value="page.picked[q.id] = o" />
        </div>
      </fieldset>
    </template>

    <h2 class="m-h2 pl__h">{{ t('slices.mustBeTrue') }}<UiIconButton v-if="!old && run.checks.length < LIMITS.checks" :label="t('slices.edit.addCheck')" @click="open('check', { id: newId(run, 'check'), added: true })"><Plus /></UiIconButton></h2>
    <template v-for="c in [...run.checks, ...(draft?.added && draft.kind === 'check' ? [null] : [])]" :key="c?.id ?? 'new'">
      <SlicesEdit :open="isOpen('check', c?.id ?? draft?.id)" :fixed="old" :label="t('slices.edit.change', { text: c?.text ?? '' })" @open="openCheck(c!)" @keep="keep" @cancel="draft = null">
        <span v-if="c" class="pl__r">
          <span class="pl__t">{{ c.text }}<span v-if="isNew('checks', c.id)" class="pl__new m-small">{{ t('slices.isNew') }}</span></span>
          <code v-if="c.command" class="m-cut" :title="c.command">{{ c.command }}</code>
          <span v-else class="m-quiet">{{ t('slices.proof.look') }}</span>
        </span>
        <span v-if="c?.state === 'left-out'" class="m-small is-wait">{{ t('slices.edit.noSlice') }}</span>
        <span v-else-if="c && checkTrouble(c)" class="m-small is-wait">{{ trouble(checkTrouble(c)!) }}</span>
        <template #fields>
          <UiTextarea v-model="draft!.text" data-line :rows="1" :grow="4" :maxlength="LIMITS.checkText" :aria-label="t('slices.edit.check')" :placeholder="t('slices.edit.checkHint')" />
          <UiInput v-model="draft!.command" mono :maxlength="LIMITS.command" :aria-label="t('slices.edit.command')" :placeholder="t('slices.edit.commandHint')" />
          <div class="pl__e">
            <UiButton v-if="sure" variant="ghost" size="sm" class="is-fail" @click="remove">{{ t('slices.edit.removeSure') }}</UiButton>
            <UiIconButton v-else-if="!draft!.added" :label="t('slices.edit.remove')" @click="remove"><Trash2 /></UiIconButton>
            <UiButton size="sm" class="pl__ok" @click="keep">{{ t('slices.edit.done') }}</UiButton>
          </div>
        </template>
      </SlicesEdit>
    </template>
    <SlicesEdit class="pl__every" :open="isOpen('project')" :fixed="old" :label="t('slices.edit.change', { text: t('slices.everySlice') })" @open="openProject" @keep="keep" @cancel="draft = null">
      <span class="pl__p"><span class="m-second">{{ t('slices.everySlice') }}</span><span v-if="!run.project.length" class="m-quiet">{{ t('slices.edit.noCommands') }}</span><code v-for="p in run.project" :key="p.command">{{ p.command }}</code></span>
      <span v-for="x in troubles" :key="x.command" class="m-small is-wait"><code>{{ x.command }}</code>: {{ trouble(x.trouble) }}</span>
      <template #fields>
        <UiField :label="t('slices.everySlice')" :note="t('slices.edit.commands')" :for="`${run.id}p`"><UiTextarea :id="`${run.id}p`" v-model="draft!.text" mono :rows="2" :grow="8" /></UiField>
        <UiField :label="t('slices.edit.setup')" :for="`${run.id}s`"><UiInput :id="`${run.id}s`" v-model="draft!.command" mono :maxlength="LIMITS.command" /></UiField>
        <div class="pl__e"><UiButton size="sm" class="pl__ok" @click="keep">{{ t('slices.edit.done') }}</UiButton></div>
      </template>
    </SlicesEdit>

    <h2 class="m-h2 pl__h">{{ t('slices.slices') }}<UiIconButton v-if="!old && run.slices.length < LIMITS.slices" :label="t('slices.edit.addSlice')" @click="open('slice', { id: newId(run, 'slice'), added: true })"><Plus /></UiIconButton></h2>
    <template v-for="s in [...run.slices, ...(draft?.added && draft.kind === 'slice' ? [null] : [])]" :key="s?.id ?? 'new'">
      <SlicesEdit :open="isOpen('slice', s?.id ?? draft?.id)" :fixed="old" :label="t('slices.edit.change', { text: s?.title ?? '' })" @open="openSlice(s!)" @keep="keep" @cancel="draft = null">
        <span v-if="s" class="pl__r">
          <span class="pl__t">{{ s.title }}<span v-if="isNew('slices', s.id)" class="pl__new m-small">{{ t('slices.isNew') }}</span></span>
          <span v-if="s.after.length" class="m-quiet m-cut" :title="s.after.map(titleOf).join(', ')">{{ t('slices.doing.after', { titles: s.after.map(titleOf).join(', ') }) }}</span>
        </span>
        <span v-if="s && idle(s)" class="m-small m-quiet">{{ t('slices.edit.noCheck') }}</span>
        <template #fields>
          <UiInput v-model="draft!.title" :maxlength="LIMITS.title" :aria-label="t('slices.edit.slice')" :placeholder="t('slices.edit.slice')" />
          <UiTextarea v-model="draft!.text" :rows="3" :grow="12" :maxlength="LIMITS.brief" :aria-label="t('slices.edit.brief')" :placeholder="t('slices.edit.brief')" />
          <div class="pl__e">
            <UiMenu v-if="afterItems.length" :items="afterItems" :width="304" :label="t('slices.edit.after')">
              <template #default="{ toggle, open: on }"><UiButton size="sm" variant="ghost" aria-haspopup="menu" :aria-expanded="on" @click="toggle"><span class="m-cut">{{ t('slices.edit.after') }}: {{ named(draft!.after, titleOf) }}</span><ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
            </UiMenu>
            <UiMenu v-if="checkItems.length" :items="checkItems" :width="304" :label="t('slices.edit.makes')">
              <template #default="{ toggle, open: on }"><UiButton size="sm" variant="ghost" aria-haspopup="menu" :aria-expanded="on" @click="toggle"><span class="m-cut">{{ t('slices.edit.makes') }}: {{ named(draft!.checks, textOf) }}</span><ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
            </UiMenu>
            <span class="pl__ok">
              <template v-if="!draft!.added">
                <UiIconButton v-if="at > 0" :label="t('slices.edit.up')" @click="move(-1)"><ArrowUp /></UiIconButton>
                <UiIconButton v-if="at < run.slices.length - 1" :label="t('slices.edit.down')" @click="move(1)"><ArrowDown /></UiIconButton>
                <UiButton v-if="sure" variant="ghost" size="sm" class="is-fail" @click="remove">{{ t('slices.edit.removeSure') }}</UiButton>
                <UiIconButton v-else :label="t('slices.edit.remove')" @click="remove"><Trash2 /></UiIconButton>
              </template>
              <UiButton size="sm" @click="keep">{{ t('slices.edit.done') }}</UiButton>
            </span>
          </div>
        </template>
      </SlicesEdit>
    </template>

    <template v-if="plan.settled?.length">
      <h2 class="m-h2">{{ t('slices.decided') }}</h2>
      <p v-for="q in plan.settled" :key="q.text" class="pl__d"><span>{{ q.text }}</span><span class="m-second">{{ q.answer }}</span></p>
    </template>
  </div>
</template>

<style scoped>
/* The title stands where it does in the other stages. */
.pl__title:not(.is-open) { margin-block: -6px -2px; }
.pl__terms { display: block; max-width: calc(100% - 48px); margin: 0 24px 12px; text-align: left; overflow-wrap: anywhere; }
.pl__terms:hover { text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
.pl__said { max-width: 72ch; margin: 0; padding: 0 24px; color: var(--fg-muted); font-size: var(--text-lg); line-height: var(--lh-lg); text-wrap: pretty; overflow-wrap: anywhere; }
.pl__h > .icon-btn { margin: -4px -6px -4px auto; }
.pl__q { min-width: 0; margin: 0 0 12px; padding: 0 24px; border: 0; }
.pl__q legend { padding: 0; margin-bottom: 4px; overflow-wrap: anywhere; }
.pl__a { display: flex; flex-wrap: wrap; gap: 4px 24px; color: var(--fg-muted); }
.pl__a > * { max-width: 100%; }
.pl__r { display: grid; grid-template-columns: minmax(0, 1fr) fit-content(44%); column-gap: 24px; align-items: baseline; }
.pl__t { overflow-wrap: anywhere; text-wrap: pretty; }
.pl__new { margin-left: 8px; color: var(--accent-ink); }
.pl__d { display: grid; grid-template-columns: minmax(0, 1fr) fit-content(44%); column-gap: 24px; align-items: baseline; margin: 0; padding: 6px 24px; overflow-wrap: anywhere; }
.pl :is(.pl__r, .pl__p) code { color: var(--fg-subtle); }
.pl__p { display: flex; flex-wrap: wrap; gap: 0 16px; align-items: baseline; }
.pl__p code { overflow-wrap: anywhere; }
.pl__every { margin-top: 4px; }
.pl__e { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; }
.pl__e > .menu { min-width: 0; max-width: 40%; }
.pl__e > .menu > .btn { max-width: 100%; }
.pl__ok { display: flex; align-items: center; gap: 4px; margin-left: auto; }
.pl.is-old, .pl.is-old :is(.m-second, .pl__said, .is-wait) { color: var(--fg-subtle); }
@container run (max-width: 560px) {
  .pl__r, .pl__d { grid-template-columns: minmax(0, 1fr); }
}
</style>
