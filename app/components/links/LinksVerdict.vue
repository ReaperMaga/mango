<script setup lang="ts">
import { ArrowRight, ChevronDown, ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleX, GitBranch, GitMerge, LoaderCircle } from 'lucide-vue-next'
import type { LinkedItem } from '~/types/chat'
import type { GhCheck, GhItem, GhMergeMethod } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { call } from '~/composables/useBackend'
import { useLinks } from '~/stores/links'
import { useForge } from '~/stores/forge'
import { useGit } from '~/stores/git'
import { useFiles } from '~/stores/files'
import { useWorkspace } from '~/stores/workspace'
import { forgeName, itemNumber, providerOf } from '~/utils/forge'
import { stateOf } from '~/utils/linkState'
import { checkSummary } from '~/utils/linkChecks'
import { deletesMergedBranch } from '~/utils/afterMerge'
import { afterWorktreeMerged, worktreeOn } from '~/composables/mergedWorktree'
import { shortAgo, useNow } from '~/utils/time'

/**
 * The verdict band at the head of a pull request (GitLab: merge request): whether it is ready to merge,
 * why it is not, and the merge control when it is. It also carries the outcome of a merged or closed one.
 * The description and the checks follow it in the island (LinksItem). Merging asks once more first: it
 * changes the base branch for everyone.
 */
const props = defineProps<{ link: LinkedItem; item: GhItem; projectPath: string; foreign?: boolean }>()
const emit = defineEmits<{ openCheck: [check: GhCheck] }>()

const { t } = useI18n()
const links = useLinks()
const forges = useForge()
const ws = useWorkspace()
const now = useNow()
const provider = computed(() => providerOf(props.item))
const forge = computed(() => forgeName(provider.value))
const state = computed(() => stateOf('pr', props.item.state, props.item.stateReason, provider.value))
const open = computed(() => props.item.state === 'open' || props.item.state === 'draft')
const when = computed(() => {
  if (props.item.state !== 'merged' && props.item.state !== 'closed') return ''
  const at = Date.parse(props.item.updatedAt)
  return Number.isNaN(at) ? '' : shortAgo(at, now.value)
})

const METHODS: GhMergeMethod[] = ['squash', 'merge', 'rebase']
const allowed = computed(() => props.item.mergeMethods.filter(m => METHODS.includes(m) && (provider.value !== 'gitlab' || m !== 'rebase')))
const pick = () => (props.item.defaultMergeMethod && allowed.value.includes(props.item.defaultMergeMethod)
  ? props.item.defaultMergeMethod
  : allowed.value[0] ?? 'squash')
const method = ref<GhMergeMethod>(pick())
watch(allowed, () => { if (!allowed.value.includes(method.value)) method.value = pick() })
const menu = computed<MenuItem[]>(() => allowed.value.map(m => ({
  label: t(`links.merge.method.${m}`),
  hint: t(`links.merge.hint.${m}`),
  checked: m === method.value,
  onSelect: () => { method.value = m },
})))

type Tone = 'done' | 'running' | 'queued' | 'error' | 'idle' | 'checking'
/** What the forge says about merging it now: a short title, the detail under it, and whether the button may be pressed. */
const status = computed<{ tone: Tone; title: string; detail?: string; ready: boolean }>(() => {
  const it = props.item
  const base = it.baseRef
  const running = it.checkRuns.some(c => c.state === 'pending') || (!it.checkRuns.length && it.checks === 'pending')
  if (it.state === 'draft') return { tone: 'idle', title: t('links.merge.draft'), detail: t('links.merge.draftDetail', { forge: forge.value }), ready: false }
  if (it.mergeable === 'conflicting' || it.mergeState === 'dirty') return { tone: 'error', title: base ? t('links.merge.conflicts', { base }) : t('links.merge.conflictsBase'), detail: t('links.merge.conflictsDetail'), ready: false }
  if (!it.mergeState || it.mergeState === 'unknown' || it.mergeable === 'unknown') return { tone: 'checking', title: t('links.merge.checking'), detail: t('links.merge.checkingDetail', { forge: forge.value }), ready: false }
  if (it.mergeState === 'blocked') return { tone: 'error', title: t('links.merge.notReady'), detail: running ? t('links.merge.blockedRunning') : t(`links.merge.blockedDetail.${provider.value}`), ready: true }
  if (it.mergeState === 'behind') {
    return { tone: 'queued', title: base ? t('links.merge.behind', { base }) : t('links.merge.behindBase'), detail: t(`links.merge.behindDetail.${provider.value}`), ready: true }
  }
  if (it.mergeState === 'unstable') {
    return running
      ? { tone: 'running', title: t('links.merge.running'), detail: t('links.merge.runningDetail'), ready: true }
      : { tone: 'error', title: t('links.merge.failed'), detail: t('links.merge.failedDetail'), ready: true }
  }
  return { tone: 'done', title: t('links.merge.ready'), detail: base ? t('links.merge.readyDetail', { base }) : t('links.merge.readyDetailBase'), ready: true }
})
const ICON = { done: CircleCheck, running: CircleDashed, queued: CircleAlert, error: CircleX, idle: CircleAlert, checking: LoaderCircle }

/** The band's own tone: an open one ripens (orange), a merged one is ripe (green), a blocked one bruised (red). */
const tone = computed<Tone>(() => {
  if (props.item.state !== 'open' && props.item.state !== 'draft') {
    return props.item.state === 'merged' ? 'done' : props.item.state === 'closed' ? 'error' : 'idle'
  }
  if (props.item.state === 'draft') return 'queued'
  if (status.value.tone === 'done') return 'running'
  return status.value.tone === 'idle' ? 'queued' : status.value.tone
})
const bandIcon = computed(() => {
  if (!open.value) return state.value.icon
  if (props.item.state === 'draft') return state.value.icon
  return status.value.tone === 'done' ? state.value.icon : ICON[status.value.tone]
})
const spinning = computed(() => open.value && status.value.tone === 'checking')
const title = computed(() => (open.value ? status.value.title : state.value.word))
/** A ready pull request says where it goes; a merged one does too. A blocked one does not read "Blocked into main". */
const showBase = computed(() => !!props.item.baseRef
  && (props.item.state === 'merged' || (props.item.state === 'open' && status.value.tone === 'done' && status.value.ready)))
const statusDetail = computed(() => {
  if (!open.value) return ''
  if (props.item.state === 'draft') return status.value.detail ?? ''
  return status.value.tone === 'done' && status.value.ready ? '' : status.value.detail ?? ''
})

const summary = computed(() => checkSummary(props.item, t))
const SUMMARY_ICON = { success: CircleCheck, failure: CircleX, pending: CircleDashed }
const review = computed(() => props.item.reviewDecision)
const reviewWord = computed(() => (review.value ? t(`links.item.decision.${review.value}`) : ''))
const reviewText = computed(() => (review.value === 'review_required'
  ? `${t(`links.item.review.${provider.value}`)}: ${reviewWord.value}`
  : reviewWord.value))
const reviewTone = computed(() => (review.value === 'changes_requested' ? 'is-error' : review.value === 'approved' ? 'is-approved' : 'is-required'))
const failing = computed(() => props.item.checkRuns.filter(c => c.state === 'failure' || c.state === 'cancelled'))
const firstFailing = computed(() => failing.value.find(c => c.url) ?? null)
function openFirstFailing() {
  if (firstFailing.value) emit('openCheck', firstFailing.value)
}

const filesWord = computed(() => {
  const n = props.item.changedFiles
  return n === null ? '' : t('links.item.inFiles', { n }, n)
})
const showFacts = computed(() => !!(props.item.headRef || props.item.baseRef || props.item.additions !== null || props.item.deletions !== null))

const readyToMerge = computed(() => open.value && props.item.canMerge && allowed.value.length > 0)
const asking = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
/** What updating the local checkout after the merge did (switched, pulled, deleted), when it ran. */
const after = ref<string | null>(null)
const deleteOnMerge = computed(() => deletesMergedBranch(ws.deleteMergedBranch, props.item.deleteBranchOnMerge))
const confirmBtn = ref<{ $el: HTMLElement } | null>(null)
const askId = `lv-ask-${useId()}`

async function ask() {
  error.value = null
  asking.value = true
  await nextTick()
  confirmBtn.value?.$el.focus()
}
async function merge() {
  if (busy.value) return
  busy.value = true
  error.value = null
  after.value = null
  const before = props.item
  const follow = ws.updateBaseAfterMerge && !props.foreign && before.baseRef
    ? {
        base: before.baseRef,
        head: before.headRef,
        headSha: before.headSha,
        deleteBranch: deletesMergedBranch(ws.deleteMergedBranch, before.deleteBranchOnMerge),
      }
    : null
  try {
    await links.merge(props.link, props.projectPath, method.value)
    asking.value = false
    try {
      // Only the item's own repository's checkout is ours to update.
      const home = props.foreign ? null : forges.links[props.projectPath] ?? await forges.read(props.projectPath)
      const own = !!home
        && home.host.toLowerCase() === before.host.toLowerCase()
        && home.owner.toLowerCase() === before.owner.toLowerCase()
        && home.repo.toLowerCase() === before.repo.toLowerCase()
      if (own) await afterOwnMerge(before, follow)
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    asking.value = false
  } finally {
    busy.value = false
  }
}

type FollowUp = { base: string; head: string | null; headSha: string | null; deleteBranch: boolean }
/** Switch to the base, pull and delete the head branch, as After merging says. */
async function runFollow(follow: FollowUp, deleteBranch: boolean) {
  try {
    const note = await useFiles().aroundChange([props.projectPath], () => call('git_after_merge', {
      path: props.projectPath,
      base: follow.base,
      head: follow.head,
      headSha: follow.headSha,
      deleteBranch,
    }))
    if (note) after.value = note
  } finally {
    await useGit().refresh(props.projectPath).catch(() => {})
  }
}
/**
 * The merged branch may be checked out in a chat's worktree: git won't delete a branch a worktree has,
 * and the worktree's work is done. Settings > After merging > "Remove the merged worktree" decides
 * (removed, offered, or kept with the reason said); once it is gone, the follow-up runs as its own rows say.
 * While the worktree stays, the follow-up still switches and pulls, and keeps the branch.
 */
async function afterOwnMerge(before: GhItem, follow: FollowUp | null) {
  const tree = before.headRef ? await worktreeOn(props.projectPath, before.headRef) : null
  if (tree) {
    const outcome = await afterWorktreeMerged(props.projectPath, tree.path, 'pull-request', {
      base: before.baseRef,
      headSha: before.headSha,
      // Taken later from the offer: the branch can go now.
      then: follow?.deleteBranch ? () => runFollow(follow, true).catch((e: unknown) => { error.value = e instanceof Error ? e.message : String(e) }) : undefined,
    })
    // Removed now: its `then` ran the follow-up already.
    if (outcome === 'removed' && follow?.deleteBranch) return
    if (outcome !== 'removed' && follow) {
      await runFollow(follow, false)
      if (follow.deleteBranch && before.headRef) after.value = [after.value, t('worktrees.merged.branchKept', { branch: before.headRef })].filter(Boolean).join('\n')
      return
    }
  }
  if (follow) await runFollow(follow, follow.deleteBranch)
}
// The branch moved or the method changed under an open question: ask again with what is true now.
watch(() => [props.item.headSha, method.value], () => { if (!busy.value) asking.value = false })
</script>

<template>
  <section class="lv" :class="`is-${tone}`" :aria-label="t('links.merge.label')">
    <div class="lv__row">
      <component :is="bandIcon" class="lv__mark" :class="{ 'is-spinning': spinning }" aria-hidden="true" />
      <div class="lv__text">
        <p class="lv__title">
          <strong>{{ title }}</strong>
          <template v-if="showBase"><span class="lv__into">{{ t('links.item.into') }} <span class="lv__base">{{ item.baseRef }}</span></span></template>
          <template v-if="when"><span class="lv__sep" aria-hidden="true"> · </span><span class="lv__when">{{ when }}</span></template>
        </p>
        <p v-if="statusDetail || summary || review" class="lv__detail">
          <span v-if="statusDetail" class="lv__part">{{ statusDetail }}</span>
          <span v-if="summary" class="lv__part lv__part--row">
            <span v-if="statusDetail" class="lv__dot" aria-hidden="true">·</span>
            <component :is="SUMMARY_ICON[summary.tone]" class="lv__check" :class="`is-${summary.tone}`" aria-hidden="true" />
            <span>{{ summary.text }}</span>
          </span>
          <span v-if="review" class="lv__part lv__part--row lv__review" :class="reviewTone">
            <span v-if="statusDetail || summary" class="lv__dot" aria-hidden="true">·</span>{{ reviewText }}
          </span>
        </p>
        <button v-if="firstFailing" type="button" class="lv__failing" @click="openFirstFailing">
          {{ t('links.item.viewFailingCheck') }}<ChevronRight class="lv__failing-icon" aria-hidden="true" />
        </button>
      </div>

      <!-- One control: the action, and the method beside it when the repository allows more than one. -->
      <div v-if="readyToMerge && !asking" class="lv__action">
        <div class="lv__split" :class="{ 'is-ready': status.ready, 'is-single': allowed.length < 2 }">
          <button
            type="button"
            class="lv__go"
            :disabled="!status.ready || undefined"
            :title="status.ready ? t(`links.merge.hint.${method}`) : status.title"
            @click="ask"
          >
            <GitMerge aria-hidden="true" />{{ t(`links.merge.action.${method}`) }}
          </button>
          <UiMenu v-if="allowed.length > 1" :items="menu" placement="bottom-end" :width="280" :label="t('links.merge.methodMenu')">
            <template #default="{ toggle, open: menuOpen }">
              <button
                type="button"
                class="lv__method"
                :class="{ 'is-open': menuOpen }"
                :aria-label="t('links.merge.chooseMethod')"
                :title="t('links.merge.chooseMethod')"
                :aria-expanded="menuOpen"
                @click="toggle"
              ><ChevronDown aria-hidden="true" /></button>
            </template>
          </UiMenu>
        </div>
      </div>
    </div>

    <p v-if="showFacts" class="lv__facts">
      <GitBranch v-if="item.headRef || item.baseRef" class="lv__branch-icon" aria-hidden="true" />
      <code v-if="item.headRef" class="lv__branch" :title="item.headRef">{{ item.headRef }}</code>
      <span v-if="item.baseRef" class="lv__base-wrap">
        <ArrowRight v-if="item.headRef" class="lv__arrow" aria-hidden="true" />
        <code class="lv__branch lv__branch--base">{{ item.baseRef }}</code>
      </span>
      <span v-if="item.additions !== null || item.deletions !== null" class="lv__diff">
        <span class="lv__dot" aria-hidden="true">·</span>
        <span class="lv__add tabular">+{{ item.additions ?? 0 }}</span>
        <span class="lv__del tabular">−{{ item.deletions ?? 0 }}</span>
        <span v-if="filesWord" class="lv__soft">{{ filesWord }}</span>
      </span>
    </p>

    <p v-if="after" class="lv__after selectable" role="status">{{ after }}</p>

    <div
      v-if="asking"
      class="lv__ask"
      role="alertdialog"
      :aria-labelledby="askId"
      @keydown.esc.stop.prevent="asking = false"
    >
      <p :id="askId">
        <i18n-t :keypath="`links.merge.ask.${method}`" scope="global">
          <template #number>{{ itemNumber(item) }}</template>
          <template #base><code>{{ item.baseRef ?? t('links.merge.baseBranch') }}</code></template>
          <template #forge>{{ forge }}</template>
        </i18n-t>
        <template v-if="failing.length">{{ ' ' }}{{ t('links.merge.notPassed', failing.length) }}</template>
      </p>
      <i18n-t
        v-if="ws.updateBaseAfterMerge && !foreign"
        :keypath="deleteOnMerge ? 'links.merge.afterAskDelete' : 'links.merge.afterAsk'"
        tag="p"
        class="lv__ask-plan"
        scope="global"
      >
        <template #base><code>{{ item.baseRef ?? t('links.merge.baseBranch') }}</code></template>
      </i18n-t>
      <div class="lv__btns">
        <UiButton size="sm" variant="ghost" :disabled="busy || undefined" @click="asking = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton ref="confirmBtn" size="sm" variant="primary" :loading="busy" @click="merge"><GitMerge v-if="!busy" aria-hidden="true" />{{ t(`links.merge.action.${method}`) }}</UiButton>
      </div>
    </div>

    <p v-if="open && !item.canMerge" class="lv__note">{{ t(`links.merge.cannot.${provider}`, { repo: `${item.owner}/${item.repo}` }) }}</p>
    <p v-else-if="open && !allowed.length" class="lv__note">{{ t('links.merge.noMethods', { forge }) }}</p>
    <p v-if="error" class="lv__error selectable" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
/* The verdict: a full-width band, toned by ripeness, with the facts on a soft rule below. */
.lv {
  --lv-tone: var(--fg-subtle);
  --lv-wash: transparent;
  --lv-edge: var(--line-soft);
  display: grid;
  border-top: 1px solid var(--lv-edge);
  border-bottom: 1px solid var(--lv-edge);
  background: var(--lv-wash);
}
.lv.is-done { --lv-tone: var(--ripe-done); --lv-wash: color-mix(in oklab, var(--ripe-done) 7%, transparent); --lv-edge: color-mix(in oklab, var(--ripe-done) 24%, var(--line-soft)); }
.lv.is-running { --lv-tone: var(--ripe-running); --lv-wash: color-mix(in oklab, var(--ripe-running) 7%, transparent); --lv-edge: color-mix(in oklab, var(--ripe-running) 24%, var(--line-soft)); }
.lv.is-queued { --lv-tone: var(--ripe-queued); --lv-wash: color-mix(in oklab, var(--ripe-queued) 7%, transparent); --lv-edge: color-mix(in oklab, var(--ripe-queued) 24%, var(--line-soft)); }
.lv.is-error { --lv-tone: var(--ripe-error); --lv-wash: color-mix(in oklab, var(--ripe-error) 7%, transparent); --lv-edge: color-mix(in oklab, var(--ripe-error) 26%, var(--line-soft)); }
.lv.is-checking { --lv-tone: var(--ripe-running); --lv-wash: color-mix(in oklab, var(--ripe-running) 4%, transparent); --lv-edge: var(--line-soft); }
.lv__row { display: flex; align-items: flex-start; gap: 9px; padding: 12px 14px; }
.lv__mark { flex: none; width: 16px; height: 16px; margin-top: 2px; color: var(--lv-tone); stroke-width: 1.9; }
.lv__mark.is-spinning { animation: lv-turn 1.1s linear infinite; }
.lv__text { flex: 1; min-width: 0; }
.lv__title { margin: 0; font-size: var(--text-md); font-weight: 620; line-height: 1.35; letter-spacing: -0.005em; color: var(--fg); overflow-wrap: anywhere; }
.lv__title strong { font-weight: 620; }
.lv.is-done .lv__title strong { color: var(--ripe-done-fg); }
.lv.is-running .lv__title strong { color: var(--ripe-running-fg); }
.lv.is-queued .lv__title strong { color: var(--ripe-queued-fg); }
.lv.is-error .lv__title strong { color: var(--ripe-error-fg); }
.lv__into, .lv__base { color: var(--fg-muted); font-weight: 500; }
.lv__into { margin-left: 4px; }
.lv__when { color: var(--fg-faint); font-size: var(--text-xs); font-weight: 500; }
.lv__sep { color: var(--fg-faint); }
.lv__detail {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 7px;
  margin: 3px 0 0;
  font-size: var(--text-xs);
  line-height: 1.45;
  color: var(--fg-subtle);
}
.lv__part { min-width: 0; }
.lv__part--row { display: inline-flex; align-items: center; gap: 4px; }
.lv__dot { color: var(--fg-faint); }
.lv__check { flex: none; width: 12px; height: 12px; stroke-width: 2.1; }
.lv__check.is-success { color: var(--ripe-done); }
.lv__check.is-failure { color: var(--ripe-error); }
.lv__check.is-pending { color: var(--ripe-running); animation: lv-turn 2.4s linear infinite; }
.lv__review { font-weight: 540; }
.lv__review.is-approved { color: var(--fg-muted); }
.lv__review.is-error { color: var(--ripe-error-fg); }
.lv__review.is-required { color: var(--fg-subtle); }
.lv__failing {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin: 4px 0 0;
  padding: 0;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 540;
  line-height: 1.45;
  color: var(--accent-ink);
}
.lv__failing:hover { text-decoration: underline; text-underline-offset: 2px; }
.lv__failing:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.lv__failing-icon { width: 11px; height: 11px; margin-top: 1px; }

.lv__facts {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 6px;
  min-width: 0;
  margin: 0;
  padding: 8px 14px 10px;
  border-top: 1px solid var(--lv-edge);
  font-size: var(--text-xs);
  line-height: 1.45;
  color: var(--fg-faint);
}
.lv__branch-icon { flex: none; width: 11px; height: 11px; stroke-width: 2; }
.lv__branch { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--fg-subtle); }
.lv__base-wrap { display: inline-flex; align-items: center; gap: 3px; flex: none; }
.lv__branch--base { flex: none; }
.lv__arrow { flex: none; width: 11px; height: 11px; color: var(--fg-faint); }
.lv__diff { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.lv__add { color: var(--diff-add-fg); }
.lv__del { color: var(--diff-del-fg); }
.lv__soft { color: var(--fg-faint); }

/* The split button: neutral until the forge says it can merge, then the accent fill. */
.lv__action { flex: none; margin-left: 8px; }
.lv__split {
  display: flex;
  height: 28px;
  border-radius: var(--radius-sm);
  background: var(--bg-panel);
  box-shadow: inset 0 0 0 1px var(--line);
  overflow: hidden;
}
.lv__go, .lv__method {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 100%;
  color: var(--fg);
  font-size: var(--text-sm);
  font-weight: 550;
  white-space: nowrap;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.lv__go { padding: 0 var(--space-3) 0 10px; }
.lv__method { padding: 0 7px; box-shadow: inset 1px 0 0 var(--line); }
.lv__go svg { width: 14px; height: 14px; stroke-width: 1.85; }
.lv__method svg { width: 14px; height: 14px; stroke-width: 2; }
.lv__go:hover:not(:disabled), .lv__method:hover, .lv__method.is-open { background: var(--bg-hover); }
.lv__go:disabled { color: var(--fg-faint); cursor: default; }
.lv__go:focus-visible, .lv__method:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; border-radius: 0; }
.lv__split.is-ready { box-shadow: none; background: var(--paint-accent); }
.lv__split.is-ready .lv__go, .lv__split.is-ready .lv__method { color: var(--accent-fg); }
.lv__split.is-ready .lv__method { box-shadow: inset 1px 0 0 color-mix(in oklch, var(--accent-fg) 22%, transparent); }
.lv__split.is-ready .lv__go:hover, .lv__split.is-ready .lv__method:hover, .lv__split.is-ready .lv__method.is-open { background: var(--paint-accent-hover); }

.lv__ask { padding: 10px 14px 12px; border-top: 1px solid var(--lv-edge); }
.lv__ask p { margin: 0; font-size: var(--text-xs); line-height: var(--leading-normal); color: var(--fg-muted); overflow-wrap: anywhere; }
.lv__ask p.lv__ask-plan { margin-top: 5px; color: var(--fg-subtle); }
.lv__ask code {
  padding: 0 4px;
  border-radius: var(--radius-xs);
  background: var(--bg-hover);
  font-family: var(--font-mono);
  font-size: var(--text-2xs);
  color: var(--fg);
}
.lv__btns { display: flex; align-items: center; justify-content: flex-end; gap: var(--space-1); margin-top: var(--space-2); }
.lv__btns :deep(svg) { width: 14px; height: 14px; stroke-width: 1.85; }
.lv__after {
  margin: 0;
  padding: 8px 14px 10px;
  border-top: 1px solid var(--lv-edge);
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--fg-subtle);
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.lv__note { margin: 0; padding: 0 14px 10px; font-size: var(--text-xs); line-height: 1.5; color: var(--fg-subtle); overflow-wrap: anywhere; }
.lv__error { margin: 0; padding: 0 14px 10px; font-size: var(--text-xs); line-height: 1.5; color: var(--ripe-error-fg); overflow-wrap: anywhere; }

@keyframes lv-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .lv__mark.is-spinning, .lv__check.is-pending { animation: none; }
}
@container (max-width: 430px) {
  .lv__row { flex-wrap: wrap; }
  .lv__action { width: 100%; margin: 10px 0 0; }
  .lv__split { width: 100%; }
  .lv__go { flex: 1; justify-content: center; }
}
</style>
