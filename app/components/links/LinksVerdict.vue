<script setup lang="ts">
import { ChevronDown, CircleAlert, CircleCheck, CircleDashed, CircleX } from 'lucide-vue-next'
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
import { linkTone } from '~/utils/forgeState'
import { checkSummary } from '~/utils/linkChecks'
import { deletesMergedBranch } from '~/utils/afterMerge'
import { afterWorktreeMerged, worktreeOn } from '~/composables/mergedWorktree'
import { shortAgo, useNow } from '~/utils/time'

/**
 * The foot of an open pull request (GitLab: merge request): whether it is ready to merge, why it is
 * not, and the merge when it is; for a merged or closed one, that. It stays in view while the
 * description and the checks scroll above it (LinksItem). Merging asks once more first: it changes the
 * base branch for everyone.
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
const ICON = { done: CircleCheck, running: CircleDashed, queued: CircleAlert, error: CircleX, idle: CircleAlert, checking: CircleDashed }

const TONE = { done: 'is-done', running: 'is-run', queued: 'is-wait', error: 'is-fail', idle: '', checking: '' }
const tone = computed(() => (open.value ? TONE[status.value.tone] : linkTone(state.value.tone)))
const bandIcon = computed(() => (!open.value || props.item.state === 'draft' ? state.value.icon : ICON[status.value.tone]))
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
const SUMMARY_TONE = { success: '', failure: 'is-fail', pending: 'is-run' }
const review = computed(() => props.item.reviewDecision)
const reviewWord = computed(() => (review.value ? t(`links.item.decision.${review.value}`) : ''))
const reviewText = computed(() => (review.value === 'review_required'
  ? `${t(`links.item.review.${provider.value}`)}: ${reviewWord.value}`
  : reviewWord.value))
const reviewTone = computed(() => (review.value === 'changes_requested' ? 'is-wait' : review.value === 'approved' ? 'is-done' : ''))
const failing = computed(() => props.item.checkRuns.filter(c => c.state === 'failure' || c.state === 'cancelled'))
const firstFailing = computed(() => failing.value.find(c => c.url) ?? null)
function openFirstFailing() {
  if (firstFailing.value) emit('openCheck', firstFailing.value)
}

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
  <footer class="m-tool__f" :aria-label="t('links.merge.label')">
    <div class="lv__row">
      <component :is="bandIcon" :class="tone" aria-hidden="true" />
      <div class="m-row__m">
        <p class="lv__title">
          {{ title }}<template v-if="showBase">{{ ' ' }}{{ t('links.item.into') }}{{ ' ' }}{{ item.baseRef }}</template><span v-if="when" class="m-quiet"> · {{ when }}</span>
        </p>
        <p v-if="statusDetail" class="lv__s">{{ statusDetail }}</p>
        <p v-if="summary || review" class="lv__s"><span v-if="summary" :class="SUMMARY_TONE[summary.tone]">{{ summary.text }}</span><template v-if="summary && review"> · </template><span v-if="review" :class="reviewTone">{{ reviewText }}</span></p>
        <p v-if="open && !item.canMerge" class="lv__s">{{ t(`links.merge.cannot.${provider}`, { repo: `${item.owner}/${item.repo}` }) }}</p>
        <p v-else-if="open && !allowed.length" class="lv__s">{{ t('links.merge.noMethods', { forge }) }}</p>
      </div>
    </div>

    <p v-if="after" class="lv__p selectable" role="status">{{ after }}</p>
    <p v-if="error" class="lv__p is-fail selectable" role="alert">{{ error }}</p>

    <div v-if="asking" class="lv__ask" role="alertdialog" :aria-labelledby="askId" @keydown.esc.stop.prevent="asking = false">
      <p :id="askId" class="lv__p">
        <i18n-t :keypath="`links.merge.ask.${method}`" scope="global">
          <template #number>{{ itemNumber(item) }}</template>
          <template #base>{{ item.baseRef ?? t('links.merge.baseBranch') }}</template>
          <template #forge>{{ forge }}</template>
        </i18n-t>
        <template v-if="failing.length">{{ ' ' }}{{ t('links.merge.notPassed', failing.length) }}</template>
        <template v-if="ws.updateBaseAfterMerge && !foreign">
          {{ ' ' }}{{ t(deleteOnMerge ? 'links.merge.afterAskDelete' : 'links.merge.afterAsk', { base: item.baseRef ?? t('links.merge.baseBranch') }) }}
        </template>
      </p>
      <div class="m-acts m-acts--fill">
        <UiButton ref="confirmBtn" variant="primary" :loading="busy" @click="merge">{{ t(`links.merge.action.${method}`) }}</UiButton>
        <UiButton :disabled="busy || undefined" @click="asking = false">{{ t('common.actions.cancel') }}</UiButton>
      </div>
    </div>
    <div v-else-if="readyToMerge || firstFailing" class="m-acts m-acts--fill">
      <div v-if="readyToMerge" class="m-acts lv__go">
        <UiButton
          variant="primary"
          :disabled="!status.ready || undefined"
          :title="status.ready ? t(`links.merge.hint.${method}`) : status.title"
          @click="ask"
        >{{ t(`links.merge.action.${method}`) }}</UiButton>
        <!-- The method, when the repository allows more than one: right beside the button it changes. -->
        <UiMenu v-if="allowed.length > 1" :items="menu" placement="top-end" :width="280" :label="t('links.merge.methodMenu')">
          <template #default="{ toggle, open: menuOpen }">
            <UiButton class="m-acts__more" :aria-label="t('links.merge.chooseMethod')" :title="t('links.merge.chooseMethod')" aria-haspopup="menu" :aria-expanded="menuOpen" @click="toggle"><ChevronDown /></UiButton>
          </template>
        </UiMenu>
      </div>
      <UiButton v-if="firstFailing" @click="openFirstFailing">{{ t('links.item.viewFailingCheck') }}</UiButton>
    </div>
  </footer>
</template>

<style scoped>
.lv__row { display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: 8px; align-items: start; padding: 4px 8px; }
.lv__row > svg { width: 16px; height: 16px; margin-top: 2px; stroke-width: 1.75; color: var(--fg-subtle); }
.lv__row > svg.is-run { color: var(--ripe-running-fg); }
.lv__row > svg.is-wait { color: var(--ripe-waiting-fg); }
.lv__row > svg.is-fail { color: var(--ripe-error-fg); }
.lv__row > svg.is-done { color: var(--ripe-done-fg); }
.lv__title, .lv__s, .lv__p { margin: 0; overflow-wrap: anywhere; }
.lv__title { color: var(--fg); }
.lv__s { color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.lv__s .is-run { color: var(--ripe-running-fg); }
.lv__s .is-wait { color: var(--ripe-waiting-fg); }
.lv__s .is-fail { color: var(--ripe-error-fg); }
.lv__s .is-done { color: var(--ripe-done-fg); }
/* What it asks and says starts under the title, not under the icon. */
.lv__p { padding: 0 8px 0 32px; color: var(--fg-muted); white-space: pre-line; }
.lv__p.is-fail { color: var(--ripe-error-fg); }
.lv__ask { display: grid; gap: 8px; }
.lv__go { flex: 1 1 auto; }
.lv__go > .btn { flex: 1; }
</style>
