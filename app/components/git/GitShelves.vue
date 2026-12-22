<script setup lang="ts">
/**
 * Unity VCS shelves in the Changes view: a folding "Shelves" section with an inline
 * "Shelve changes" form (comment, and whether the workspace drops the changes after),
 * and the user's shelves with Apply and a two-step Delete.
 */
import { ArchiveRestore, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-vue-next'
import type { VcsShelve } from '~/types/ipc'
import { formatLocale } from '~/i18n'
import { useGit } from '~/stores/git'
import { shortAgo, useNow } from '~/utils/time'

const props = defineProps<{ path: string }>()

const { t } = useI18n()
const git = useGit()
const now = useNow()
const repo = computed(() => git.repo(props.path))
const shelves = computed(() => repo.value?.shelves ?? [])
const open = computed(() => repo.value?.shelvesOpen ?? false)
const busy = computed(() => !!git.busy)
const working = computed(() => git.isBusy(props.path, 'shelve'))

/* ---------- what a shelve takes: what the checkin would ---------- */

const files = computed(() => repo.value?.status?.files ?? [])
const picked = computed(() => files.value.filter(f => f.index))
/** Nothing staged takes everything, as Check in all does. */
const chosen = computed(() => (picked.value.length ? picked.value : files.value))
/** Private files: Unity VCS can't shelve them until they are under version control (a staged one is still private). */
const isPrivate = (f: { index: string | null; worktree: string | null }) => f.worktree === '?' || (!f.worktree && f.index === 'A')
const privates = computed(() => chosen.value.filter(isPrivate).length)
const taken = computed(() => chosen.value.length - privates.value)
const scope = computed(() => {
  if (!files.value.length) return t('git.shelves.nothing')
  if (!taken.value) return t('git.shelves.onlyNew')
  const what = picked.value.length
    ? t('git.shelves.takesStaged', taken.value)
    : t('git.shelves.takesAll', taken.value)
  return privates.value ? `${what} ${t('git.shelves.newStay', privates.value)}` : what
})

/* ---------- the shelve form ---------- */

const shelving = ref(false)
const comment = ref('')
/** Park the work: the workspace drops the shelved changes afterwards. The usual reason to shelve. */
const undo = ref(true)
const input = ref<{ focus: () => void } | null>(null)
const root = ref<HTMLElement | null>(null)
const canShelve = computed(() => !busy.value && !!comment.value.trim() && taken.value > 0)

/** Open the form, optionally with a comment to start from (the checkin comment). */
async function start(initial = '') {
  if (!open.value) git.toggleShelves(props.path)
  comment.value = initial.trim()
  shelving.value = true
  await nextTick()
  root.value?.scrollIntoView({ block: 'nearest' })
  input.value?.focus()
}
async function submit() {
  if (!canShelve.value) return
  const text = comment.value.trim()
  if (await git.shelve(props.path, text, undo.value)) {
    shelving.value = false
    // Started from the checkin comment: it went with the shelve.
    const r = git.ensure(props.path)
    if (r.message.trim() === text) r.message = ''
    comment.value = ''
  }
}
function cancel() {
  shelving.value = false
}

/* ---------- the list ---------- */

/** Id of the shelve asking before it is deleted. */
const confirming = ref<number | null>(null)
watch(() => props.path, () => {
  confirming.value = null
  shelving.value = false
})

function apply(s: VcsShelve) {
  confirming.value = null
  void git.applyShelve(props.path, s.id)
}
function remove(s: VcsShelve) {
  confirming.value = null
  void git.deleteShelve(props.path, s.id)
}
const subject = (s: VcsShelve) => s.comment.split('\n')[0]?.trim() || t('git.shelves.noComment')
const tooltip = (s: VcsShelve) =>
  `sh:${s.id} · ${s.comment.trim() || t('git.shelves.noComment')}\n${[s.branch, s.owner, new Date(s.time).toLocaleString(formatLocale())].filter(Boolean).join(' · ')}`

defineExpose({ start })
</script>

<template>
  <section ref="root" :aria-label="t('git.shelves.title')">
    <div class="m-head">
      <button type="button" class="gs__fold" :aria-expanded="open" @click="git.toggleShelves(path)">
        <b>{{ t('git.shelves.title') }}</b><span v-if="repo?.shelves?.length" class="tabular">{{ repo.shelves.length }}</span>
        <component :is="open ? ChevronDown : ChevronRight" aria-hidden="true" />
      </button>
      <UiIconButton :label="t('git.shelves.shelveItem')" :active="shelving" :disabled="busy && !shelving" @click="shelving ? cancel() : start()"><Plus /></UiIconButton>
    </div>

    <form v-if="shelving" class="gs__form" :aria-label="t('git.shelves.form')" @submit.prevent="submit" @keydown.esc.stop.prevent="cancel">
      <UiInput ref="input" v-model="comment" :placeholder="t('git.shelves.comment')" :aria-label="t('git.shelves.comment')" spellcheck="true" />
      <div class="gs__in">
        <UiCheckbox v-model="undo" :label="t('git.shelves.undo')" />
        <p class="m-small" :class="files.length > 0 && !taken ? 'is-wait' : 'm-quiet'">{{ scope }}</p>
      </div>
      <div class="m-acts">
        <UiButton type="submit" variant="primary" :loading="working" :disabled="!canShelve" :title="undo ? t('git.shelves.undoTitle') : t('git.shelves.keepTitle')">{{ undo ? t('git.shelves.shelveUndo') : t('git.shelves.shelve') }}</UiButton>
        <UiButton @click="cancel">{{ t('common.actions.cancel') }}</UiButton>
      </div>
    </form>

    <template v-if="open">
      <ul v-if="shelves.length" class="gs__list" role="list">
        <li v-for="s in shelves" :key="s.id">
          <div class="m-row m-row--flat is-two can" :title="tooltip(s)">
            <span class="m-row__m">
              <span class="m-cut gs__subject">{{ subject(s) }}</span>
              <span class="m-row__s">sh:{{ s.id }}<template v-if="s.branch"> · {{ s.branch }}</template> · {{ shortAgo(s.time, now) }}</span>
            </span>
            <span class="m-row__e"><span class="m-row__hover">
              <UiIconButton :label="t('git.shelves.apply', { id: `sh:${s.id}` })" :disabled="busy" @click="apply(s)"><ArchiveRestore /></UiIconButton>
              <UiIconButton :label="t('git.shelves.deleteItem', { id: `sh:${s.id}` })" :disabled="busy" @click="confirming = s.id"><Trash2 /></UiIconButton>
            </span></span>
          </div>
          <div v-if="confirming === s.id" class="gs__ask" role="alertdialog" :aria-label="t('git.shelves.delete', { id: `sh:${s.id}` })" @keydown.esc.stop.prevent="confirming = null">
            <p>{{ t('git.shelves.deleteAsk', { id: `sh:${s.id}` }) }}</p>
            <div class="m-acts">
              <UiButton size="sm" @click="confirming = null">{{ t('git.shelves.keep') }}</UiButton>
              <UiButton size="sm" variant="danger-solid" :disabled="busy" @click="remove(s)">{{ t('common.actions.delete') }}</UiButton>
            </div>
          </div>
        </li>
      </ul>
      <p v-else-if="repo?.shelvesError" class="m-note is-fail selectable">{{ repo.shelvesError }}</p>
      <p v-else class="m-note">{{ repo?.shelves === null ? t('git.shelves.reading') : t('git.shelves.empty') }}</p>
    </template>
  </section>
</template>

<style scoped>
.gs__fold { display: flex; flex: 1; align-items: center; gap: 8px; height: 100%; text-align: left; }
.gs__fold svg { width: 14px; height: 14px; stroke-width: 1.75; }
.gs__form { display: grid; gap: 8px; padding: 4px 0 8px; }
.gs__in { display: grid; gap: 4px; padding: 0 8px; }
.gs__in p, .gs__ask p { margin: 0; }
.gs__list { margin: 0; padding: 0; list-style: none; }
.gs__subject { display: block; color: var(--fg); }
.gs__ask { display: grid; gap: 8px; padding: 4px 8px 12px; color: var(--fg-muted); }
.m-note.is-fail { color: var(--ripe-error-fg); }
</style>
