<script setup lang="ts">
import { Link2, MoreHorizontal, RefreshCw, Unlink } from 'lucide-vue-next'
import type { Component } from 'vue'
import type { LinkedItem } from '~/types/chat'
import type { GhItem, GhListItem } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { useLinks } from '~/stores/links'
import { openExternal } from '~/composables/useBackend'
import { itemKey } from '~/utils/githubLinks'
import { stateOf } from '~/utils/linkState'
import { linkTone } from '~/utils/forgeState'
import { checkSummary } from '~/utils/linkChecks'
import { highlight, numberMatch, pickerRows, type Segment } from '~/utils/linkPicker'
import { useForge } from '~/stores/forge'
import { itemNumber, itemSigil, providerOf, siteName } from '~/utils/forge'
import { shortAgo, useNow } from '~/utils/time'

/**
 * The list of the Pull requests tab (GitLab: merge requests): what is linked to the chat in front,
 * then the project's open pull requests and issues, under one field. Typing filters both (a number,
 * a title, a branch); a link, `owner/repo#12` (GitLab `group/project!12`) or a number the list lacks
 * is offered as itself. A row opens its item; the button on a row links it to the chat, or takes it
 * off. Without a chat nothing can be linked: the list only browses.
 */
const props = defineProps<{
  /** The chat to link to; without one the list only browses. */
  chatId?: string
  projectPath: string
  /** The chat's linked items, shown first. */
  linked: LinkedItem[]
}>()
const emit = defineEmits<{ open: [link: LinkedItem]; pick: [link: LinkedItem]; unlink: [link: LinkedItem] }>()

const { t } = useI18n()
const links = useLinks()
const now = useNow()
const query = ref('')
const active = ref(-1)
const busy = ref<string | null>(null)
const error = ref<string | null>(null)

const uid = useId()
const listId = `lk-${uid}`
const optionId = (i: number) => `lk-${uid}-${i}`

onMounted(() => { void links.loadOpen(props.projectPath) })
watch(() => props.projectPath, p => void links.loadOpen(p))

const state = computed(() => links.open[props.projectPath])
/** GitHub's pull requests or GitLab's merge requests: from the list once read, from the remotes before. */
const forge = useForge()
watch(() => props.projectPath, p => forge.ensure(p), { immediate: true })
const provider = computed(() => state.value?.list?.provider ?? forge.providerOf(props.projectPath))
const home = computed(() => state.value?.list ?? forge.links[props.projectPath] ?? null)
const repoName = computed(() => (home.value ? `${home.value.owner}/${home.value.repo}` : null))

/* ---------- the rows ---------- */
interface Row {
  key: string
  number: string
  title: Segment[]
  icon: Component
  tone: string
  /** The line under the title, joined with a middle dot; a word may carry a status colour. */
  meta: Array<{ text: string; tone?: string }>
  tooltip?: string
  link?: LinkedItem
  item?: GhListItem
  reference?: string
}
/** What the last read says about a linked item: its branch, checks and review. */
const readOf = (l: LinkedItem): GhItem | null => links.details[l.key]?.item ?? null
const q = computed(() => query.value.trim())

/** The linked ones as list items, so that one search goes over both. */
const linkedItems = computed(() => props.linked.map((link) => {
  const read = readOf(link)
  return {
    link,
    item: {
      kind: link.kind, url: link.url, number: link.number, title: read?.title ?? link.title ?? `${link.owner}/${link.repo}`,
      state: 'open', headRef: read?.headRef ?? null, author: read?.author?.login ?? null, updatedAt: read?.updatedAt ?? '',
    } satisfies GhListItem as GhListItem,
  }
}))
const openItems = computed<GhListItem[]>(() => {
  const list = state.value?.list
  if (!list) return []
  const taken = new Set(props.linked.map(l => l.key))
  return list.items.filter(i => !taken.has(itemKey(list.host, list.owner, list.repo, i.number, i.kind, list.provider)))
})
const found = computed(() => pickerRows([...linkedItems.value.map(l => l.item), ...openItems.value], q.value, provider.value))

const foreign = (l: LinkedItem) => !!home.value && `${l.owner}/${l.repo}`.toLowerCase() !== repoName.value!.toLowerCase()
const CHECK_TONE = { success: '', failure: 'is-fail', pending: 'is-run' }

function linkedRow(link: LinkedItem, item: GhListItem): Row {
  const read = readOf(link)
  const s = stateOf(link.kind, link.state, read?.stateReason, link.provider)
  const checks = read?.kind === 'pr' && (read.state === 'open' || read.state === 'draft') ? checkSummary(read, t) : null
  const at = read ? Date.parse(read.updatedAt) : Number.NaN
  const meta: Row['meta'] = [{ text: itemNumber(link) }, { text: s.word }]
  // Checks are named while they want a look; all passed is what one expects.
  if (checks && checks.tone !== 'success') meta.push({ text: checks.text, tone: CHECK_TONE[checks.tone] })
  if (read?.reviewDecision && read.reviewDecision !== 'review_required') {
    meta.push({ text: t(`links.item.decision.${read.reviewDecision}`), tone: read.reviewDecision === 'approved' ? 'is-done' : 'is-wait' })
  }
  if (foreign(link)) meta.push({ text: `${link.owner}/${link.repo}` })
  if (read?.headRef) meta.push({ text: read.headRef })
  return {
    key: link.key, number: itemNumber(link), title: highlight(item.title, q.value), icon: s.icon, tone: linkTone(s.tone), meta, link, item,
    tooltip: [link.url, read?.headRef && read.baseRef ? `${read.headRef} → ${read.baseRef}` : '', read?.author ? `${read.author.login}${Number.isNaN(at) ? '' : ` · ${shortAgo(at, now.value)}`}` : ''].filter(Boolean).join('\n'),
  }
}
function openRow(item: GhListItem): Row {
  const s = stateOf(item.kind, item.state, null, provider.value)
  const number = `${itemSigil(item.kind, provider.value)}${item.number}`
  return {
    key: item.url, number, title: highlight(item.title, q.value), icon: s.icon, tone: linkTone(s.tone), item, tooltip: item.url,
    meta: [{ text: number }, { text: item.kind === 'issue' ? s.noun : s.word }, ...(item.headRef ? [{ text: item.headRef }] : [])],
  }
}
/** `#12`, `!12` or `12`: a number looked up in the project's own repository. */
const isNumberRef = (reference: string) => /^[#!]?[0-9]+$/.test(reference)
function referenceRow(reference: string): Row {
  const number = isNumberRef(reference)
  const label = !number ? t('links.picker.openThis') : t(/^[0-9]/.test(reference) ? 'links.picker.openNumber' : 'links.picker.openRef', { number: reference, ref: reference })
  return {
    key: `ref:${reference}`, number: '', title: [{ text: label, hit: false }], icon: Link2, tone: '', reference,
    meta: [{ text: !number ? reference : repoName.value ? t('links.picker.lookedUp', { repo: repoName.value }) : t('links.picker.lookedUpProject') }],
  }
}
const groups = computed(() => {
  const hits = new Set(found.value.items)
  const mine = linkedItems.value.filter(l => hits.has(l.item)).map(l => linkedRow(l.link, l.item))
  const own = new Set(linkedItems.value.map(l => l.item))
  const rest = found.value.items.filter(i => !own.has(i)).map(openRow)
  const out: Array<{ id: string; head: string | null; count: number; rows: Row[]; from: number }> = []
  const add = (id: string, head: string | null, rows: Row[]) => {
    if (rows.length) out.push({ id, head, count: rows.length, rows, from: out.reduce((n, g) => n + g.rows.length, 0) })
  }
  if (found.value.reference) add('ref', null, [referenceRow(found.value.reference)])
  add('linked', t('links.panel.linked'), mine)
  add('open', mine.length ? t('links.state.open') : null, rest)
  return out
})
const rows = computed(() => groups.value.flatMap(g => g.rows))

watch(query, (v) => { active.value = v.trim() ? 0 : -1; error.value = null })
watch(() => rows.value.length, (n) => { if (active.value >= n) active.value = n - 1 })

/* ---------- choosing ---------- */
const refOf = (row: Row) => row.reference ?? row.item!.url
async function run(row: Row, link: boolean) {
  if (busy.value) return
  busy.value = row.key
  error.value = null
  try {
    if (link && props.chatId) {
      await links.linkByReference(props.chatId, refOf(row))
      query.value = ''
    } else {
      emit('pick', await links.lookup(props.projectPath, refOf(row)))
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = null
  }
}
function choose(row: Row | undefined) {
  if (!row) return
  if (row.link) emit('open', row.link)
  else void run(row, false)
}

function move(by: number) {
  const n = rows.value.length
  if (!n) return
  active.value = active.value < 0 ? (by > 0 ? 0 : n - 1) : (active.value + by + n) % n
  nextTick(() => document.getElementById(optionId(active.value))?.scrollIntoView({ block: 'nearest' }))
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
  else if (e.key === 'Enter') { e.preventDefault(); choose(rows.value[active.value] ?? rows.value[0]) }
}

/* ---------- the window's own actions ---------- */
function refresh() {
  void links.loadOpen(props.projectPath, true)
  for (const l of props.linked) void links.load(l, props.projectPath, true, true)
}
const site = computed(() => siteName(provider.value, home.value?.host))
const more = computed<MenuItem[]>(() => {
  const h = home.value
  if (!h) return []
  const base = `https://${h.host}/${h.owner}/${h.repo}`
  const gitlab = provider.value === 'gitlab'
  return [
    { group: t('links.openOn', { site: site.value }), label: t(`links.panel.title.${provider.value}`), onSelect: () => { void openExternal(`${base}${gitlab ? '/-/merge_requests' : '/pulls'}`) } },
    { label: t('links.panel.issues'), onSelect: () => { void openExternal(`${base}${gitlab ? '/-/issues' : '/issues'}`) } },
  ]
})
const firstLoad = computed(() => !state.value?.list && !state.value?.error)
const listError = computed(() => state.value?.error ?? null)
</script>

<template>
  <div class="m-tool">
    <div class="m-tool__r">
      <UiSearch
        v-model="query"
        :label="t(`links.picker.find.${provider}`)"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="rows.length > 0"
        :aria-controls="listId"
        :aria-activedescendant="active >= 0 && rows.length ? optionId(active) : undefined"
        @keydown="onKey"
      />
      <UiIconButton :label="t('common.actions.refresh')" :disabled="state?.loading || undefined" @click="refresh">
        <span v-if="state?.loading" class="btn__spin" aria-hidden="true" /><RefreshCw v-else />
      </UiIconButton>
      <UiMenu v-if="more.length" :items="more" placement="bottom-end" :width="232" :label="t('common.actions.more')">
        <template #default="{ toggle, open }">
          <UiIconButton :label="t('common.actions.more')" :active="open" @click="toggle"><MoreHorizontal /></UiIconButton>
        </template>
      </UiMenu>
    </div>

    <div class="m-tool__b is-under">
      <p v-if="error" class="m-note is-fail selectable" role="alert">{{ error }}</p>
      <LinksHostingButton :error="error" />

      <div v-if="rows.length" :id="listId" role="listbox" :aria-label="t(`links.picker.openList.${provider}`)">
        <div v-for="g in groups" :key="g.id" class="lk__group" role="group" :aria-label="g.head ?? undefined">
          <div v-if="g.head" class="m-head" role="presentation"><b>{{ g.head }}</b><span class="tabular">{{ g.count }}</span></div>
          <div
            v-for="(row, i) in g.rows"
            :id="optionId(g.from + i)"
            :key="row.key"
            class="m-row is-two"
            :class="{ 'is-on': g.from + i === active }"
            role="option"
            :aria-selected="g.from + i === active"
            :aria-busy="busy === row.key || undefined"
            :title="row.tooltip"
            @click="choose(row)"
          >
            <component :is="row.icon" class="lk__icon" :class="row.tone" aria-hidden="true" />
            <span class="m-row__m">
              <span class="lk__title"><template v-for="(seg, s) in row.title" :key="s"><mark v-if="seg.hit">{{ seg.text }}</mark><template v-else>{{ seg.text }}</template></template></span>
              <span class="m-row__s"><template v-for="(m, k) in row.meta" :key="k"><template v-if="k"> · </template><span v-if="k === 0 && row.item && numberMatch(row.item.number, query)" class="tabular">{{ m.text.slice(0, 1) }}<mark>{{ String(row.item.number).slice(0, numberMatch(row.item.number, query)) }}</mark>{{ String(row.item.number).slice(numberMatch(row.item.number, query)) }}</span><span v-else :class="m.tone">{{ m.text }}</span></template></span>
            </span>
            <span class="m-row__e">
              <span v-if="busy === row.key" class="btn__spin" aria-hidden="true" />
              <span v-else-if="chatId" class="m-row__hover">
                <UiIconButton v-if="row.link" tabindex="-1" :label="t('links.panel.unlinkItem', { number: row.number })" @click.stop="emit('unlink', row.link)"><Unlink /></UiIconButton>
                <UiIconButton v-else tabindex="-1" :label="t('links.panel.linkToChat')" @click.stop="run(row, true)"><Link2 /></UiIconButton>
              </span>
            </span>
          </div>
        </div>
      </div>

      <template v-if="listError">
        <p class="m-note selectable" role="alert">{{ t('links.picker.listError', { error: listError }) }} {{ t('links.picker.linkWorks') }}</p>
        <LinksHostingButton :error="listError" />
      </template>
      <p v-else-if="firstLoad" class="m-note" role="status">{{ t(`links.picker.reading.${provider}`) }}</p>
      <p v-else-if="!rows.length" class="m-note">{{ q ? t('links.picker.noMatchOpen') : t('links.picker.noneOpen', { repo: repoName }) }}</p>
    </div>
  </div>
</template>

<style scoped>
.is-under { padding-top: 0; }
.lk__group + .lk__group { margin-top: 8px; }
.m-row > .lk__icon.is-done { color: var(--ripe-done-fg); }
.m-row > .lk__icon.is-fail { color: var(--ripe-error-fg); }
.lk__title { display: block; color: var(--fg); overflow-wrap: anywhere; }
mark { background: none; color: var(--accent-ink); }
.m-note { margin: 0; }
.m-note.is-fail { color: var(--ripe-error-fg); }
</style>
