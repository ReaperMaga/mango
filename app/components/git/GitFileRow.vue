<script setup lang="ts">
import { Lock, Undo2, X } from 'lucide-vue-next'
import type { GitFile, VcsLock } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { lockHolder, lockSummary } from '~/utils/vcs'

const props = defineProps<{
  file: GitFile
  /** All of the file goes into the next commit. */
  staged: boolean
  /** Part of it does: it changed again after it was staged. */
  partial?: boolean
  /** Its diff is in front. */
  expanded: boolean
  /** The row is asking "Discard?" */
  confirming: boolean
  /** An action is running: row actions wait. */
  disabled: boolean
  /** Unity VCS: the lock on this file, if any. */
  lock?: VcsLock | null
  /** Items of the row's context menu (right-click, or the context-menu key); none: no menu. */
  menu?: MenuItem[] | null
  /** A menu about several picked files: its rows name how many each takes, so it gets more room. */
  wide?: boolean
  /** The row is one of several picked for an action (its menu then acts on all of them). */
  picked?: boolean
}>()

const emit = defineEmits<{
  /** The row was clicked: the panel opens its diff, or picks it with Ctrl/Shift held. */
  open: [event: MouseEvent]
  /** Right-click (or the context-menu key): the panel fixes the pick before the menu opens. */
  context: []
  stage: []
  unstage: []
  /** First step of discarding: ask. */
  ask: []
  cancel: []
  /** Second step: do it. */
  discard: []
}>()

const { t } = useI18n()

type Kind = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict'

const state = computed<{ kind: Kind; letter: string; word: string }>(() => {
  const f = props.file
  if (f.conflicted) return { kind: 'conflict', letter: 'U', word: t('git.row.conflict') }
  const code = props.staged ? f.index : f.worktree
  switch (code) {
    case '?': return { kind: 'untracked', letter: 'A', word: t('git.row.untracked') }
    case 'A': return { kind: 'added', letter: 'A', word: t('git.state.added') }
    case 'D': return { kind: 'deleted', letter: 'D', word: t('git.state.deleted') }
    case 'R': return { kind: 'renamed', letter: 'R', word: f.origPath ? t('git.renamedFrom', { path: f.origPath }) : t('git.state.renamed') }
    case 'C': return { kind: 'renamed', letter: 'C', word: f.origPath ? t('git.row.copiedFrom', { path: f.origPath }) : t('git.state.copied') }
    default: return { kind: 'modified', letter: code ?? 'M', word: t('git.state.modified') }
  }
})

const parts = computed(() => {
  const path = props.file.path.replace(/\/+$/, '')
  const cut = path.lastIndexOf('/')
  return { name: path.slice(cut + 1), dir: cut > 0 ? path.slice(0, cut) : '' }
})

/** The letter's colour. */
const tone = computed(() => ({ modified: 'is-run', added: 'is-done', untracked: 'is-done', renamed: 'is-done', deleted: 'is-fail', conflict: 'is-wait' })[state.value.kind])

const removes = computed(() => state.value.kind === 'untracked')

/** The checkbox: ticked when the file is staged. Ticking stages (a conflicted file: marks it resolved), clearing unstages. */
const checkLabel = computed(() => {
  if (props.staged) return t('git.row.unstage', { name: parts.value.name })
  return props.file.conflicted ? t('git.row.resolve', { name: parts.value.name }) : t('git.row.stage', { name: parts.value.name })
})
function onCheck() {
  if (props.staged) emit('unstage')
  else emit('stage')
}

/** Someone else holds the file: checking in this change will be refused until they let go. */
const blocked = computed(() => !!props.lock && !props.lock.mine)
const lockText = computed(() => (props.lock ? lockSummary(props.lock) : ''))

const menuRef = ref<{ showAt: (x: number, y: number) => void } | null>(null)
/**
 * The menu's items come from the panel and depend on the pick this press makes: tell it first, let it
 * re-render this row, then open the menu it now offers.
 */
async function openMenu(e: MouseEvent) {
  e.preventDefault()
  emit('context')
  await nextTick()
  if (!props.menu?.length) return
  menuRef.value?.showAt(e.clientX, e.clientY)
}
/** The context-menu key or Shift+F10 on the focused row opens the menu under it. */
async function onMainKey(e: KeyboardEvent) {
  if (!(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return
  e.preventDefault()
  // Read now: the event's current target is let go once the handler returns.
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  emit('context')
  await nextTick()
  if (!props.menu?.length) return
  menuRef.value?.showAt(r.left + 24, r.bottom)
}

/* Leaving the question unanswered withdraws it: a click elsewhere, Tab away, or Escape. */
const confirmBox = ref<HTMLElement | null>(null)
const confirmBtn = ref<HTMLButtonElement | null>(null)
function onOutsidePress(e: MouseEvent) {
  if (!confirmBox.value?.contains(e.target as Node)) emit('cancel')
}
function onConfirmBlur(e: FocusEvent) {
  // No related target means the press landed on something unfocusable (or, in
  // WebKit, on one of our own buttons): the press handler decides that case.
  const next = e.relatedTarget as Node | null
  if (next && !confirmBox.value?.contains(next)) emit('cancel')
}
watch(() => props.confirming, async (on) => {
  document.removeEventListener('mousedown', onOutsidePress, true)
  if (!on) return
  document.addEventListener('mousedown', onOutsidePress, true)
  await nextTick()
  confirmBtn.value?.focus()
})
onBeforeUnmount(() => document.removeEventListener('mousedown', onOutsidePress, true))
</script>

<template>
  <li class="gf">
    <div class="m-row can gf__row" :class="{ 'is-on': expanded || picked || confirming }" @contextmenu="openMenu">
      <UiCheckbox :model-value="staged" :indeterminate="partial" :aria-label="checkLabel" :title="checkLabel" :disabled="disabled" @update:model-value="onCheck" />
      <button
        type="button"
        class="m-row__t gf__main"
        :aria-current="expanded ? 'true' : undefined"
        :aria-haspopup="menu?.length ? 'menu' : undefined"
        :title="`${file.path} · ${state.word}${partial ? ` · ${t('git.row.partly')}` : ''}${lock ? `\n${lockText}` : ''}\n${t(file.conflicted ? 'git.row.opensMerge' : 'git.row.opensDiff')}`"
        @click="emit('open', $event)"
        @keydown="onMainKey"
      >
        <span class="m-cut gf__name" :class="{ 'is-gone': state.kind === 'deleted' }">{{ parts.name }}</span>
        <span v-if="parts.dir" class="gf__dir"><bdi>{{ parts.dir }}</bdi></span>
        <span class="sr-only">{{ state.word }}<template v-if="lock">. {{ lockText }}</template></span>
      </button>

      <div v-if="confirming" ref="confirmBox" class="m-row__e gf__confirm" @focusout="onConfirmBlur" @keydown.esc.stop.prevent="emit('cancel')">
        <span>{{ removes ? t('git.row.askDelete') : t('git.row.askDiscard') }}</span>
        <button ref="confirmBtn" type="button" class="gf__yes" :disabled="disabled" @click="emit('discard')">{{ removes ? t('git.row.deleteFile') : t('git.discard') }}</button>
        <UiIconButton :label="t('git.row.keep')" @click="emit('cancel')"><X /></UiIconButton>
      </div>
      <span v-else class="m-row__e">
        <span v-if="lock" class="gf__lock" :class="{ 'is-wait': blocked }" aria-hidden="true"><Lock /><span v-if="blocked" class="m-cut">{{ lockHolder(lock) }}</span></span>
        <span v-if="!staged && !file.conflicted" class="m-row__hover gf__act">
          <UiIconButton :label="removes ? t('git.row.delete', { name: parts.name }) : t('git.row.discard', { name: parts.name })" :disabled="disabled" @click="emit('ask')"><Undo2 /></UiIconButton>
        </span>
        <span class="gf__state" :class="tone" aria-hidden="true">{{ state.letter }}</span>
      </span>
    </div>
    <UiMenu v-if="menu?.length" ref="menuRef" :items="menu" :width="wide ? 272 : 232" :max-width="wide ? 360 : undefined" :label="t('git.row.actions', { name: parts.name })" />
  </li>
</template>

<style scoped>
/* A grid, so the context menu's empty anchor adds no line box under the row. */
.gf { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); }
.gf__main { height: var(--h-row); align-items: center; }
.gf__main:focus-visible { outline: 0; }
.gf__row:has(.gf__main:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.gf__name { color: var(--fg); }
.gf__name.is-gone { text-decoration: line-through; }
/* Cut from the left, so the nearest folder stays readable. */
.gf__dir { flex: 1 1 0; min-width: 0; direction: rtl; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-xs); color: var(--fg-subtle); }
.gf__state { width: 12px; text-align: center; }
.gf__act { margin: 0 -8px 0 0; }
.gf__lock { display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 112px; }
.gf__lock svg { width: 14px; height: 14px; flex: none; stroke-width: 1.75; }
.gf__yes { height: 20px; border-radius: var(--radius-xs); color: var(--ripe-error-fg); }
.gf__yes:hover { text-decoration: underline; }
</style>
