<script setup lang="ts">
import { ExternalLink, Link2, MoreHorizontal, RefreshCw, Unlink } from 'lucide-vue-next'
import type { LinkedItem } from '~/types/chat'
import type { GhCheck } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { useThreads } from '~/stores/threads'
import { useLinks } from '~/stores/links'
import { useGit } from '~/stores/git'
import { useWorkspace } from '~/stores/workspace'
import { openExternal } from '~/composables/useBackend'
import { useForge } from '~/stores/forge'
import { itemNumber, providerOf, siteName } from '~/utils/forge'

/**
 * The Pull requests tab of the forge window (Merge requests for a project on GitLab): the pull requests
 * and issues linked to the chat in front, then the project's open ones (LinksPicker). The agent links the
 * ones it opens (`gh pr create`, `glab mr create`); the user links others by hand. One opens over the
 * list (LinksItem), with whether it can merge at the window's foot (LinksVerdict); a check opens its log.
 */

const { t } = useI18n()
const threads = useThreads()
const links = useLinks()
const git = useGit()
const workspace = useWorkspace()

/** A Unity VCS workspace in view has code reviews, not pull requests: LinksReviews takes the window. */
const reviewsPath = computed(() => {
  const dir = threads.workdir
  if (!dir) return null
  const vcs = git.repos[dir]?.status?.vcs ?? (workspace.activeProject?.path === dir ? workspace.activeProject.vcs : null)
  return vcs === 'plastic' ? dir : null
})

/** The chat in the active pane; a sub-agent's chat stands for the chat that started it. */
const chat = computed(() => {
  const id = threads.activePane.threadId
  return id && threads.byId(id) ? threads.rootOf(id) : null
})
const list = computed<LinkedItem[]>(() => chat.value?.links ?? [])
/** Where items are read from: the chat's project, or with no chat the project in view. */
const projectPath = computed(() => chat.value?.projectPath ?? workspace.activeProjectPath ?? null)
/** The project's forge, for the words: GitHub's pull requests or GitLab's merge requests. */
const forge = useForge()
watch(projectPath, p => forge.ensure(p), { immediate: true })
const provider = computed(() => forge.providerOf(projectPath.value))
/** An item's noun, by its key under `links.noun` and `links.panel.back`. */
const nounOf = (l: LinkedItem) => (l.kind === 'issue' ? 'issue' : providerOf(l) === 'gitlab' ? 'mergeRequest' : 'pullRequest')
/** Where the item in front lives, for "Open on …". */
const site = (l: LinkedItem) => siteName(providerOf(l), l.host)
/** An item opened from the project's open ones, linked to nothing. */
const browsed = ref<LinkedItem | null>(null)
// Another project or another chat: what was opened there does not follow.
watch(() => [workspace.activeProjectPath, chat.value?.id], () => { browsed.value = null })
// A linked item opened from anywhere (a chat's chip) comes in front.
watch(() => links.focused, (key) => { if (key) browsed.value = null })
const current = computed(() => browsed.value ?? (chat.value ? list.value.find(l => l.key === links.focused) ?? null : null))
const isLinked = computed(() => !!current.value && list.value.some(l => l.key === current.value!.key))

watch(() => current.value?.key, () => {
  if (current.value && projectPath.value) void links.load(current.value, projectPath.value)
}, { immediate: true })
// Titles, states, branches, checks and reviews of the list come from the last read; read the ones never read.
watch(list, (items) => {
  if (!chat.value) return
  for (const l of items) if (!links.details[l.key]) void links.load(l, chat.value.projectPath)
}, { immediate: true })

function open(l: LinkedItem) { links.focused = l.key }
const currentDetail = computed(() => (current.value ? links.details[current.value.key] : undefined))
const refreshing = computed(() => !!(currentDetail.value?.loading && currentDetail.value.item && !currentDetail.value.quiet))

/* ---------- keeping an open pull request current ---------- */
/** While checks run or the forge works out mergeability, look often; otherwise now and then. */
const POLL_BUSY_MS = 10_000
const POLL_IDLE_MS = 60_000
let poller: ReturnType<typeof setTimeout> | undefined

function pollDelay(): number | null {
  const it = currentDetail.value?.item
  if (!it || it.kind !== 'pr' || it.state === 'merged' || it.state === 'closed') return null
  const busy = it.checkRuns.some(c => c.state === 'pending') || it.checks === 'pending'
    || it.mergeable === 'unknown' || it.mergeState === 'unknown'
  return busy ? POLL_BUSY_MS : POLL_IDLE_MS
}
function schedule() {
  clearTimeout(poller)
  const detail = currentDetail.value
  if (!detail || detail.loading) return
  const delay = pollDelay()
  if (delay === null) return
  // Counted from the last good read, so an item opened again catches up at once; after a failed
  // read, wait the whole interval rather than ask again straight away.
  const wait = detail.error ? delay : Math.max(0, delay - (Date.now() - detail.fetchedAt))
  poller = setTimeout(poll, wait)
}
function poll() {
  // Nobody is looking at a hidden window: try again later rather than spend requests.
  if (document.hidden) { schedule(); return }
  if (current.value && projectPath.value) void links.load(current.value, projectPath.value, true, true)
}
watch(() => [current.value?.key, currentDetail.value?.loading, currentDetail.value?.fetchedAt], schedule, { immediate: true })
onBeforeUnmount(() => clearTimeout(poller))
function back() {
  browsed.value = null
  links.focused = null
}
function browse(l: LinkedItem) {
  if (list.value.some(x => x.key === l.key)) links.focused = l.key
  else browsed.value = l
}
/** Link the open item to the chat in front: it stays open, now as one of the chat's. */
const linking = ref(false)
const linkError = ref<string | null>(null)
watch(() => current.value?.key, () => { linkError.value = null })
async function linkCurrent() {
  if (!current.value || !chat.value || linking.value) return
  linking.value = true
  linkError.value = null
  try {
    await links.linkByReference(chat.value.id, current.value.url)
    browsed.value = null
  } catch (e) {
    linkError.value = e instanceof Error ? e.message : String(e)
  } finally {
    linking.value = false
  }
}

/* ---------- a check's log, over its pull request ---------- */
/** The check whose log is open, while its pull request is the one in front. */
const check = computed(() => (links.check && current.value && links.check.linkKey === current.value.key ? links.check : null))
const job = computed(() => (check.value ? links.jobs[check.value.url] : undefined))
const head = ref<{ focus: () => void } | null>(null)
async function openCheck(c: GhCheck) {
  if (!current.value) return
  links.openCheck(current.value.key, c)
  await nextTick()
  head.value?.focus()
}
function closeCheck() { links.closeCheck() }
// Another item or another chat: the log does not follow.
watch(() => current.value?.key, (key) => { if (links.check && links.check.linkKey !== key) links.closeCheck() })
const jobRefreshing = computed(() => !!(job.value?.loading && job.value.job))
function refreshJob() { if (check.value) void links.loadJob(check.value.url, projectPath.value) }
function refresh() { if (current.value && projectPath.value) void links.load(current.value, projectPath.value, true) }
function unlink(l: LinkedItem) {
  if (!chat.value) return
  threads.unlink(chat.value.id, l.key)
  if (links.focused === l.key) links.focused = null
}

const more = computed<MenuItem[]>(() => {
  const l = current.value
  if (!l) return []
  const url = check.value ? job.value?.job?.url || check.value.url : currentDetail.value?.item?.url ?? l.url
  return [
    { label: t('links.openOn', { site: site(l) }), icon: ExternalLink, onSelect: () => { void openExternal(url) } },
    ...(isLinked.value && !check.value ? [{ label: t('links.panel.unlink'), hint: t('links.panel.unlinkHint', { site: site(l) }), icon: Unlink, onSelect: () => unlink(l) }] : []),
  ]
})
/** The project's own repository: an item from another one names its repository. */
const homeRepo = computed(() => (projectPath.value ? forge.links[projectPath.value] ?? null : null))
const foreign = (l: LinkedItem) => !!homeRepo.value && `${l.owner}/${l.repo}`.toLowerCase() !== `${homeRepo.value.owner}/${homeRepo.value.repo}`.toLowerCase()
</script>

<template>
  <!-- Under the forge window's first row (AppForgePanel). -->
  <LinksReviews v-if="reviewsPath" :path="reviewsPath" />
  <section v-else class="m-tool" :aria-label="t(`links.panel.label.${provider}`)" @keydown.esc="check && closeCheck()">
    <div v-if="!projectPath" class="m-tool__b"><p class="m-note lp__note">{{ t('links.panel.noProject') }}</p></div>

    <LinksPicker
      v-else-if="!current"
      :key="projectPath"
      :chat-id="chat?.id"
      :project-path="projectPath"
      :linked="list"
      @open="open"
      @pick="browse"
      @unlink="unlink"
    />

    <template v-else>
      <LinksHead
        ref="head"
        :back="check ? `${t(`links.panel.back.${nounOf(current)}`, { number: itemNumber(current) })} (Esc)` : t(`links.panel.allOpen.${provider}`)"
        :label="itemNumber(current)"
        :name="check ? currentDetail?.item?.title ?? current.title : undefined"
        @back="check ? closeCheck() : back()"
      >
        <UiIconButton v-if="chat && !isLinked && !check" :label="t('links.panel.linkToChat')" :disabled="linking || undefined" @click="linkCurrent">
          <span v-if="linking" class="btn__spin" aria-hidden="true" /><Link2 v-else />
        </UiIconButton>
        <UiIconButton :label="t('common.actions.refresh')" :disabled="(check ? jobRefreshing : refreshing) || undefined" @click="check ? refreshJob() : refresh()">
          <span v-if="check ? jobRefreshing : refreshing" class="btn__spin" aria-hidden="true" /><RefreshCw v-else />
        </UiIconButton>
        <UiMenu :items="more" placement="bottom-end" :width="232" :max-width="360" :label="t('common.actions.more')">
          <template #default="{ toggle, open: menuOpen }">
            <UiIconButton :label="t('common.actions.more')" :active="menuOpen" @click="toggle"><MoreHorizontal /></UiIconButton>
          </template>
        </UiMenu>
      </LinksHead>
      <div class="m-tool__b lp__b">
        <p v-if="linkError" class="m-note is-fail lp__note selectable" role="alert">{{ linkError }}</p>
        <LinksCheckLog v-if="check" :key="check.url" :head="currentDetail?.item" :check="check" :project-path="projectPath" />
        <LinksItem v-else :key="current.key" :link="current" :detail="currentDetail" :project-path="projectPath" :show-repo="foreign(current)" @open-check="openCheck" />
      </div>
      <!-- Whether it can merge, and the merge: they stay while the text above scrolls. -->
      <LinksVerdict
        v-if="!check && currentDetail?.item?.kind === 'pr'"
        :key="current.key"
        :link="current"
        :item="currentDetail.item"
        :project-path="projectPath"
        :foreign="foreign(current)"
        @open-check="openCheck"
      />
    </template>
  </section>
</template>

<style scoped>
.lp__b { padding-top: 0; }
.lp__note { margin: 0; }
.lp__note.is-fail { color: var(--ripe-error-fg); }
</style>
