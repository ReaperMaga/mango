<script setup lang="ts">
import { CircleCheck, Eye, RefreshCw, RotateCcw } from 'lucide-vue-next'
import type { Component } from 'vue'
import type { PlasticReview, PlasticReviewStatus } from '~/types/ipc'
import { useReviews } from '~/stores/reviews'
import { shortAgo, useNow } from '~/utils/time'

/**
 * The Pull requests tool window for a Unity VCS workspace: its code reviews instead of GitHub's
 * pull requests. The reviews of the branch in view come first, then the repository's open ones;
 * "Request a review" asks Unity VCS for a review of the branch (`cm codereview`). Reviews are read
 * here and worked on in Unity VCS itself.
 */

const props = defineProps<{ path: string }>()

const { t } = useI18n()
const reviews = useReviews()
const state = computed(() => reviews.byPath[props.path])
const data = computed(() => state.value?.data ?? null)
const refreshing = computed(() => !!(state.value?.loading && data.value))
const now = useNow()

watch(() => props.path, (path) => { void reviews.load(path) }, { immediate: true })
function refresh() { void reviews.load(props.path, true) }

const STATUS: Record<PlasticReviewStatus, { tone: string; icon: Component }> = {
  underReview: { tone: 'is-run', icon: Eye },
  reworkRequired: { tone: 'is-wait', icon: RotateCcw },
  reviewed: { tone: 'is-done', icon: CircleCheck },
}
const statusWord = (s: PlasticReviewStatus) => t(`links.reviews.status.${s}`)
/** Reviewers, or the single assignee older reviews have. */
const people = (r: PlasticReview) =>
  r.reviewers.length ? r.reviewers : r.assignee ? [{ name: r.assignee, status: r.status }] : []
/** A Unity Cloud user name is an email: the part before `@` is enough in a narrow list. */
const short = (name: string) => (name.includes('@') ? name.slice(0, name.indexOf('@')) : name)
const when = (r: PlasticReview) => r.modified ?? r.created
const tooltip = (r: PlasticReview) => [
  `${r.title || t('links.reviews.untitled')} (#${r.id})`,
  t('links.reviews.askedBy', { status: statusWord(r.status), owner: r.owner || t('links.reviews.unknown') }),
  r.target ? t('links.reviews.forTarget', { target: r.target }) : null,
  ...people(r).map(p => `${p.name}: ${statusWord(p.status)}`),
].filter(Boolean).join('\n')

/* ---------- requesting a review ---------- */
const asking = ref(false)
const title = ref('')
const who = ref('')
const askError = ref<string | null>(null)
const askBusy = ref(false)
const titleInput = ref<{ select: () => void } | null>(null)

/** A first title from the branch's last part: `/main/feature/inventory` reads "Inventory". */
function titleFor(branch: string | null) {
  const leaf = branch?.split('/').filter(Boolean).pop() ?? ''
  const words = leaf.replace(/[-_]+/g, ' ').trim()
  return words ? words[0]!.toUpperCase() + words.slice(1) : ''
}
async function startAsk() {
  asking.value = !asking.value
  askError.value = null
  if (asking.value) {
    if (!title.value) title.value = titleFor(data.value?.branch ?? null)
    await nextTick()
    titleInput.value?.select()
  }
}
function cancelAsk() {
  asking.value = false
  title.value = ''
  who.value = ''
  askError.value = null
}
async function submitAsk() {
  if (!title.value.trim() || askBusy.value) return
  askBusy.value = true
  askError.value = null
  try {
    await reviews.request(props.path, title.value, who.value)
    cancelAsk()
  } catch (e) {
    askError.value = e instanceof Error ? e.message : String(e)
  } finally {
    askBusy.value = false
  }
}
// Another workspace: a half-typed request does not follow.
watch(() => props.path, cancelAsk)
</script>

<template>
  <section class="m-tool" :aria-label="t('links.reviews.title')">
    <div class="m-tool__b">
      <p v-if="state?.error" class="m-note is-fail selectable" role="alert">{{ state.error }}</p>
      <div v-if="state?.error && !data" class="lr__act"><UiButton size="sm" @click="refresh">{{ t('common.actions.retry') }}</UiButton></div>
      <p v-if="!data && state?.loading" class="m-note" role="status">{{ t('links.reviews.reading') }}</p>

      <template v-else-if="data">
        <section v-for="g in (['branch', 'open'] as const)" :key="g" class="lr__sec" :aria-labelledby="`lr-${g}`">
          <div class="m-head">
            <h3 :id="`lr-${g}`" class="lr__title">{{ g === 'branch' ? t('links.reviews.thisBranch') : t('links.reviews.open') }}</h3>
            <span v-if="g === 'branch'" class="m-cut" :title="data.branch ?? undefined">{{ data.branch }}</span>
            <span v-else-if="data.open.length" class="tabular">{{ data.open.length }}{{ data.more ? '+' : '' }}</span>
            <div v-if="g === 'branch'" class="m-head__e">
              <UiButton v-if="data.branch" variant="ghost" size="sm" :aria-expanded="asking" :title="t('links.reviews.requestBranch')" @click="startAsk">{{ t('links.reviews.request') }}</UiButton>
              <UiIconButton :label="t('common.actions.refresh')" :disabled="state?.loading || undefined" @click="refresh">
                <span v-if="refreshing" class="btn__spin" aria-hidden="true" /><RefreshCw v-else />
              </UiIconButton>
            </div>
          </div>
          <form v-if="g === 'branch' && asking && data.branch" class="lr__ask" @submit.prevent="submitAsk" @keydown.esc.prevent="cancelAsk">
            <UiField :label="t('links.reviews.titleField')" for="lr-title">
              <UiInput id="lr-title" :ref="el => { titleInput = el as unknown as { select: () => void } | null }" v-model="title" maxlength="200" autocomplete="off" />
            </UiField>
            <UiField :label="t('links.reviews.reviewers')" for="lr-who" :hint="t('links.reviews.hint', { branch: data.branch })" :error="askError ?? undefined" :note="t('links.reviews.optional')">
              <UiInput id="lr-who" v-model="who" :invalid="!!askError" placeholder="maria, leads" spellcheck="false" autocomplete="off" />
            </UiField>
            <div class="m-acts">
              <UiButton type="submit" variant="primary" :loading="askBusy" :disabled="!title.trim() || undefined">{{ t('links.reviews.submit') }}</UiButton>
              <UiButton @click="cancelAsk">{{ t('common.actions.cancel') }}</UiButton>
            </div>
          </form>
          <ul v-if="(g === 'branch' ? data.branchReviews : data.open).length" class="lr__list">
            <li v-for="r in (g === 'branch' ? data.branchReviews : data.open)" :key="r.id" class="m-row m-row--end0 is-two" :title="tooltip(r)">
              <component :is="STATUS[r.status].icon" :class="STATUS[r.status].tone" aria-hidden="true" />
              <div class="m-row__m">
                <span class="lr__name selectable">{{ r.title || t('links.reviews.untitled') }}</span>
                <span class="m-row__s"><span class="tabular">#{{ r.id }}</span> · {{ statusWord(r.status) }}<template v-if="r.unresolved && g === 'branch'"> · <span class="is-wait" :title="t('links.reviews.openRequests', { n: r.unresolved })">{{ t('links.reviews.unresolved', { n: r.unresolved }) }}</span></template><template v-if="g === 'open' && r.owner"> · {{ short(r.owner) }}</template><template v-if="when(r)"> · {{ shortAgo(when(r), now) }}</template><template v-if="r.target && (g === 'open' || r.targetType === 'changeset')"> · {{ r.target }}</template></span>
                <!-- Who was asked, and where each of them stands. -->
                <span v-if="people(r).length" class="m-row__s"><template v-for="(p, i) in people(r)" :key="p.name"><template v-if="i">, </template><span :title="p.name">{{ short(p.name) }}: <span :class="STATUS[p.status].tone">{{ statusWord(p.status) }}</span></span></template></span>
              </div>
            </li>
          </ul>
          <p v-else-if="g === 'branch'" class="m-note">{{ data.branch ? t('links.reviews.noReview') : t('links.reviews.noBranch') }}</p>
          <p v-else class="m-note">{{ data.repository ? t('links.reviews.nothingElseIn', { repo: data.repository }) : t('links.reviews.nothingElse') }}</p>
          <p v-if="g === 'open' && data.more" class="m-note m-quiet">{{ t('links.reviews.more', { n: data.open.length }) }}</p>
        </section>
      </template>
    </div>
  </section>
</template>

<style scoped>
.lr__title { flex: none; }
.lr__ask { display: grid; gap: 12px; padding: 4px 0 12px; }
.lr__sec + .lr__sec { margin-top: 8px; }
.lr__list { margin: 0; padding: 0; list-style: none; }
.lr__name { display: block; color: var(--fg); overflow-wrap: anywhere; }
.m-row > svg.is-run { color: var(--ripe-running-fg); }
.m-row > svg.is-wait { color: var(--ripe-waiting-fg); }
.m-row > svg.is-done { color: var(--ripe-done-fg); }
.m-note { margin: 0; }
.lr__act { padding: 4px 8px 8px; }
.m-note.is-fail { color: var(--ripe-error-fg); }
</style>
