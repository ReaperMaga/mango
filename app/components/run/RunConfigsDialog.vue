<script setup lang="ts">
import { Copy, Ellipsis, Plus, RefreshCw, Trash2, X } from 'lucide-vue-next'
import type { RunConfig } from '~/types/run'
import type { MenuItem } from '~/types/ui'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useRunConfigs } from '~/stores/run'
import { isEnvPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
import { treeLines } from '~/utils/treeLines'
import { RUN_KIND_NAMES, runConfigIcon, runGroupIcon } from '~/utils/runKinds'
import { commandsOf, configTree, copyOf, newConfigId, parsePorts, portsFromFields, validEnvName, withCommands, type RunGroupKind } from '~/utils/runConfigs'

/**
 * Run configurations of one project, like an IDE's "Edit configurations": the list on the left as a tree
 * (a group per kind, the ones with several commands first, folders inside), the chosen one's settings on the
 * right. A configuration runs one command or several, each with its folder and ports. Everything is a draft
 * until Save; a detected configuration that is changed becomes the user's own, one that is removed is hidden.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const runs = useRunConfigs()

const open = computed(() => !!runs.dialog)
const path = computed(() => runs.dialog?.folder ?? null)
const remote = computed(() => isEnvPath(path.value))
/** The project whose configurations these are: a worktree in view edits its project's. */
const projectPath = computed(() => (path.value ? threads.ownerOf(path.value) : null))
const projectName = computed(() => ws.openProjects.find(p => p.path === projectPath.value)?.name ?? (projectPath.value ? baseName(projectPath.value) : ''))

/** One command as the dialog shows it, each port field as typed (at least one). */
interface CmdDraft { command: string; dir: string; ports: string[] }
/** A configuration as the dialog shows it: its commands as typed. */
interface Draft extends Omit<RunConfig, 'command' | 'dir' | 'ports' | 'also'> { cmds: CmdDraft[] }

const drafts = ref<Draft[]>([])
const chosen = ref<string | null>(null)
const touched = ref(false)

function toDraft(c: RunConfig): Draft {
  return {
    id: c.id,
    name: c.name,
    kind: c.kind,
    env: c.env.map(e => ({ ...e })),
    autoPorts: c.autoPorts,
    ...(c.detected ? { detected: true } : {}),
    cmds: commandsOf(c).map(x => ({ command: x.command, dir: x.dir, ports: x.ports.length ? x.ports.map(String) : [''] })),
  }
}

const cleanDir = (dir: string) => dir.trim().replace(/\\/g, '/').replace(/^\.\/?/, '').replace(/\/+$/, '')

/** The draft as a configuration: trimmed, ports read from their fields. */
function finished(d: Draft): RunConfig {
  const { cmds, ...rest } = d
  const base: RunConfig = {
    ...rest,
    name: d.name.trim(),
    env: d.env.map(e => ({ name: e.name.trim(), value: e.value })).filter(e => e.name),
    command: '',
    dir: '',
    ports: [],
  }
  return withCommands(base, cmds.map(c => ({ command: c.command.trim(), dir: cleanDir(c.dir), ports: portsFromFields(c.ports) ?? [] })))
}

function blank(dir = ''): Draft {
  return toDraft({ id: newConfigId(), name: t('run.dialog.unnamed'), kind: 'shell', command: '', dir, env: [], ports: [], autoPorts: true })
}

/** The ports a command's fields show an Add port button for: none to begin with, one per port once it names any. */
const wantsMorePorts = (cmd: CmdDraft) => cmd.ports.length > 1 || cmd.ports.some(p => p.trim())

function addPort(i: number) {
  const cmd = current.value?.cmds[i]
  if (!cmd) return
  cmd.ports.push('')
  nextTick(() => (document.getElementById(`run-ports-${i}-${cmd.ports.length - 1}`) as HTMLInputElement | null)?.focus())
}
function removePort(i: number, j: number) {
  const cmd = current.value?.cmds[i]
  if (!cmd) return
  if (cmd.ports.length > 1) cmd.ports.splice(j, 1)
  else cmd.ports[j] = ''
}
/** Several ports typed into one field (`3000, 5173`) become a field each, once each. */
function splitPorts(i: number, j: number) {
  const cmd = current.value?.cmds[i]
  const parsed = cmd ? parsePorts(cmd.ports[j] ?? '') : null
  if (!cmd || !parsed || parsed.length < 2) return
  cmd.ports.splice(j, 1, ...parsed.map(String))
  const seen = new Set<number>()
  cmd.ports = cmd.ports.filter((field) => {
    const one = parsePorts(field)
    if (!one || one.length !== 1) return true
    if (seen.has(one[0]!)) return false
    seen.add(one[0]!)
    return true
  })
}

const current = computed(() => drafts.value.find(c => c.id === chosen.value) ?? null)

/* ---------- the tree ---------- */

const query = ref('')
/** Groups the user opened or closed; the rest follow the default (all open in a short list). */
const opened = ref(new Set<string>())
const closed = ref(new Set<string>())
/** A long list starts folded, but for the groups of the configuration in view. */
const LONG = 12

const kindLabel = (kind: RunGroupKind) =>
  kind === 'compound' ? t('run.kinds.compound') : kind === 'shell' ? t('run.kinds.shell') : RUN_KIND_NAMES[kind]
const folderLabel = (dir: string) => dir || projectName.value

/** A view of each draft as a configuration, for grouping (ports as far as they read). */
const views = computed(() => drafts.value.map(d => ({ ...finished(d), draft: d })))
const tree = computed(() => configTree(views.value, kindLabel))
const groupKey = (kind: RunGroupKind) => `k:${kind}`
const folderKey = (kind: RunGroupKind, dir: string) => `f:${kind}:${dir}`

function isOpen(key: string): boolean {
  if (query.value.trim()) return true
  if (opened.value.has(key)) return true
  if (closed.value.has(key)) return false
  return drafts.value.length <= LONG
}
function toggle(key: string) {
  const now = isOpen(key)
  const o = new Set(opened.value)
  const c = new Set(closed.value)
  if (now) { o.delete(key); c.add(key) } else { c.delete(key); o.add(key) }
  opened.value = o
  closed.value = c
}
/** Open the groups a configuration is in, so it shows. */
function reveal(id: string) {
  for (const g of tree.value) {
    for (const f of g.folders) {
      if (!f.items.some(v => v.id === id)) continue
      const o = new Set(opened.value)
      o.add(groupKey(g.kind))
      o.add(folderKey(g.kind, f.dir))
      opened.value = o
      const c = new Set(closed.value)
      c.delete(groupKey(g.kind))
      c.delete(folderKey(g.kind, f.dir))
      closed.value = c
    }
  }
}

type Row =
  | { type: 'group'; key: string; kind: RunGroupKind; label: string; count: number; open: boolean }
  | { type: 'folder'; key: string; label: string; mono: boolean; count: number; open: boolean }
  | { type: 'item'; key: string; draft: Draft; config: RunConfig; level: number }

/** The tree as rows: a group, its folders when it spans several, the configurations; filtered by the query. */
const rows = computed<Row[]>(() => {
  const q = query.value.trim().toLowerCase()
  const matches = (v: RunConfig) => !q || [v.name, v.dir, ...commandsOf(v).flatMap(x => [x.command, x.dir])].some(s => s.toLowerCase().includes(q))
  const out: Row[] = []
  for (const g of tree.value) {
    const folders = g.folders.map(f => ({ ...f, items: f.items.filter(matches) })).filter(f => f.items.length)
    if (!folders.length) continue
    const gKey = groupKey(g.kind)
    const gOpen = isOpen(gKey)
    out.push({ type: 'group', key: gKey, kind: g.kind, label: kindLabel(g.kind), count: folders.reduce((n, f) => n + f.items.length, 0), open: gOpen })
    if (!gOpen) continue
    const nested = folders.length > 1
    for (const f of folders) {
      const fKey = folderKey(g.kind, f.dir)
      if (nested) {
        const fOpen = isOpen(fKey)
        out.push({ type: 'folder', key: fKey, label: folderLabel(f.dir), mono: !!f.dir, count: f.items.length, open: fOpen })
        if (!fOpen) continue
      }
      for (const v of f.items) out.push({ type: 'item', key: v.id, draft: v.draft, config: v, level: nested ? 2 : 1 })
    }
  }
  return out
})

/** How deep each row sits, and its tree lines. */
const depth = (r: Row) => (r.type === 'group' ? 0 : r.type === 'folder' ? 1 : r.level)
const lines = computed(() => treeLines(rows.value.map(depth)))

/* ---------- opening ---------- */

watch(() => runs.dialog, (d) => {
  if (!d) return
  touched.value = false
  query.value = ''
  opened.value = new Set()
  closed.value = new Set()
  drafts.value = runs.configsFor(d.folder).map(toDraft)
  if (d.select === 'new') add()
  else chosen.value = drafts.value.find(c => c.id === d.select)?.id ?? drafts.value[0]?.id ?? null
  if (chosen.value) reveal(chosen.value)
}, { immediate: true })

/* Detection may finish after the dialog opened: detected configurations it did not show yet join the list. */
watch(() => (path.value ? runs.detected[path.value] : undefined), (found) => {
  if (!open.value || !found) return
  const have = new Set(drafts.value.map(c => c.id))
  const hidden = new Set(runs.hiddenFor(path.value))
  const fresh = found.filter(c => !have.has(c.id) && !hidden.has(c.id)).map(toDraft)
  if (fresh.length) drafts.value.push(...fresh)
  if (!chosen.value) chosen.value = drafts.value[0]?.id ?? null
  if (chosen.value) reveal(chosen.value)
})

/** Folders the project's configurations run in, offered for a command's folder. */
const knownDirs = computed(() => [...new Set(drafts.value.flatMap(d => d.cmds.map(c => cleanDir(c.dir))).filter(Boolean))].sort())

/* ---------- the list's actions ---------- */

function choose(id: string) {
  chosen.value = id
}
function add() {
  const d = blank(current.value?.cmds[0]?.dir ?? '')
  drafts.value.push(d)
  chosen.value = d.id
  query.value = ''
  nextTick(() => {
    reveal(d.id)
    ;(document.getElementById('run-name') as HTMLInputElement | null)?.select()
  })
}
function duplicate() {
  const c = current.value
  if (!c) return
  const d = toDraft(copyOf(finished(c), t('run.dialog.copyName', { name: c.name })))
  drafts.value.splice(drafts.value.indexOf(c) + 1, 0, d)
  chosen.value = d.id
  nextTick(() => reveal(d.id))
}
function remove() {
  const c = current.value
  if (!c) return
  // The next one in the list as shown, else the one before.
  const items = rows.value.filter((r): r is Extract<Row, { type: 'item' }> => r.type === 'item')
  const at = items.findIndex(r => r.draft === c)
  const next = items[at + 1] ?? items[at - 1]
  drafts.value.splice(drafts.value.indexOf(c), 1)
  chosen.value = next?.draft.id ?? drafts.value[0]?.id ?? null
}

const listItems = computed<MenuItem[]>(() => [
  { label: t('run.dialog.copy'), icon: Copy, disabled: !current.value, onSelect: duplicate },
  { label: t('run.dialog.remove'), icon: Trash2, disabled: !current.value, onSelect: remove },
  {
    label: path.value && runs.detecting[path.value] ? t('run.looking') : t('run.lookAgain'),
    icon: RefreshCw,
    divider: true,
    disabled: !path.value || !!runs.detecting[path.value],
    onSelect: () => { if (path.value) void runs.detect(path.value, true) },
  },
])

/* ---------- commands ---------- */

function addCommand(from?: CmdDraft) {
  let c = current.value
  if (!c) return
  if (c.detected) {
    // A detected configuration stays what the files say: the one with several commands is the user's own,
    // made from it as it is now (edits included), beside it.
    const own = toDraft(copyOf(finished(c), c.name.trim() || t('run.dialog.unnamed')))
    const found = path.value ? runs.detected[path.value]?.find(x => x.id === c!.id) : undefined
    if (found) Object.assign(c, toDraft(found))
    drafts.value.splice(drafts.value.indexOf(c) + 1, 0, own)
    chosen.value = own.id
    // The list's own (reactive) copy, so the change shows.
    c = drafts.value.find(d => d.id === own.id) ?? own
  }
  const target = c
  target.cmds.push(from ? { ...from, ports: [...from.ports] } : { command: '', dir: target.cmds[0]?.dir ?? '', ports: [''] })
  nextTick(() => {
    reveal(target.id)
    ;(document.getElementById(`run-command-${target.cmds.length - 1}`) as HTMLInputElement | null)?.focus()
  })
}
function removeCommand(i: number) {
  const c = current.value
  if (!c || c.cmds.length < 2) return
  c.cmds.splice(i, 1)
}

/** "Add command": an empty one, or a copy of another configuration's command (to start a frontend with its backend). */
const addCommandItems = computed<MenuItem[]>(() => {
  const c = current.value
  if (!c) return []
  const out: MenuItem[] = [{ label: t('run.dialog.emptyCommand'), icon: Plus, onSelect: () => addCommand() }]
  const others = views.value.filter(v => v.id !== c.id && v.draft.cmds.length === 1 && v.command.trim())
  const dirs = [...new Set(others.map(v => v.dir))].sort((a, b) => (a === b ? 0 : a === '' ? -1 : b === '' ? 1 : a < b ? -1 : 1))
  let first = true
  for (const dir of dirs) {
    others.filter(v => v.dir === dir).forEach((v, i) => {
      out.push({
        ...(i === 0 ? { group: first ? `${t('run.dialog.fromConfig')}: ${folderLabel(dir)}` : folderLabel(dir), divider: first } : {}),
        label: v.name,
        hint: v.command,
        hintMono: true,
        icon: runConfigIcon(v),
        onSelect: () => addCommand({ ...v.draft.cmds[0]! }),
      })
      first = false
    })
  }
  return out
})

/* ---------- checks ---------- */
interface CmdProblems { command?: string; dir?: string; ports?: string }
function problemsOf(c: Draft) {
  const p: { name?: string; env?: string; cmds: CmdProblems[] } = { cmds: [] }
  if (!c.name.trim()) p.name = t('run.dialog.needName')
  p.cmds = c.cmds.map((x) => {
    const q: CmdProblems = {}
    if (!x.command.trim()) q.command = t('run.dialog.needCommand')
    const dir = x.dir.trim()
    if (/^([\\/]|[A-Za-z]:)/.test(dir) || dir.split(/[\\/]/).includes('..')) q.dir = t('run.dialog.badDir')
    if (portsFromFields(x.ports) === null) q.ports = t('run.dialog.badPorts')
    return q
  })
  const bad = c.env.find(e => !validEnvName(e.name.trim()))
  if (bad) p.env = t('run.dialog.badEnv', { name: bad.name.trim() || '…' })
  return p
}
const hasProblems = (c: Draft) => {
  const p = problemsOf(c)
  return !!(p.name || p.env || p.cmds.some(x => Object.keys(x).length))
}
const problems = computed(() => (current.value ? problemsOf(current.value) : { cmds: [] as CmdProblems[] } as ReturnType<typeof problemsOf>))
const invalid = computed(() => drafts.value.find(hasProblems) ?? null)

function save(andRun = false) {
  touched.value = true
  if (invalid.value) {
    chosen.value = invalid.value.id
    reveal(invalid.value.id)
    return
  }
  const p = path.value
  if (!p) return
  const runId = current.value?.id
  runs.applyAll(p, drafts.value.map(finished))
  runs.dialog = null
  if (andRun && runId) runs.run(p, runId)
}
const close = () => { runs.dialog = null }

/* ---------- environment variables ---------- */
function addVar() {
  current.value?.env.push({ name: '', value: '' })
  nextTick(() => {
    const vars = document.querySelectorAll<HTMLInputElement>('.rcd__var-name input')
    vars[vars.length - 1]?.focus()
  })
}
</script>

<template>
  <UiDialog :open="open" :title="t('run.dialog.title', { project: projectName })" :width="880" :height="640" flush @close="close">
    <!-- The list: a tree by kind and folder, with its filter, add, and copy and remove in the menu. -->
    <div class="m-tool rcd__side">
      <div class="m-tool__r">
        <UiSearch v-model="query" row :label="t('run.dialog.filter')" />
        <UiIconButton :label="t('run.dialog.add')" @click="add"><Plus /></UiIconButton>
        <UiMenu v-slot="{ toggle: toggleList }" :items="listItems" placement="bottom-end" :width="240" :max-width="320" :label="t('run.dialog.listActions')">
          <UiIconButton :label="t('run.dialog.listActions')" @click="toggleList"><Ellipsis /></UiIconButton>
        </UiMenu>
      </div>
      <div class="m-tool__b" role="tree" :aria-label="t('run.configurations')">
        <template v-for="(r, i) in rows" :key="r.key">
          <button
            v-if="r.type !== 'item'"
            type="button"
            role="treeitem"
            class="m-row"
            :class="{ 'is-kid': r.type === 'folder' }"
            :style="{ '--d': depth(r) }"
            :aria-expanded="r.open"
            @click="toggle(r.key)"
          >
            <UiTreeLines :lines="lines[i]" />
            <component :is="runGroupIcon(r.kind)" v-if="r.type === 'group'" aria-hidden="true" />
            <UiFolderIcon v-else />
            <span class="m-row__t"><span class="m-cut">{{ r.label }}</span></span>
            <span class="m-row__e tabular">{{ r.count }}</span>
          </button>
          <button
            v-else
            type="button"
            role="treeitem"
            class="m-row is-kid"
            :class="{ 'is-on': r.draft.id === chosen }"
            :style="{ '--d': r.level }"
            :aria-selected="r.draft.id === chosen"
            @click="choose(r.draft.id)"
          >
            <UiTreeLines :lines="lines[i]" />
            <component :is="runConfigIcon(r.config)" aria-hidden="true" />
            <span class="m-row__t"><span class="m-cut" :class="{ 'is-fail': touched && hasProblems(r.draft) }">{{ r.draft.name || t('run.dialog.unnamed') }}</span></span>
            <span class="m-row__e">{{ r.draft.detected ? '' : t('run.dialog.yours') }}</span>
          </button>
        </template>
        <p v-if="!drafts.length" class="m-note">{{ path && runs.detecting[path] ? t('run.looking') : t('run.dialog.empty') }}</p>
        <p v-else-if="!rows.length" class="m-note">{{ t('run.dialog.noMatch') }}</p>
      </div>
    </div>

    <!-- The chosen configuration. -->
    <form v-if="current" class="rcd__form" novalidate @submit.prevent="save()">
      <UiField :label="t('run.dialog.name')" for="run-name" :hint="current.detected ? t('run.dialog.detectedNote') : undefined" :error="touched ? problems.name : null">
        <UiInput id="run-name" v-model="current.name" />
      </UiField>

      <!-- What it runs: one command, or several started together, each in a tab of its own. -->
      <section v-for="(cmd, i) in current.cmds" :key="i" class="rcd__cmd" :class="{ 'is-next': i > 0 }" role="group" :aria-label="t('run.dialog.commandN', { n: i + 1 })">
        <UiField
          :label="current.cmds.length > 1 ? t('run.dialog.commandN', { n: i + 1 }) : t('run.dialog.command')"
          :for="`run-command-${i}`"
          :hint="i === 0 ? (remote ? t('run.dialog.commandHintRemote') : t('run.dialog.commandHint')) : undefined"
          :error="touched ? problems.cmds[i]?.command : null"
        >
          <template v-if="current.cmds.length > 1" #action>
            <UiButton size="sm" variant="ghost" :aria-label="t('run.dialog.removeCommand', { n: i + 1 })" @click="removeCommand(i)">{{ t('run.dialog.drop') }}</UiButton>
          </template>
          <UiInput :id="`run-command-${i}`" v-model="cmd.command" mono autocapitalize="off" placeholder="pnpm run dev" />
        </UiField>
        <div class="rcd__two">
          <UiField :label="t('run.dialog.dir')" :for="`run-dir-${i}`" :hint="i === 0 ? t('run.dialog.dirHint') : undefined" :error="touched ? problems.cmds[i]?.dir : null">
            <UiInput :id="`run-dir-${i}`" v-model="cmd.dir" mono list="run-dirs" autocapitalize="off" :placeholder="t('run.dialog.dirPlaceholder')" />
          </UiField>
          <UiField :label="t('run.dialog.ports')" :for="`run-ports-${i}-0`" :error="touched ? problems.cmds[i]?.ports : null">
            <template v-if="wantsMorePorts(cmd)" #action><UiButton size="sm" variant="ghost" :aria-label="t('run.dialog.addPort')" @click="addPort(i)">{{ t('common.actions.add') }}</UiButton></template>
            <div class="rcd__rows">
              <UiInput
                v-for="(p, j) in cmd.ports"
                :id="`run-ports-${i}-${j}`"
                :key="j"
                v-model="cmd.ports[j]"
                mono
                inputmode="numeric"
                :placeholder="j === 0 ? '3000' : '5173'"
                :aria-label="cmd.ports.length > 1 ? t('run.dialog.portN', { n: j + 1 }) : undefined"
                @blur="splitPorts(i, j)"
              >
                <template v-if="cmd.ports.length > 1" #trail><UiIconButton :label="t('run.dialog.removePort', { n: j + 1 })" @click="removePort(i, j)"><X /></UiIconButton></template>
              </UiInput>
            </div>
          </UiField>
        </div>
      </section>
      <datalist id="run-dirs"><option v-for="d in knownDirs" :key="d" :value="d" /></datalist>
      <div class="rcd__more">
        <p>{{ remote ? t('run.dialog.portsHintRemote') : t('run.dialog.portsHint') }}<template v-if="current.cmds.length > 1">{{ ' ' + t('run.dialog.severalHint') }}</template></p>
        <UiMenu v-slot="{ toggle: toggleAdd }" :items="addCommandItems" :width="300" :max-width="440" :max-height="360" :label="t('run.dialog.addCommand')">
          <UiButton size="sm" @click="toggleAdd">{{ t('run.dialog.addCommand') }}</UiButton>
        </UiMenu>
      </div>

      <UiField :label="t('run.dialog.env')" :hint="current.env.length ? undefined : t('run.dialog.noVars')" :error="touched ? problems.env : null">
        <template #action><UiButton size="sm" variant="ghost" @click="addVar">{{ t('run.dialog.addVar') }}</UiButton></template>
        <div v-if="current.env.length" class="rcd__rows">
          <div v-for="(v, i) in current.env" :key="i" class="rcd__var">
            <UiInput v-model="v.name" class="rcd__var-name" mono :aria-label="t('run.dialog.varName')" placeholder="NAME" />
            <UiInput v-model="v.value" mono :aria-label="t('run.dialog.varValue')" />
            <UiIconButton :label="t('run.dialog.removeVar', { name: v.name || '…' })" @click="current.env.splice(i, 1)"><X /></UiIconButton>
          </div>
        </div>
      </UiField>

      <!-- Forwarding the ports it announces: only where the project runs elsewhere. -->
      <UiCheckbox v-if="remote" v-model="current.autoPorts" :label="t('run.dialog.autoPorts')" :hint="t('run.dialog.autoPortsHint')" />
    </form>
    <div v-else class="rcd__none">
      <p>{{ t('run.dialog.pick') }}</p>
      <UiButton @click="add">{{ t('run.dialog.add') }}</UiButton>
    </div>

    <template v-if="touched && invalid" #note><span class="is-fail" role="alert">{{ t('run.dialog.fixFirst', { name: invalid.name || t('run.dialog.unnamed') }) }}</span></template>
    <template #footer>
      <UiButton variant="ghost" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton :disabled="!current" @click="save(true)">{{ t('run.dialog.saveRun') }}</UiButton>
      <UiButton variant="primary" @click="save()">{{ t('common.actions.save') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.rcd__side { flex: none; width: 280px; border-right: 1px solid var(--line-soft); }
.rcd__form { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 16px; padding: 16px 24px 24px; overflow-y: auto; }
.rcd__cmd { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.rcd__cmd.is-next { padding-top: 16px; border-top: 1px solid var(--line-soft); }
.rcd__two { display: grid; grid-template-columns: minmax(0, 1fr) 160px; gap: 16px; align-items: start; }
.rcd__rows { display: grid; gap: 8px; }
.rcd__var { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) auto; align-items: center; gap: 8px; }
.rcd__more { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; }
.rcd__more p { margin: 0; max-width: 60ch; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
.rcd__more .menu { flex: none; }
.rcd__none { flex: 1; display: grid; place-content: center; justify-items: center; gap: 16px; color: var(--fg-muted); }
.rcd__none p { margin: 0; }
@media (max-width: 900px) { .rcd__side { width: 232px; } }
</style>
