<script setup lang="ts">
import { ChevronDown, ChevronRight, Copy, Play, Plus, RefreshCw, Search, Trash2, X } from 'lucide-vue-next'
import type { RunConfig } from '~/types/run'
import type { MenuItem } from '~/types/ui'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useRunConfigs } from '~/stores/run'
import { isEnvPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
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
/** The chosen configuration's icon, for the form's heading. */
const currentIcon = computed(() => {
  const v = views.value.find(x => x.id === chosen.value)
  return v ? runConfigIcon(v) : null
})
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
    const vars = document.querySelectorAll<HTMLInputElement>('.rcd__var-name')
    vars[vars.length - 1]?.focus()
  })
}
</script>

<template>
  <UiDialog :open="open" :title="t('run.dialog.title', { project: projectName })" :width="920" :height="680" islands @close="close">
    <div class="rcd">
      <!-- The list: a tree by kind and folder, with its filter and add, copy and remove beside it. -->
      <div class="island rcd__side">
        <div class="rcd__tools">
          <label class="rcd__filter">
            <Search class="rcd__filter-icon" aria-hidden="true" />
            <input v-model="query" type="search" class="rcd__filter-input" :placeholder="t('run.dialog.filter')" :aria-label="t('run.dialog.filter')" autocomplete="off" spellcheck="false">
          </label>
          <div class="rcd__actions" role="toolbar" :aria-label="t('run.dialog.listActions')">
            <UiIconButton size="sm" :label="t('run.dialog.add')" @click="add"><Plus /></UiIconButton>
            <UiIconButton size="sm" :label="t('run.dialog.copy')" :disabled="!current" @click="duplicate"><Copy /></UiIconButton>
            <UiIconButton size="sm" :label="t('run.dialog.remove')" :disabled="!current" @click="remove"><Trash2 /></UiIconButton>
            <UiIconButton
              v-if="path"
              size="sm"
              :label="path && runs.detecting[path] ? t('run.looking') : t('run.lookAgain')"
              :disabled="!!(path && runs.detecting[path])"
              @click="path && runs.detect(path, true)"
            >
              <RefreshCw />
            </UiIconButton>
          </div>
        </div>
        <div class="rcd__list" role="tree" :aria-label="t('run.configurations')">
          <template v-for="r in rows" :key="r.key">
            <button
              v-if="r.type === 'group'"
              type="button"
              role="treeitem"
              class="rcd__row rcd__row--group"
              :aria-expanded="r.open"
              @click="toggle(r.key)"
            >
              <component :is="r.open ? ChevronDown : ChevronRight" class="rcd__chev" aria-hidden="true" />
              <component :is="runGroupIcon(r.kind)" class="rcd__row-icon" aria-hidden="true" />
              <span class="rcd__row-name">{{ r.label }}</span>
              <span class="rcd__row-count">{{ r.count }}</span>
            </button>
            <button
              v-else-if="r.type === 'folder'"
              type="button"
              role="treeitem"
              class="rcd__row rcd__row--folder"
              :aria-expanded="r.open"
              @click="toggle(r.key)"
            >
              <component :is="r.open ? ChevronDown : ChevronRight" class="rcd__chev" aria-hidden="true" />
              <span class="rcd__row-name" :class="{ 'is-mono': r.mono }">{{ r.label }}</span>
              <span class="rcd__row-count">{{ r.count }}</span>
            </button>
            <button
              v-else
              type="button"
              role="treeitem"
              class="rcd__row rcd__row--item"
              :class="[`is-level-${r.level}`, { 'is-chosen': r.draft.id === chosen, 'is-bad': touched && hasProblems(r.draft) }]"
              :aria-selected="r.draft.id === chosen"
              @click="choose(r.draft.id)"
            >
              <component :is="runConfigIcon(r.config)" class="rcd__row-icon" aria-hidden="true" />
              <span class="rcd__row-name">{{ r.draft.name || t('run.dialog.unnamed') }}</span>
              <span v-if="!r.draft.detected" class="rcd__row-tag">{{ t('run.dialog.yours') }}</span>
            </button>
          </template>
          <p v-if="!drafts.length" class="rcd__empty">
            {{ path && runs.detecting[path] ? t('run.looking') : t('run.dialog.empty') }}
          </p>
          <p v-else-if="!rows.length" class="rcd__empty">{{ t('run.dialog.noMatch') }}</p>
        </div>
      </div>

      <!-- The chosen configuration. -->
      <div class="island rcd__main">
        <form v-if="current" class="rcd__form" novalidate @submit.prevent="save()">
          <h3 class="rcd__heading">
            <component :is="currentIcon" v-if="currentIcon" class="rcd__heading-icon" aria-hidden="true" />
            <span class="rcd__heading-name">{{ current.name || t('run.dialog.unnamed') }}</span>
          </h3>
          <p v-if="current.detected" class="rcd__note">{{ t('run.dialog.detectedNote') }}</p>
          <UiField :label="t('run.dialog.name')" for="run-name" :error="touched ? problems.name : null">
            <input id="run-name" v-model="current.name" class="input" type="text" autocomplete="off" spellcheck="false">
          </UiField>

          <!-- What it runs: one command, or several started together, each in a tab of its own. -->
          <div class="rcd__section rcd__section--first">
            <div class="rcd__section-head">
              <span id="run-commands-label" class="rcd__label">{{ current.cmds.length > 1 ? t('run.dialog.commands') : t('run.dialog.command') }}</span>
              <UiMenu :items="addCommandItems" placement="bottom-end" :width="300" :max-width="440" :max-height="360" :label="t('run.dialog.addCommand')">
                <template #default="{ toggle: toggleAdd }">
                  <UiButton size="sm" variant="ghost" @click="toggleAdd"><Plus class="rcd__btn-icon" aria-hidden="true" />{{ t('run.dialog.addCommand') }}</UiButton>
                </template>
              </UiMenu>
            </div>
            <p v-if="current.cmds.length > 1" class="rcd__hint">{{ t('run.dialog.severalHint') }}</p>
            <div class="rcd__cmds" role="group" aria-labelledby="run-commands-label">
              <div v-for="(cmd, i) in current.cmds" :key="i" class="rcd__cmd" :class="{ 'is-several': current.cmds.length > 1 }">
                <div v-if="current.cmds.length > 1" class="rcd__cmd-head">
                  <span class="rcd__cmd-num">{{ i + 1 }}</span>
                  <UiIconButton size="sm" :label="t('run.dialog.removeCommand', { n: i + 1 })" @click="removeCommand(i)"><X /></UiIconButton>
                </div>
                <UiField
                  :label="current.cmds.length > 1 ? t('run.dialog.commandLine') : ''"
                  :for="`run-command-${i}`"
                  :hint="i === 0 ? (remote ? t('run.dialog.commandHintRemote') : t('run.dialog.commandHint')) : undefined"
                  :error="touched ? problems.cmds[i]?.command : null"
                >
                  <input
                    :id="`run-command-${i}`"
                    v-model="cmd.command"
                    class="input input--mono"
                    type="text"
                    autocomplete="off"
                    autocapitalize="off"
                    spellcheck="false"
                    :aria-label="current.cmds.length > 1 ? undefined : t('run.dialog.command')"
                    placeholder="pnpm run dev"
                  >
                </UiField>
                <div class="rcd__cmd-row">
                  <UiField :label="t('run.dialog.dir')" :for="`run-dir-${i}`" :hint="i === 0 ? t('run.dialog.dirHint') : undefined" :error="touched ? problems.cmds[i]?.dir : null">
                    <input :id="`run-dir-${i}`" v-model="cmd.dir" class="input input--mono" type="text" list="run-dirs" autocomplete="off" autocapitalize="off" spellcheck="false" :placeholder="t('run.dialog.dirPlaceholder')">
                  </UiField>
                  <UiField :label="t('run.dialog.ports')" :for="`run-ports-${i}-0`" :error="touched ? problems.cmds[i]?.ports : null">
                    <div class="rcd__ports">
                      <div v-for="(p, j) in cmd.ports" :key="j" class="rcd__port">
                        <input
                          :id="`run-ports-${i}-${j}`"
                          v-model="cmd.ports[j]"
                          class="input input--mono"
                          type="text"
                          inputmode="numeric"
                          autocomplete="off"
                          spellcheck="false"
                          :placeholder="j === 0 ? '3000' : '5173'"
                          :aria-label="cmd.ports.length > 1 ? t('run.dialog.portN', { n: j + 1 }) : undefined"
                          @blur="splitPorts(i, j)"
                        >
                        <UiIconButton v-if="cmd.ports.length > 1" size="sm" :label="t('run.dialog.removePort', { n: j + 1 })" @click="removePort(i, j)"><X /></UiIconButton>
                      </div>
                      <UiButton v-if="wantsMorePorts(cmd)" size="sm" variant="ghost" class="rcd__port-add" @click="addPort(i)">
                        <Plus class="rcd__btn-icon" aria-hidden="true" />{{ t('run.dialog.addPort') }}
                      </UiButton>
                    </div>
                  </UiField>
                </div>
              </div>
            </div>
            <datalist id="run-dirs">
              <option v-for="d in knownDirs" :key="d" :value="d" />
            </datalist>
            <p class="rcd__hint">{{ remote ? t('run.dialog.portsHintRemote') : t('run.dialog.portsHint') }}</p>
          </div>

          <div class="rcd__section">
            <div class="rcd__section-head">
              <span id="run-env-label" class="rcd__label">{{ t('run.dialog.env') }}</span>
              <UiButton size="sm" variant="ghost" @click="addVar"><Plus class="rcd__btn-icon" aria-hidden="true" />{{ t('run.dialog.addVar') }}</UiButton>
            </div>
            <div v-if="current.env.length" class="rcd__vars" role="group" aria-labelledby="run-env-label">
              <div v-for="(v, i) in current.env" :key="i" class="rcd__var">
                <input v-model="v.name" class="input input--mono rcd__var-name" type="text" autocomplete="off" spellcheck="false" :aria-label="t('run.dialog.varName')" placeholder="NAME">
                <span class="rcd__eq" aria-hidden="true">=</span>
                <input v-model="v.value" class="input input--mono" type="text" autocomplete="off" spellcheck="false" :aria-label="t('run.dialog.varValue')">
                <UiIconButton size="sm" :label="t('run.dialog.removeVar', { name: v.name || '…' })" @click="current.env.splice(i, 1)"><X /></UiIconButton>
              </div>
            </div>
            <p v-else class="rcd__hint">{{ t('run.dialog.noVars') }}</p>
            <p v-if="touched && problems.env" class="rcd__error" role="alert">{{ problems.env }}</p>
          </div>

          <!-- Forwarding the ports it announces: only where the project runs elsewhere. -->
          <div v-if="remote" class="rcd__section">
            <div class="rcd__switch-row">
              <span id="run-auto-label" class="rcd__switch-text">
                <span class="rcd__label">{{ t('run.dialog.autoPorts') }}</span>
                <span class="rcd__hint">{{ t('run.dialog.autoPortsHint') }}</span>
              </span>
              <SettingsSwitch v-model="current.autoPorts" labelledby="run-auto-label" />
            </div>
          </div>
        </form>
        <div v-else class="rcd__form rcd__form--empty">
          <p class="rcd__hint">{{ t('run.dialog.pick') }}</p>
          <UiButton size="sm" @click="add"><Plus class="rcd__btn-icon" aria-hidden="true" />{{ t('run.dialog.add') }}</UiButton>
        </div>
      </div>
    </div>

    <template v-if="touched && invalid" #note>
      <p class="rcd__foot-error" role="alert">{{ t('run.dialog.fixFirst', { name: invalid.name || t('run.dialog.unnamed') }) }}</p>
    </template>
    <template #footer>
      <UiButton variant="ghost" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton :disabled="!current" @click="save(true)"><Play class="rcd__btn-icon rcd__play" aria-hidden="true" />{{ t('run.dialog.saveRun') }}</UiButton>
      <UiButton variant="primary" @click="save()">{{ t('common.actions.save') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
/* A small window: the list and the form are two islands on the dialog's own ground. */
.rcd {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: var(--island-gap);
}

/* ---------- list ---------- */
.rcd__side { display: flex; flex-direction: column; }
.rcd__tools {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-2) var(--space-1);
}
.rcd__actions { display: flex; align-items: center; gap: 2px; flex: none; }
.rcd__filter {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  color: var(--fg-faint);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.rcd__filter:focus-within { color: var(--fg-muted); box-shadow: inset 0 0 0 1px var(--accent-line); }
.rcd__filter-icon { width: 13px; height: 13px; flex: none; stroke-width: 1.85; }
.rcd__filter-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  color: var(--fg);
  font-size: var(--text-xs);
  outline: none;
}
.rcd__filter-input::placeholder { color: var(--fg-faint); }
.rcd__filter-input::-webkit-search-cancel-button { display: none; }
.rcd__list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--space-1) var(--space-2) var(--space-2);
}
.rcd__row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  height: 28px;
  margin-bottom: 1px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  color: var(--fg-muted);
  text-align: left;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.rcd__row:hover { background: var(--bg-hover); color: var(--fg); }
.rcd__row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.rcd__row--group { color: var(--fg); font-weight: 520; }
.rcd__row--folder { padding-left: calc(var(--space-2) + 16px); font-size: var(--text-xs); color: var(--fg-subtle); }
.rcd__row--item { padding-left: calc(var(--space-2) + 18px); }
.rcd__row--item.is-level-2 { padding-left: calc(var(--space-2) + 34px); }
.rcd__row--item.is-chosen { background: var(--bg-active); color: var(--fg); }
.rcd__row--item.is-bad .rcd__row-name { color: var(--ripe-error-fg); }
.rcd__chev { width: 13px; height: 13px; flex: none; margin-right: -3px; color: var(--fg-subtle); stroke-width: 2; }
.rcd__row-icon { width: 14px; height: 14px; flex: none; stroke-width: 1.85; color: var(--fg-subtle); }
.rcd__row--item.is-chosen .rcd__row-icon { color: var(--accent-ink); }
.rcd__row-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rcd__row-name.is-mono { font-family: var(--font-mono); }
.rcd__row-count { flex: none; font-size: var(--text-2xs); font-weight: 400; color: var(--fg-faint); font-variant-numeric: tabular-nums; }
.rcd__row-tag { flex: none; font-size: var(--text-2xs); color: var(--fg-faint); }
.rcd__empty { margin: 0; padding: var(--space-3) var(--space-2); font-size: var(--text-xs); color: var(--fg-subtle); }

/* ---------- form ---------- */
.rcd__main { display: flex; flex-direction: column; }
.rcd__form {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-width: 0;
  padding: 18px 22px var(--space-5);
}
.rcd__form :deep(.field + .field) { margin-top: 0; }
.rcd__form--empty { align-items: flex-start; justify-content: center; }
.rcd__heading {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
}
.rcd__heading-icon { width: 15px; height: 15px; flex: none; stroke-width: 1.85; color: var(--accent-ink); }
.rcd__heading-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rcd__note { margin: calc(var(--space-2) * -1) 0 0; font-size: var(--text-xs); color: var(--fg-subtle); line-height: var(--leading-tight); }
.input--mono { font-family: var(--font-mono); font-size: var(--text-xs); }
.rcd__section { display: flex; flex-direction: column; gap: var(--space-2); padding-top: var(--space-1); }
.rcd__section--first { padding-top: 0; }
.rcd__section-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); min-height: 26px; }
.rcd__label { font-size: var(--text-xs); font-weight: 600; color: var(--fg-muted); }
.rcd__hint { margin: 0; font-size: var(--text-xs); color: var(--fg-faint); line-height: var(--leading-tight); }
.rcd__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); }

.rcd__cmds { display: flex; flex-direction: column; gap: var(--space-3); }
.rcd__cmd { display: flex; flex-direction: column; gap: var(--space-3); }
/* One command: the section names it, so its field has no label of its own. */
.rcd__cmd :deep(.field__label:empty) { display: none; }
/* Several commands: each in a quiet box of its own, numbered in the order they start. */
.rcd__cmd.is-several {
  padding: var(--space-2) var(--space-3) var(--space-3);
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.rcd__cmd-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: calc(var(--space-2) * -1); }
.rcd__cmd-num { font-size: var(--text-xs); font-weight: 600; color: var(--fg-subtle); font-variant-numeric: tabular-nums; }
.rcd__cmd-row { display: grid; grid-template-columns: minmax(0, 1fr) 148px; gap: var(--space-3); align-items: start; }

/* Ports: one field each, so a command can forward several. */
.rcd__ports { display: flex; flex-direction: column; gap: 6px; }
.rcd__port { display: flex; align-items: center; gap: 4px; }
.rcd__port .input { flex: 1; min-width: 0; }
.rcd__port-add { align-self: flex-start; margin-left: -6px; }

/* Environment variables: a quiet table of name = value rows. */
.rcd__vars {
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  overflow: hidden;
}
.rcd__var {
  display: grid;
  grid-template-columns: minmax(0, 2fr) auto minmax(0, 3fr) auto;
  align-items: center;
  gap: var(--space-1);
  padding: 2px 6px 2px 2px;
}
.rcd__var + .rcd__var { border-top: 1px solid var(--line-soft); }
.rcd__var .input {
  height: 28px;
  width: 100%;
  padding: 0 var(--space-2);
  color: var(--fg);
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm);
}
.rcd__var .input::placeholder { color: var(--fg-faint); }
.rcd__var .input:focus-visible { outline: none; }
.rcd__var .input:focus { background: var(--bg-inset); box-shadow: inset 0 0 0 1px var(--accent-line); }
.rcd__eq { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-faint); }
.rcd__switch-row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); }
.rcd__switch-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.rcd__btn-icon { width: 14px; height: 14px; stroke-width: 1.85; }
.rcd__play { color: var(--ripe-done); }
.rcd__foot-error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); }

@media (max-width: 900px) {
  .rcd { grid-template-columns: 220px minmax(0, 1fr); }
  .rcd__cmd-row { grid-template-columns: minmax(0, 1fr) 112px; }
}
</style>
