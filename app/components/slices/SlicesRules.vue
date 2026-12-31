<script setup lang="ts">
import { LIMITS } from '~/slices/contract'
import { loadReviewRules, RulesChanged, saveReviewRules, suggestReviewRules, type ReviewRules } from '~/composables/reviewRules'
import { formatLocale } from '~/i18n'
import { isEnvPath } from '~/utils/envPath'
import { keepTyped, withRules, writeRules } from '~/utils/reviewRules'
import { modLabel } from '~/composables/useShortcuts'

/**
 * The review rules of a project, in a window: a box with one rule on a line, or the project's own page of them as it is.
 * Suggestions go into the box like typed text; only Save writes. What was typed is never lost: closing asks, and when the
 * file changed meanwhile the typed lines stay below what it says now.
 */
const props = defineProps<{ open: boolean; path: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()

const box = ref<{ el: HTMLTextAreaElement | null; focus(): void } | null>(null)
const saveButton = ref<{ $el: HTMLElement } | null>(null)
const was = shallowRef<ReviewRules | null>(null)
const text = ref('')
/** Why the rules could not be read: there is nothing to write in then. */
const unread = ref('')
const note = ref<{ text: string; bad?: boolean; stays?: boolean } | null>(null)
const thinking = ref(false)
const saving = ref(false)
/** Closing was asked for with something unsaved. */
const leaving = ref(false)

/** Counts what was asked for, so an answer that nobody waits for any more is dropped. */
let turn = 0
/** The question to a model that is under way. */
let question: AbortController | null = null
function begin() {
  question?.abort()
  question = null
  return ++turn
}

const file = computed(() => (was.value ? writeRules(was.value.file, text.value) : ''))
const dirty = computed(() => !!was.value && file.value !== (was.value.file ?? ''))
const said = computed(() => note.value ?? (file.value.length > LIMITS.rules ? { text: t('slices.rules.long', { n: LIMITS.rules.toLocaleString(formatLocale()) }), bad: false } : null))

async function load() {
  const mine = begin()
  was.value = note.value = null
  text.value = unread.value = ''
  thinking.value = saving.value = leaving.value = false
  try {
    const rules = await loadReviewRules(props.path)
    if (mine !== turn) return
    was.value = rules
    text.value = rules.text
    await nextTick()
    const area = box.value?.el
    area?.focus()
    // A list is gone on with at its end, a page is read from its beginning.
    const at = rules.list ? rules.text.length : 0
    area?.setSelectionRange(at, at)
    if (area) area.scrollTop = rules.list ? area.scrollHeight : 0
  } catch (e) {
    if (mine === turn) unread.value = (e as Error).message
  }
}
watch([() => props.open, () => props.path], ([open]) => { if (open) void load(); else begin() }, { immediate: true })
onBeforeUnmount(begin)

/** Puts `next` into the box the way typing does, so that undo takes it back. */
function put(next: string, select: boolean) {
  const area = box.value?.el
  if (!area || next === area.value) return
  const caret = document.activeElement === area ? [area.selectionStart, area.selectionEnd] as const : null
  let at = 0
  while (at < next.length && next[at] === area.value[at]) at++
  area.focus()
  area.setSelectionRange(at, area.value.length)
  const rest = next.slice(at)
  if (!document.execCommand(rest ? 'insertText' : 'delete', false, rest)) {
    area.setRangeText(rest, at, area.value.length)
    text.value = next
  }
  if (!select) area.setSelectionRange(next.length, next.length)
  // Whoever is writing goes on where they are.
  else if (caret) area.setSelectionRange(...caret)
  else area.setSelectionRange(at + rest.length - rest.trimStart().length, next.trimEnd().length)
  area.scrollTop = area.scrollHeight
}

async function suggest() {
  if (!was.value || thinking.value || saving.value) return
  const mine = turn
  const { signal } = question = new AbortController()
  note.value = null
  thinking.value = true
  try {
    const ideas = await suggestReviewRules(props.path, text.value, signal)
    if (mine !== turn || saving.value) return
    const next = withRules({ text: text.value, list: was.value.list }, ideas)
    if (next === text.value) note.value = { text: t('slices.rules.none') }
    else put(next, true)
  } catch (e) {
    if (!signal.aborted) note.value = { text: t('slices.rules.failed', { why: (e as Error).message }), bad: true }
  } finally {
    if (mine === turn) thinking.value = false
  }
}

async function save() {
  if (!was.value || saving.value) return
  const mine = turn
  // What is saved is what stands there now.
  question?.abort()
  note.value = null
  leaving.value = false
  saving.value = true
  try {
    await saveReviewRules(props.path, was.value, text.value)
    if (mine === turn) emit('close')
  } catch (e) {
    if (mine !== turn) return
    saving.value = false
    await nextTick()
    if (e instanceof RulesChanged) {
      const next = keepTyped(e.now, was.value, text.value)
      was.value = e.now
      put(next, false)
      note.value = { text: e.message, stays: true }
    } else {
      note.value = { text: (e as Error).message, bad: true }
      box.value?.focus()
    }
  }
}

function typed() {
  leaving.value = false
  if (!note.value?.stays) note.value = null
}
/** Asked to close: at once, or once the person said what becomes of their words. Asked again, they go on writing. */
async function leave() {
  if (!dirty.value) return emit('close')
  leaving.value = !leaving.value
  await nextTick()
  if (leaving.value) saveButton.value?.$el.focus()
  else box.value?.focus()
}
</script>

<template>
  <UiDialog :open="open" :title="t('slices.rules.title')" :width="600" :dismissible="!saving" @close="leave">
    <template v-if="unread">
      <p class="is-fail" role="alert">{{ unread }}</p>
      <div class="m-acts"><UiButton size="sm" data-autofocus @click="load">{{ t('common.actions.retry') }}</UiButton></div>
    </template>
    <div v-else class="ru" :class="{ 'is-said': said }" @keydown.enter="e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); void save() } }">
      <p class="m-second">{{ was && !was.list ? t('slices.rules.saysFile') : t('slices.rules.says') }}</p>
      <UiTextarea
        ref="box"
        v-model="text"
        class="ru__box"
        :class="{ 'is-list': !was || was.list }"
        :rows="5"
        :grow="24"
        :readonly="!was || saving"
        :aria-busy="!was || undefined"
        :aria-label="t('slices.rules.title')"
        :placeholder="was ? t('slices.rules.example') : isEnvPath(path) ? t('common.actions.loading') : ''"
        @input="typed"
      />
      <p v-if="said" :class="said.bad ? 'is-fail' : 'm-second'" :role="said.bad ? 'alert' : 'status'">{{ said.text }}</p>
      <div v-if="leaving" class="m-acts" role="alertdialog" :aria-label="t('slices.rules.leave')">
        <span class="m-grow">{{ t('slices.rules.leave') }}</span>
        <UiButton size="sm" @click="emit('close')">{{ t('files.editor.dontSave') }}</UiButton>
        <UiButton ref="saveButton" size="sm" variant="primary" @click="save">{{ t('slices.rules.save') }}</UiButton>
      </div>
      <div v-else class="m-acts">
        <UiButton size="sm" :loading="thinking" :disabled="!was || saving || undefined" @click="suggest">
          {{ thinking ? t('slices.rules.thinking') : text.trim() ? t('slices.rules.more') : t('slices.rules.first') }}
        </UiButton>
        <span class="m-grow" />
        <UiButton size="sm" variant="primary" :loading="saving" :disabled="!was || undefined" :kbd="`${modLabel()} Enter`" @click="save">{{ t('slices.rules.save') }}</UiButton>
      </div>
    </div>
  </UiDialog>
</template>

<style scoped>
.ru { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.ru > p { margin: 0; overflow-wrap: anywhere; text-wrap: pretty; }
.ru__box { padding: 11px 15px; font-size: var(--text-lg); }
/* What stands around it stays in view in a low window, also a few lines of what went wrong. */
.ru__box :deep(textarea) { max-height: calc(84vh - 184px); line-height: var(--lh-lg); }
.ru.is-said .ru__box :deep(textarea) { max-height: calc(84vh - 260px); }
/* One rule, one line: far enough apart to be told from a rule that goes on in the next line. */
.ru__box.is-list :deep(textarea) { line-height: calc(var(--lh-lg) + 4px); }
</style>
