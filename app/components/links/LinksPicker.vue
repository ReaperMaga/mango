<script setup lang="ts">
import { Link2, MessageSquare, RefreshCw, Search } from 'lucide-vue-next'
import type { LinkedItem } from '~/types/chat'
import type { GhListItem } from '~/types/ipc'
import { useLinks } from '~/stores/links'
import { itemKey } from '~/utils/githubLinks'
import { stateOf } from '~/utils/linkState'
import { highlight, numberMatch, pickerRows } from '~/utils/linkPicker'
import { useForge } from '~/stores/forge'
import { itemSigil } from '~/utils/forge'

/**
 * Picking a pull request (GitLab: merge request) or issue to link to a chat: one field over the
 * project's open ones. Typing filters them (a number, a title, a branch); a link, `owner/repo#12`
 * (GitLab `group/project!12`) or a number the list lacks is offered as itself. Enter links the
 * highlighted row.
 *
 * Without a chat it only browses: the row chosen is read and handed back (`pick`), linked to nothing.
 */

const props = withDefaults(defineProps<{
  /** The chat to link to; without one the picker browses (see `pick`). */
  chatId?: string
  projectPath: string
  /** Keys already linked to the chat: not offered again. */
  linked?: string[]
  /** Fills the tool window (the empty state) rather than sitting under its header (the link form). */
  fill?: boolean
  autofocus?: boolean
}>(), { chatId: undefined, linked: () => [], fill: false, autofocus: false })

const emit = defineEmits<{ linked: []; cancel: []; pick: [link: LinkedItem] }>()

/** Browsing (no chat): a row opens its item rather than linking it. */
const browsing = computed(() => !props.chatId)

const { t } = useI18n()
const links = useLinks()
const query = ref('')
const active = ref(0)
const busy = ref<string | null>(null)
const error = ref<string | null>(null)
const input = ref<HTMLInputElement | null>(null)

const uid = useId()
const listId = `lp-pick-${uid}`
const optionId = (i: number) => `lp-pick-${uid}-${i}`

onMounted(() => {
  void links.loadOpen(props.projectPath)
  if (props.autofocus) input.value?.focus()
})
watch(() => props.projectPath, p => void links.loadOpen(p))

const state = computed(() => links.open[props.projectPath])
/** GitHub's pull requests or GitLab's merge requests: from the list once read, from the remotes before. */
const forge = useForge()
watch(() => props.projectPath, p => forge.ensure(p), { immediate: true })
const provider = computed(() => state.value?.list?.provider ?? forge.providerOf(props.projectPath))
const sigil = (kind: GhListItem['kind']) => itemSigil(kind, provider.value)
const repoName = computed(() => (state.value?.list ? `${state.value.list.owner}/${state.value.list.repo}` : null))
const available = computed<GhListItem[]>(() => {
  const list = state.value?.list
  if (!list) return []
  const taken = new Set(props.linked)
  return list.items.filter(i => !taken.has(itemKey(list.host, list.owner, list.repo, i.number, i.kind, list.provider)))
})
const rows = computed(() => pickerRows(available.value, query.value, provider.value))

/** What each row links, in order: the typed reference first when there is one. */
type Row = { kind: 'reference'; reference: string } | { kind: 'item'; item: GhListItem }
const options = computed<Row[]>(() => [
  ...(rows.value.reference ? [{ kind: 'reference' as const, reference: rows.value.reference }] : []),
  ...rows.value.items.map(item => ({ kind: 'item' as const, item })),
])

watch(query, () => { active.value = 0; error.value = null })
watch(() => options.value.length, (n) => { if (active.value >= n) active.value = Math.max(0, n - 1) })

const firstLoad = computed(() => !!state.value?.loading && !state.value.list)
const listError = computed(() => (state.value?.list ? null : state.value?.error ?? null))
const searching = computed(() => !!query.value.trim())

async function choose(row: Row | undefined) {
  if (!row || busy.value) return
  const reference = row.kind === 'reference' ? row.reference : row.item.url
  busy.value = reference
  error.value = null
  try {
    if (props.chatId) {
      await links.linkByReference(props.chatId, reference)
      query.value = ''
      emit('linked')
    } else {
      emit('pick', await links.lookup(props.projectPath, reference))
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = null
  }
}

function move(by: number) {
  const n = options.value.length
  if (!n) return
  active.value = (active.value + by + n) % n
  nextTick(() => document.getElementById(optionId(active.value))?.scrollIntoView({ block: 'nearest' }))
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
  else if (e.key === 'Enter') { e.preventDefault(); void choose(options.value[active.value]) }
  else if (e.key === 'Escape') {
    e.preventDefault()
    // Keep the Esc from closing anything around the picker while it clears the field.
    if (query.value) { e.stopPropagation(); query.value = '' }
    else emit('cancel')
  }
}

const isBusy = (row: Row) => busy.value === (row.kind === 'reference' ? row.reference : row.item.url)
/** `#12`, `!12` or `12`: a number looked up in the project's own repository. */
const isNumberRef = (reference: string) => /^[#!]?[0-9]+$/.test(reference)
const refLabel = (reference: string) => {
  if (!isNumberRef(reference)) return browsing.value ? t('links.picker.openThis') : t('links.picker.linkThis')
  // A bare number on GitLab: a merge request with that number, else the issue.
  if (/^[0-9]/.test(reference)) return browsing.value ? t('links.picker.openNumber', { number: reference }) : t('links.picker.linkNumber', { number: reference })
  return browsing.value ? t('links.picker.openRef', { ref: reference }) : t('links.picker.linkRef', { ref: reference })
}
</script>

<template>
  <!-- The shared menu rows (base.css `.pop-*`): floating under the link button, or filling the window when the chat has nothing linked. -->
  <div class="pick" :class="{ 'pick--fill': fill }">
    <div class="pick__field">
      <div class="pop-search pick__search" :class="{ 'is-invalid': error }">
        <component :is="browsing ? Search : Link2" aria-hidden="true" />
        <input
          ref="input"
          v-model="query"
          type="text"
          role="combobox"
          :aria-label="browsing ? t(`links.picker.find.${provider}`) : t(`links.picker.toLink.${provider}`)"
          aria-autocomplete="list"
          :aria-expanded="options.length > 0"
          :aria-controls="listId"
          :aria-activedescendant="options.length ? optionId(active) : undefined"
          :aria-invalid="!!error || undefined"
          :aria-describedby="error ? `${listId}-error` : undefined"
          :placeholder="browsing ? t(`links.picker.findPlaceholder.${provider}`) : t(`links.picker.linkPlaceholder.${provider}`)"
          spellcheck="false"
          autocomplete="off"
          @keydown="onKey"
        >
      </div>
      <p v-if="error" :id="`${listId}-error`" class="pick__error selectable" role="alert">{{ error }}</p>
      <LinksHostingButton class="pick__hosting" :error="error" />
    </div>

    <div class="pick__scroll">
      <div v-if="firstLoad" class="pick__skeleton" :aria-label="t(`links.picker.reading.${provider}`)" role="status">
        <span v-for="n in 4" :key="n" class="pick__ghost"><span /><span /></span>
      </div>

      <template v-else>
        <div v-if="state?.list || options.length" class="pop-head pick__group">
          <span class="pick__group-name">{{ searching ? t('links.picker.matches') : t('links.picker.openIn', { repo: repoName }) }}</span>
          <span class="pop-count tabular">{{ rows.items.length }}</span>
          <UiIconButton
            v-if="!searching && state?.list"
            class="pick__refresh"
            :class="{ 'is-spinning': state?.loading }"
            size="sm"
            :label="t('links.picker.listAgain')"
            :disabled="state?.loading || undefined"
            @click="links.loadOpen(projectPath, true)"
          >
            <RefreshCw />
          </UiIconButton>
        </div>

        <ul v-if="options.length" :id="listId" class="pick__list" role="listbox" :aria-label="t(`links.picker.openList.${provider}`)">
          <li
            v-for="(row, i) in options"
            :id="optionId(i)"
            :key="row.kind === 'reference' ? `ref:${row.reference}` : row.item.url"
            class="pop-row pick__row"
            :class="{ 'is-active': i === active, 'is-busy': isBusy(row) }"
            role="option"
            :aria-selected="i === active"
            :title="row.kind === 'item' ? row.item.url : undefined"
            @pointermove="active = i"
            @mousedown.prevent
            @click="choose(row)"
          >
            <template v-if="row.kind === 'reference'">
              <span class="pop-ic pick__ic"><Link2 aria-hidden="true" /></span>
              <span class="pick__text">
                <span class="pick__name">{{ refLabel(row.reference) }}</span>
                <span class="pick__sub"><span class="pick__ell">{{ isNumberRef(row.reference) ? (repoName ? t('links.picker.lookedUp', { repo: repoName }) : t('links.picker.lookedUpProject')) : row.reference }}</span></span>
              </span>
            </template>
            <template v-else>
              <!-- No icon column: the state icon sits inline before its word, so the titles start at the row's edge. -->
              <span class="pick__text">
                <span class="pick__name"><span class="pick__num tabular">{{ sigil(row.item.kind) }}<mark v-if="numberMatch(row.item.number, query)">{{ String(row.item.number).slice(0, numberMatch(row.item.number, query)) }}</mark>{{ String(row.item.number).slice(numberMatch(row.item.number, query)) }}</span> <template v-for="(seg, s) in highlight(row.item.title, query)" :key="s"><mark v-if="seg.hit">{{ seg.text }}</mark><template v-else>{{ seg.text }}</template></template></span>
                <span class="pick__sub">
                  <span class="pick__state" :class="`is-${stateOf(row.item.kind, row.item.state, null, provider).tone}`"><component :is="stateOf(row.item.kind, row.item.state, null, provider).icon" class="pick__icon pick__icon--inline" :class="`is-${stateOf(row.item.kind, row.item.state, null, provider).tone}`" aria-hidden="true" />{{ stateOf(row.item.kind, row.item.state, null, provider).word }}</span>
                  <span v-if="row.item.kind === 'pr'" class="pick__ell pick__branch">{{ row.item.headRef }}</span>
                  <span v-else class="pick__ell">{{ t('links.noun.issue') }}</span>
                </span>
              </span>
            </template>
            <span class="pick__end" aria-hidden="true">
              <span v-if="isBusy(row)" class="pick__spin" />
              <span v-else-if="i === active" class="kbd-chip pick__kbd">Enter</span>
            </span>
          </li>
        </ul>

        <p v-else-if="listError" class="pick__note selectable">
          {{ t('links.picker.listError', { error: listError }) }}
          <span class="pick__note-hint">{{ t('links.picker.linkWorks') }}</span>
          <LinksHostingButton class="pick__hosting" :error="listError" />
        </p>
        <p v-else-if="searching" class="pick__note">{{ browsing ? t('links.picker.noMatchOpen') : t('links.picker.noMatchLink') }}</p>
        <p v-else-if="state?.list" class="pick__note">{{ browsing ? t('links.picker.noneOpen', { repo: repoName }) : t('links.picker.noneLink', { repo: repoName }) }}</p>
      </template>
    </div>

    <p v-if="fill" class="pick__foot"><MessageSquare aria-hidden="true" />{{ browsing ? t('links.picker.openChat') : t(`links.picker.agentLinks.${provider}`) }}</p>
  </div>
</template>

<style scoped>
.pick { display: flex; flex-direction: column; min-height: 0; }
.pick--fill { flex: 1; }

.pick__field { flex: none; display: grid; gap: 6px; }
/* The search row of a menu (`.pop-search`). Inside the floating surface it reaches its edges; in the window it sits under the tabs. */
.pick__search { margin: 0; }
.pick:not(.pick--fill) .pick__search { margin: calc(var(--space-1) * -1) calc(var(--space-1) * -1) 0; }
.pick--fill .pick__search { padding: 0 14px; }
.pick__search:focus-within svg { color: var(--fg-subtle); }
.pick__search input { caret-color: var(--accent); }
.pick__search.is-invalid { border-bottom-color: color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.pick__error { margin: 0; padding: 0 var(--space-3); font-size: var(--text-xs); color: var(--ripe-error-fg); overflow-wrap: anywhere; }

.pick__scroll { flex: 1; min-height: 0; overflow: auto; }
.pick:not(.pick--fill) .pick__scroll { max-height: 320px; }
.pick--fill .pick__scroll { padding: 0 var(--space-2) var(--space-2); }

.pick__group { padding-right: 2px; }
.pick__group-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.pick__refresh { margin-left: auto; }
.pick__refresh.is-spinning :deep(svg) { animation: pick-spin 0.8s linear infinite; }

.pick__list { margin: 0; padding: 0; list-style: none; display: grid; gap: 1px; }
/* A menu row that holds two lines: the title over the state and branch. */
.pick__row { align-items: flex-start; min-height: 0; padding: 6px var(--space-2); white-space: normal; cursor: pointer; }
/* Only the window's list keeps a row lit while the field has the keys; a resting list is not highlighted. */
.pick--fill:not(:focus-within) .pick__row.is-active:not(:hover) { background: none; }
.pick__row.is-busy { color: var(--fg); }
.pick__ic { height: 18px; }
.pick__icon { width: 15px; height: 15px; stroke-width: 1.85; }
.pick__text { flex: 1; display: grid; gap: 1px; min-width: 0; }
.pick__name { font-size: var(--text-sm); line-height: 1.45; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.pick__row.is-active .pick__name { color: var(--fg); }
.pick__num { color: var(--fg-subtle); }
.pick__sub { display: flex; gap: 6px; min-width: 0; font-size: var(--text-xs); line-height: 1.5; color: var(--fg-faint); white-space: nowrap; }
.pick__state { display: inline-flex; align-items: center; gap: 4px; font-weight: 560; }
.pick__icon--inline { width: 13px; height: 13px; flex: none; }
.pick__ell { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.pick__branch { font-family: var(--font-mono); font-size: var(--text-2xs); }
mark { background: none; color: var(--fg); font-weight: 650; }
.pick__end { flex: none; align-self: center; display: flex; align-items: center; min-width: 0; }
.pick__kbd { display: none; }
.pick:focus-within .pick__row.is-active .pick__kbd { display: inline-grid; }
.pick__spin { width: 12px; height: 12px; border-radius: 50%; border: 1.75px solid var(--fg-subtle); border-right-color: transparent; animation: pick-spin 0.7s linear infinite; }
@keyframes pick-spin { to { transform: rotate(360deg); } }

.pick__note { margin: 0; padding: var(--space-2) var(--space-2) var(--space-1); font-size: var(--text-sm); color: var(--fg-subtle); max-width: 52ch; overflow-wrap: anywhere; }
.pick__note-hint { display: block; margin-top: 2px; color: var(--fg-faint); }
.pick__hosting { margin: 0 var(--space-2); }

.pick__skeleton { display: grid; gap: 2px; padding: var(--space-1) 0 0; }
.pick__ghost { display: grid; gap: 6px; padding: 8px var(--space-2) 8px calc(var(--space-2) + 25px); }
.pick__ghost span { display: block; height: 8px; border-radius: var(--radius-xs); background: var(--bg-hover); animation: pick-pulse 1.4s var(--ease-in-out) infinite alternate; }
.pick__ghost span + span { width: 38%; height: 6px; }
.pick__ghost:nth-child(2) span:first-child { width: 72%; }
.pick__ghost:nth-child(3) span:first-child { width: 84%; }
.pick__ghost:nth-child(4) span:first-child { width: 60%; }
@keyframes pick-pulse { to { opacity: 0.45; } }

.pick__foot {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: var(--space-2) var(--space-4);
  border-top: 1px solid var(--line-soft);
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--fg-faint);
}
.pick__foot svg { flex: none; width: 13px; height: 13px; stroke-width: 1.85; }

.pick__icon.is-running { color: var(--ripe-running); }
.pick__icon.is-queued { color: var(--ripe-queued); }
.pick__icon.is-done { color: var(--ripe-done); }
.pick__icon.is-error { color: var(--ripe-error); }
.pick__state.is-running { color: var(--ripe-running-fg); }
.pick__state.is-queued { color: var(--ripe-queued-fg); }
.pick__state.is-done { color: var(--ripe-done-fg); }
.pick__state.is-error { color: var(--ripe-error-fg); }

@media (prefers-reduced-motion: reduce) {
  .pick__ghost span, .pick__refresh.is-spinning :deep(svg) { animation: none; }
}
</style>
