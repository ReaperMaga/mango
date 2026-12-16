<script setup lang="ts">
import { Check, Lock, Undo2, X } from 'lucide-vue-next'
import type { GitFile, VcsLock } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import type { GitDiffEntry } from '~/stores/git'
import { lockHolder, lockSummary } from '~/utils/vcs'
import { fileLook } from '~/plugin-host/fileHooks'

const props = defineProps<{
  file: GitFile
  /** Which list the row is in: the staged side or the working-tree side of the file. */
  staged: boolean
  expanded: boolean
  diff: GitDiffEntry | null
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
  /** The working copy the path is relative to: what the file's icon is asked of (plugins' icons too). */
  root?: string | null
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
    case '?': return { kind: 'untracked', letter: '?', word: t('git.row.untracked') }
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

const removes = computed(() => state.value.kind === 'untracked')

/** The file's icon and type tint, as the Files view shows it (a plugin's icon included). */
const look = computed(() => {
  const isDir = props.file.path.endsWith('/')
  const got = fileLook({ projectPath: props.root ?? '', path: props.file.path.replace(/\/+$/, ''), name: parts.value.name, isDir, open: false })
  return { icon: got.icon, tint: got.tint ? { color: got.tint } : undefined }
})

/** The checkbox: ticked in the Staged list. Ticking stages (a conflicted file: marks it resolved), clearing unstages. */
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
  <li class="gf" :class="[`gf--${state.kind}`, { 'is-open': expanded, 'is-picked': picked, 'is-confirming': confirming }]">
    <div class="gf__row" @contextmenu="openMenu">
      <button
        type="button"
        role="checkbox"
        class="gf__check"
        :class="{ 'is-on': staged }"
        :aria-checked="staged"
        :aria-label="checkLabel"
        :title="checkLabel"
        :disabled="disabled"
        @click="onCheck"
      >
        <Check v-if="staged" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="gf__main"
        :aria-current="expanded ? 'true' : undefined"
        :aria-haspopup="menu?.length ? 'menu' : undefined"
        :title="`${file.path} · ${state.word}${lock ? `\n${lockText}` : ''}\n${t('git.row.opensDiff')}`"
        @click="emit('open', $event)"
        @keydown="onMainKey"
      >
        <component :is="look.icon" v-if="look.icon" class="gf__icon" :style="look.tint" aria-hidden="true" />
        <span class="gf__name">{{ parts.name }}</span>
        <span v-if="parts.dir" class="gf__dir"><bdi>{{ parts.dir }}</bdi></span>
        <span v-if="lock" class="gf__lock" :class="{ 'is-mine': lock.mine, 'is-blocked': blocked }" aria-hidden="true">
          <Lock /><span v-if="blocked" class="gf__holder">{{ lockHolder(lock) }}</span>
        </span>
        <span class="sr-only">{{ state.word }}<template v-if="lock">. {{ lockText }}</template></span>
      </button>

      <div v-if="confirming" ref="confirmBox" class="gf__confirm" @focusout="onConfirmBlur" @keydown.esc.stop.prevent="emit('cancel')">
        <span class="gf__ask">{{ removes ? t('git.row.askDelete') : t('git.row.askDiscard') }}</span>
        <button ref="confirmBtn" type="button" class="gf__yes" :disabled="disabled" @click="emit('discard')">
          {{ removes ? t('git.row.deleteFile') : t('git.discard') }}
        </button>
        <UiIconButton size="sm" :label="t('git.row.keep')" @click="emit('cancel')"><X /></UiIconButton>
      </div>
      <template v-else>
        <div v-if="!staged && !file.conflicted" class="gf__actions">
          <UiIconButton
            size="sm"
            :label="removes ? t('git.row.delete', { name: parts.name }) : t('git.row.discard', { name: parts.name })"
            :disabled="disabled"
            @click="emit('ask')"
          >
            <Undo2 />
          </UiIconButton>
        </div>
        <span class="gf__state" aria-hidden="true">{{ state.letter }}</span>
      </template>
    </div>
    <UiMenu v-if="menu?.length" ref="menuRef" :items="menu" :width="wide ? 272 : 232" :max-width="wide ? 360 : undefined" :label="t('git.row.actions', { name: parts.name })" />
  </li>
</template>

<style scoped>
/* A grid, so the context menu's empty anchor adds no line box under the row. */
/* The row's height is a variable so the Changes list can fold a row to nothing and back (GitPanel). */
.gf { --gf-row-h: 28px; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); }
/* Checkbox, file icon, name, its folder (faint), and the change's letter at the right edge. */
.gf__row {
  display: flex;
  align-items: center;
  gap: 2px;
  height: var(--gf-row-h);
  margin: 0 6px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  transition: background var(--dur-fast) var(--ease-out);
}
/* Keyboard focus counts as hover; a mouse click leaving focus behind does not. */
.gf__row:hover, .gf__row:has(:focus-visible) { background: var(--bg-hover); }
.gf.is-open > .gf__row, .gf.is-confirming > .gf__row { background: var(--bg-active); }
/* Picked with Ctrl- or Shift-click, for an action over all of them: the accent says which rows it takes. */
.gf.is-picked > .gf__row { background: var(--selection); }
.gf.is-picked > .gf__row:hover, .gf.is-picked > .gf__row:has(:focus-visible) { background: color-mix(in oklch, var(--accent) 36%, transparent); }

/* The checkbox: a hairline square, filled with the accent when the file is staged. */
.gf__check {
  flex: none;
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  margin-right: 6px;
  border-radius: var(--radius-xs);
  box-shadow: inset 0 0 0 1.5px var(--line-strong);
  color: var(--accent-fg);
  transition: background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.gf__check:hover:not(:disabled) { box-shadow: inset 0 0 0 1.5px var(--fg-subtle); }
.gf__check.is-on { background: var(--paint-accent); box-shadow: none; }
.gf__check.is-on:hover:not(:disabled) { background: var(--paint-accent-hover); }
.gf__check:disabled { opacity: 0.5; }
.gf__check svg { width: 10px; height: 10px; stroke-width: 3; }

.gf__main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 100%;
  padding: 0;
  border-radius: var(--radius-xs);
  text-align: left;
  font-size: var(--text-sm);
}
.gf__main:focus-visible { outline-offset: 0; }
.gf__icon { flex: none; width: 14px; height: 14px; stroke-width: 1.75; color: var(--fg-subtle); }

.gf__name {
  flex: 0 1 auto;
  min-width: 0;
  color: var(--fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gf--deleted .gf__name { color: var(--fg-subtle); text-decoration: line-through; text-decoration-color: var(--fg-faint); }
/* Truncates from the left so the nearest folder stays readable. */
.gf__dir {
  flex: 1 1 0;
  min-width: 0;
  direction: rtl;
  text-align: left;
  font-size: var(--text-xs);
  color: var(--fg-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* The change's letter at the right edge, coloured by its kind. */
.gf__state {
  flex: none;
  width: 14px;
  margin-left: var(--space-1);
  font-family: var(--font-mono);
  font-size: var(--text-2xs);
  font-weight: 600;
  line-height: 1;
  text-align: center;
  color: var(--state);
}
.gf--modified { --state: var(--ripe-running-fg); }
.gf--renamed { --state: var(--ripe-queued-fg); }
.gf--added { --state: var(--diff-add-fg); }
.gf--deleted { --state: var(--diff-del-fg); }
.gf--untracked { --state: var(--fg-faint); }
.gf--conflict { --state: var(--ripe-error-fg); }

/* Lock mark: mine in mango ink; someone else's in blush (it needs a word with them), with who holds it. */
.gf__lock {
  flex: 0 1 auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 45%;
  min-width: 0;
  color: var(--fg-subtle);
}
.gf__lock svg { width: 12px; height: 12px; flex: none; stroke-width: 1.85; }
.gf__lock.is-mine { color: var(--accent-ink); }
.gf__lock.is-blocked { color: var(--ripe-waiting-fg); }
.gf__holder {
  min-width: 0;
  font-size: var(--text-2xs);
  font-weight: 560;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* The row's actions need the room while they show; the tooltip still names the holder. */
.gf__row:hover .gf__holder, .gf__row:has(:focus-visible) .gf__holder { display: none; }

.gf__actions { flex: none; display: none; align-items: center; gap: 1px; }
.gf__row:hover .gf__actions, .gf__row:has(:focus-visible) .gf__actions { display: flex; }

.gf__confirm { flex: none; display: flex; align-items: center; gap: var(--space-1); margin-right: -4px; }
.gf__ask { padding: 0 2px 0 var(--space-1); font-size: var(--text-xs); font-weight: 560; color: var(--fg-muted); white-space: nowrap; }
.gf__yes {
  height: 22px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-xs);
  border: 1px solid color-mix(in oklch, var(--ripe-error) 45%, transparent);
  font-size: var(--text-xs);
  font-weight: 560;
  color: var(--ripe-error-fg);
  white-space: nowrap;
  transition: background var(--dur-fast) var(--ease-out);
}
.gf__yes:hover:not(:disabled) { background: color-mix(in oklch, var(--ripe-error) 14%, transparent); }
.gf__yes:disabled { opacity: 0.55; }
</style>
