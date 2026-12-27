<script setup lang="ts">
import { ChevronDown, ChevronRight, Ellipsis, Plus } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useOrchestrator } from '~/stores/orchestrator'
import { hasUnreadResult, type Thread } from '~/types/chat'
import { sidebarRun, sidebarSections, sidebarShown, sidebarTeam, type SidebarFolds } from '~/utils/sidebar'
import { sharedLines, treeLines, type TreeLine } from '~/utils/treeLines'
import { useSidebarRows } from '~/composables/sidebarRows'

/**
 * What a project holds, in the sidebar: its Orchestrator run, its chats (with their sub-agent chats, forks and called
 * agents under them) and, when asked for in the project's menu, its settled and archived ones. Under a project's row they
 * hang on tree lines, five of them and then "N more" (one with something going on always shows). `flat` is the view of
 * one project alone: the same rows under headings, all of them.
 */
const props = defineProps<{ path: string; flat?: boolean }>()
const emit = defineEmits<{ create: [] }>()

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const orch = useOrchestrator()
const rows = useSidebarRows()

type Row = { key: string; depth: number; lines: TreeLine[] } & (
  | { kind: 'head'; title: string; count?: number }
  | { kind: 'run' }
  | { kind: 'chat'; chat: Thread; group: string }
  | { kind: 'sub'; chat: Thread; top: string }
  | { kind: 'subs'; chat: Thread; count: number; working: number; open: boolean }
  | { kind: 'more'; count: number }
  | { kind: 'less' }
  | { kind: 'fold'; id: 'settled' | 'archived'; title: string; count: number }
  | { kind: 'empty' }
  | { kind: 'loading' }
)
type Loose = Row extends infer R ? R extends Row ? Omit<R, 'lines'> : never : never

const busy = (c: Thread) => c.status === 'running' || c.status === 'queued'
/** Something the person would look for: it is never behind "N more". */
const alive = (c: Thread) => busy(c) || c.status === 'waiting' || hasUnreadResult(c) || rows.visible.value.has(c.id)

function family(id: string, depth: number): Array<{ chat: Thread; depth: number }> {
  return threads.childrenOf(id).flatMap(chat => [{ chat, depth }, ...family(chat.id, depth + 1)])
}
/** A chat and what is under it. Several get a row that folds and opens them; finished ones start folded, the person's own choice holds. */
function withFamily(chat: Thread, depth: number, group: string): Loose[] {
  const out: Loose[] = [{ kind: 'chat', key: chat.id, depth, chat, group }]
  if (!rows.hasChildren.value.has(chat.id)) return out
  const under = family(chat.id, depth + 1)
  const working = under.filter(x => busy(x.chat)).length
  const open = ws.sidebarSubs[chat.id] ?? (under.length < 2 || working > 0 || under.some(x => rows.visible.value.has(x.chat.id)))
  if (!open || under.length > 1) out.push({ kind: 'subs', key: `${chat.id}:subs`, depth: depth + 1, chat, count: under.length, working, open })
  if (open) out.push(...under.map(x => ({ kind: 'sub' as const, key: x.chat.id, depth: x.depth, chat: x.chat, top: chat.id })))
  return out
}

const list = computed<Row[]>((before) => {
  const { path, flat } = props
  const d = flat ? 0 : 1
  const run = sidebarRun(orch.current(path), threads.tabs)
  const runSettled = !!run && sidebarTeam(orch.chatsOf(run.id), run.status).groupSettled
  const folds: SidebarFolds = ws.sidebarFolds[path] ?? {}
  const parts = sidebarSections(threads.forProject(path), threads.archivedFor(path), () => true)
  const out: Loose[] = []

  if (run && !runSettled) {
    if (flat) out.push({ kind: 'head', key: 'h:run', depth: 0, title: t('shell.sidebar.runs') })
    out.push({ kind: 'run', key: 'run', depth: d })
  }
  if (flat) {
    if (parts.needs.length) out.push({ kind: 'head', key: 'h:needs', depth: 0, title: t('shell.status.waiting'), count: parts.needs.length }, ...parts.needs.flatMap(c => withFamily(c, d, `${path}|needs`)))
    out.push({ kind: 'head', key: 'h:open', depth: 0, title: t('shell.status.working'), count: parts.active.length }, ...parts.active.flatMap(c => withFamily(c, d, `${path}|active`)))
  } else {
    const all = [...parts.needs, ...parts.active]
    const everything = rows.more.has(path)
    const { shown, rest } = everything ? { shown: all, rest: 0 } : sidebarShown(all, alive)
    out.push(...shown.flatMap(c => withFamily(c, d, `${path}|${c.status === 'waiting' ? 'needs' : 'active'}`)))
    if (rest) out.push({ kind: 'more', key: 'more', depth: d, count: rest })
    else if (everything && sidebarShown(all, alive).rest) out.push({ kind: 'less', key: 'less', depth: d })
  }
  // The open chats are here first; the others follow in a moment.
  if (threads.loading) out.push({ kind: 'loading', key: 'loading', depth: d })
  else if (!parts.needs.length && !parts.active.length) out.push({ kind: 'empty', key: 'empty', depth: d })

  /** Put away: shown once the person asks for them, under a row that puts them away again. */
  const past = (id: 'settled' | 'archived', title: string, chats: Thread[], withRun = false) => {
    const count = chats.length + (withRun ? 1 : 0)
    if (!count || !folds[id]) return
    out.push(flat ? { kind: 'head', key: `h:${id}`, depth: 0, title, count } : { kind: 'fold', key: `f:${id}`, depth: d, id, title, count })
    if (withRun) out.push({ kind: 'run', key: 'run', depth: flat ? 0 : 2 })
    out.push(...chats.flatMap(c => withFamily(c, flat ? 0 : 2, `${path}|${id}`)))
  }
  past('settled', t('shell.status.done'), parts.settled, runSettled)
  past('archived', t('shell.status.archived'), parts.archived)

  const lines = treeLines(out.map(r => r.depth))
  const next = out.map((r, i) => ({ ...r, lines: sharedLines(lines[i]!) }) as Row)
  // The same rows as last time: nothing here renders again (a click changes only the rows it is about).
  return before && before.length === next.length && next.every((r, i) => same(r, before[i]!)) ? before : next
})
function same(a: Row, b: Row) {
  const keys = Object.keys(a) as Array<keyof Row>
  return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k])
}
</script>

<template>
  <template v-for="(r, i) in list" :key="r.key">
    <template v-if="r.kind === 'head'">
      <div v-if="i" class="m-gap" />
      <div class="m-head"><h3>{{ r.title }}</h3><span v-if="r.count">{{ r.count }}</span></div>
    </template>
    <AppSidebarOrchestrator v-else-if="r.kind === 'run'" :project-path="path" :depth="r.depth" :lines="r.lines" />
    <AppSidebarThread v-else-if="r.kind === 'chat'" :chat="r.chat" :group="r.group" :depth="r.depth" :lines="r.lines" />
    <AppSidebarSub v-else-if="r.kind === 'sub'" :chat="r.chat" :top="r.top" :depth="r.depth" :lines="r.lines" />
    <button v-else-if="r.kind === 'subs'" type="button" class="m-row is-kid" :style="{ '--d': r.depth }" :aria-expanded="r.open" @click="rows.foldSubs(r.chat.id, !r.open)">
      <ChevronDown v-if="r.open" aria-hidden="true" /><ChevronRight v-else aria-hidden="true" /><span class="m-cut">{{ t('shell.sidebar.under', r.count) }}</span>
      <span class="m-row__e"><span v-if="r.working && !r.open" class="is-run">{{ t('shell.sidebar.runningCount', { n: r.working }) }}</span></span>
      <UiTreeLines :lines="r.lines" />
    </button>
    <button v-else-if="r.kind === 'more' || r.kind === 'less'" type="button" class="m-row m-row--end0 is-kid" :style="{ '--d': r.depth }" @click="r.kind === 'more' ? rows.more.add(path) : rows.more.delete(path)">
      <Ellipsis aria-hidden="true" /><span>{{ r.kind === 'more' ? t('shell.sidebar.more', { n: r.count }) : t('shell.sidebar.fewer') }}</span>
      <UiTreeLines :lines="r.lines" />
    </button>
    <button v-else-if="r.kind === 'fold'" type="button" class="m-row m-row--end0 is-kid" :style="{ '--d': r.depth }" aria-expanded="true" @click="rows.fold(path, r.id, false)">
      <ChevronDown aria-hidden="true" />
      <span class="m-cut">{{ r.title }} <span class="m-quiet">{{ r.count }}</span></span>
      <UiTreeLines :lines="r.lines" />
    </button>
    <div v-else-if="r.kind === 'loading'" class="m-row m-row--end0" :class="{ 'is-kid': r.depth }" :style="{ '--d': r.depth }" role="status">
      <Ellipsis aria-hidden="true" /><span class="m-quiet">{{ t('shell.sidebar.loading') }}</span>
      <UiTreeLines v-if="r.depth" :lines="r.lines" />
    </div>
    <button v-else type="button" class="m-row m-row--end0" :class="{ 'is-kid': r.depth }" :style="{ '--d': r.depth }" @click="emit('create')">
      <Plus aria-hidden="true" /><span>{{ t('shell.chat.new') }}</span>
      <UiTreeLines v-if="r.depth" :lines="r.lines" />
    </button>
  </template>
</template>
