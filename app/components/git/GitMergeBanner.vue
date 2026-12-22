<script setup lang="ts">
import { Cherry, CircleX, GitBranch, GitMerge, MoreHorizontal, SkipForward, Undo2 } from 'lucide-vue-next'
import type { GitOperation, GitStatus } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { useGit } from '~/stores/git'
import { chatForConflicts, solveConflicts } from '~/composables/solveConflicts'
import { openMergeEditor } from '~/composables/mergeEditor'

/**
 * Over the Changes view while a merge, rebase, cherry-pick or revert waits half way: what it is,
 * how many conflicts are left, and the ways on (resolve, ask the agent, continue or skip) or back
 * (abort, asked twice). A merge is finished with the commit box below, its message ready there.
 */
const props = defineProps<{ path: string; status: GitStatus; operation: GitOperation }>()

const { t } = useI18n()
const git = useGit()

const conflicted = computed(() => props.status.files.filter(f => f.conflicted))
const left = computed(() => conflicted.value.length)
const op = computed(() => props.operation)
const lore = computed(() => props.status.vcs === 'lore')

const icon = computed(() => ({ merge: GitMerge, rebase: GitBranch, 'cherry-pick': Cherry, revert: Undo2 })[op.value.kind])

/** The headline's message key and its named parts (shown in mono: branch names and hashes). */
const headline = computed(() => {
  const o = op.value
  switch (o.kind) {
    case 'rebase': return o.branch && o.incoming ? { key: 'git.merge.rebasing', parts: { branch: o.branch, incoming: o.incoming } } : { key: 'git.merge.rebasingPlain', parts: {} }
    case 'cherry-pick': return o.commit ? { key: o.branch ? 'git.merge.picking' : 'git.merge.pickingPlain', parts: { commit: o.commit, branch: o.branch ?? '' } } : { key: 'git.merge.pickingAny', parts: {} }
    case 'revert': return o.commit ? { key: o.branch ? 'git.merge.reverting' : 'git.merge.revertingPlain', parts: { commit: o.commit, branch: o.branch ?? '' } } : { key: 'git.merge.revertingAny', parts: {} }
    default:
      if (o.incoming && o.branch) return { key: 'git.merge.merging', parts: { incoming: o.incoming, branch: o.branch } }
      if (o.branch) return { key: 'git.merge.mergingInto', parts: { branch: o.branch } }
      return { key: 'git.merge.mergingPlain', parts: {} }
  }
})

/** The line under it: the conflicts left, a rebase's step, the commit being applied. */
const meta = computed(() => {
  const o = op.value
  const bits: string[] = []
  if (o.kind === 'rebase' && o.step && o.steps) bits.push(t('git.merge.step', { n: o.step, m: o.steps }))
  if (o.kind !== 'merge' && o.subject) bits.push(o.subject)
  return bits.join(' · ')
})
const nextStep = computed(() => {
  if (left.value) return null
  if (op.value.kind === 'merge') return t('git.merge.commitBelow')
  return t('git.merge.continueNow')
})

const busy = computed(() => !!git.busy)
const running = (a: 'abort' | 'continue' | 'skip') => git.isBusy(props.path, a)

/* ---------- agent ---------- */

const target = computed(() => chatForConflicts(props.path))
const solveTitle = computed(() => (target.value
  ? t('git.merge.solveTitle', { chat: target.value.title })
  : t('git.merge.solveNewTitle')))
function solve() {
  void solveConflicts(props.path)
}

/* ---------- ways on and back ---------- */

function resolve() {
  const first = conflicted.value[0]
  if (first) openMergeEditor(props.path, first.path)
}
function proceed() {
  if (!left.value) void git.continueOperation(props.path)
}
function skip() {
  void git.skipOperation(props.path)
}

/** Abort asks first: the second press throws the resolutions away. */
const asking = ref(false)
const keepBtn = ref<{ $el: HTMLElement } | null>(null)
const abortBtn = ref<{ $el: HTMLElement } | null>(null)
// The keyboard follows the question, and comes back to Abort when it is withdrawn.
watch(asking, async (on, was) => {
  await nextTick()
  if (on) keepBtn.value?.$el?.focus()
  else if (was && document.activeElement === document.body) abortBtn.value?.$el?.focus()
})
watch(() => props.operation.kind, () => { asking.value = false })
async function abort() {
  asking.value = false
  await git.abortOperation(props.path)
}
const more = computed<MenuItem[]>(() => [
  ...(op.value.kind === 'rebase' && !lore.value ? [{ label: t('git.merge.skip'), icon: SkipForward, hint: op.value.commit ? t('git.merge.skipTitle', { commit: op.value.commit }) : undefined, disabled: busy.value, onSelect: skip }] : []),
  { label: `${abortDo.value}…`, icon: CircleX, danger: true, disabled: busy.value, onSelect: () => { asking.value = true } },
])
const abortAsk = computed(() => t(`git.merge.abortAsk.${op.value.kind === 'cherry-pick' ? 'cherryPick' : op.value.kind}`))
const abortDo = computed(() => t(`git.merge.abortDo.${op.value.kind === 'cherry-pick' ? 'cherryPick' : op.value.kind}`))
</script>

<template>
  <section class="mb" :aria-label="t('git.merge.region')">
    <div class="m-row is-two m-row--end0 mb__top">
      <component :is="icon" aria-hidden="true" />
      <div class="m-row__m">
        <p class="mb__title">
          <i18n-t :keypath="headline.key" scope="global">
            <template v-for="(value, name) in headline.parts" :key="name" #[name]><span class="m-mono" :title="value">{{ value }}</span></template>
          </i18n-t>
        </p>
        <span class="m-row__s" :title="meta || undefined"><span :class="left ? 'is-wait' : 'is-done'">{{ left ? t('git.merge.conflicts', left) : t('git.merge.resolved') }}</span><template v-if="meta"> · {{ meta }}</template></span>
        <span v-if="nextStep" class="m-row__s">{{ nextStep }}</span>
      </div>
    </div>

    <div v-if="asking" class="mb__do" role="alertdialog" :aria-label="abortDo" @keydown.esc.stop.prevent="asking = false">
      <p>{{ abortAsk }}</p>
      <div class="m-acts">
        <UiButton ref="keepBtn" size="sm" @click="asking = false">{{ t('git.merge.keepGoing') }}</UiButton>
        <UiButton size="sm" variant="danger-solid" :loading="running('abort')" :disabled="busy" @click="abort">{{ abortDo }}</UiButton>
      </div>
    </div>
    <div v-else class="mb__do">
      <div class="m-acts">
        <UiButton v-if="left" size="sm" variant="primary" :title="t('git.merge.resolveTitle')" @click="resolve">{{ t('git.merge.resolve') }}</UiButton>
        <UiButton v-else-if="op.kind !== 'merge'" size="sm" variant="primary" :loading="running('continue')" :disabled="busy" :title="t('git.merge.continueTitle')" @click="proceed">{{ t('git.merge.continue') }}</UiButton>
        <UiButton v-if="left" size="sm" :disabled="busy" :title="solveTitle" @click="solve">{{ t('git.merge.solve') }}</UiButton>
        <UiMenu class="mb__more" :items="more" placement="bottom-end" :width="264" :label="t('git.merge.more')">
          <template #default="{ toggle, open }">
            <UiIconButton ref="abortBtn" :label="t('git.merge.more')" :active="open" @click="toggle"><span v-if="running('skip') || running('abort')" class="btn__spin" aria-hidden="true" /><MoreHorizontal v-else /></UiIconButton>
          </template>
        </UiMenu>
      </div>
    </div>
  </section>
</template>

<style scoped>
.mb { flex: none; padding: 0 8px 8px; border-bottom: 1px solid var(--line-soft); margin-bottom: 8px; }
.mb__top { padding-block: 4px; }
.mb__title { margin: 0; color: var(--fg); overflow-wrap: anywhere; }
.mb__do { display: grid; gap: 8px; padding: 4px 8px 4px 32px; }
.mb__do p { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-muted); }
.mb__more { margin: 0 -6px 0 auto; }
</style>
