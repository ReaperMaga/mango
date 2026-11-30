<script setup lang="ts">
import { Copy, Minus, Play, Plus, RefreshCw, X } from 'lucide-vue-next'
import type { RunConfig } from '~/types/run'
import { useWorkspace } from '~/stores/workspace'
import { useRunConfigs } from '~/stores/run'
import { isEnvPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
import { runKindIcon } from '~/utils/runKinds'
import { copyOf, formatPorts, newConfigId, parsePorts, validEnvName } from '~/utils/runConfigs'

/**
 * Run configurations of one project, like an IDE's "Edit configurations": the list on the left (grouped by
 * sub-project, detected ones among them), the chosen one's settings on the right. Everything is a draft until
 * Save; a detected configuration that is changed becomes the user's own, one that is removed is hidden.
 */
const { t } = useI18n()
const ws = useWorkspace()
const runs = useRunConfigs()

const open = computed(() => !!runs.dialog)
const path = computed(() => runs.dialog?.projectPath ?? null)
const remote = computed(() => isEnvPath(path.value))
const projectName = computed(() => ws.openProjects.find(p => p.path === path.value)?.name ?? (path.value ? baseName(path.value) : ''))

/** The configurations as the dialog shows them, with the ports field as typed. */
interface Draft extends RunConfig { portsText: string }
const drafts = ref<Draft[]>([])
const chosen = ref<string | null>(null)
const touched = ref(false)

const toDraft = (c: RunConfig): Draft => ({ ...c, env: c.env.map(e => ({ ...e })), ports: [...c.ports], portsText: formatPorts(c.ports) })

function blank(dir = ''): Draft {
  return toDraft({ id: newConfigId(), name: t('run.dialog.unnamed'), kind: 'shell', command: '', dir, env: [], ports: [], autoPorts: true })
}

watch(() => runs.dialog, (d) => {
  if (!d) return
  touched.value = false
  drafts.value = runs.configsFor(d.projectPath).map(toDraft)
  if (d.select === 'new') add()
  else chosen.value = drafts.value.find(c => c.id === d.select)?.id ?? drafts.value[0]?.id ?? null
}, { immediate: true })

/* Detection may finish after the dialog opened: detected configurations it did not show yet join the list. */
watch(() => (path.value ? runs.detected[path.value] : undefined), (found) => {
  if (!open.value || !found) return
  const have = new Set(drafts.value.map(c => c.id))
  const hidden = new Set(runs.hidden[path.value!] ?? [])
  const fresh = found.filter(c => !have.has(c.id) && !hidden.has(c.id)).map(toDraft)
  if (fresh.length) drafts.value.push(...fresh)
  if (!chosen.value) chosen.value = drafts.value[0]?.id ?? null
})

const current = computed(() => drafts.value.find(c => c.id === chosen.value) ?? null)

/** The list, grouped by folder: the project's own first, then each sub-project. */
const groups = computed(() => {
  const out: { dir: string; label: string; items: Draft[] }[] = []
  for (const c of drafts.value) {
    let g = out.find(x => x.dir === c.dir)
    if (!g) out.push(g = { dir: c.dir, label: c.dir || projectName.value, items: [] })
    g.items.push(c)
  }
  return out.sort((a, b) => (a.dir === '' ? -1 : b.dir === '' ? 1 : a.dir.localeCompare(b.dir)))
})
/** Folders the project's configurations run in, offered for a new one. */
const knownDirs = computed(() => [...new Set(drafts.value.map(c => c.dir).filter(Boolean))].sort())

function add() {
  const d = blank(current.value?.dir ?? '')
  drafts.value.push(d)
  chosen.value = d.id
  nextTick(() => (document.getElementById('run-name') as HTMLInputElement | null)?.select())
}
function duplicate() {
  const c = current.value
  if (!c) return
  const d = toDraft(copyOf(c, t('run.dialog.copyName', { name: c.name })))
  drafts.value.splice(drafts.value.indexOf(c) + 1, 0, d)
  chosen.value = d.id
}
function remove() {
  const c = current.value
  if (!c) return
  const i = drafts.value.indexOf(c)
  drafts.value.splice(i, 1)
  chosen.value = (drafts.value[i] ?? drafts.value[i - 1])?.id ?? null
}

/* ---------- checks ---------- */
function problemsOf(c: Draft) {
  const p: Partial<Record<'name' | 'command' | 'dir' | 'ports' | 'env', string>> = {}
  if (!c.name.trim()) p.name = t('run.dialog.needName')
  if (!c.command.trim()) p.command = t('run.dialog.needCommand')
  const dir = c.dir.trim()
  if (/^([\\/]|[A-Za-z]:)/.test(dir) || dir.split(/[\\/]/).includes('..')) p.dir = t('run.dialog.badDir')
  if (parsePorts(c.portsText) === null) p.ports = t('run.dialog.badPorts')
  const bad = c.env.find(e => !validEnvName(e.name.trim()))
  if (bad) p.env = t('run.dialog.badEnv', { name: bad.name.trim() || '…' })
  return p
}
const problems = computed(() => (current.value ? problemsOf(current.value) : {}))
const invalid = computed(() => drafts.value.find(c => Object.keys(problemsOf(c)).length > 0) ?? null)

/** The draft as a configuration: trimmed, ports read from their field. */
function finished(c: Draft): RunConfig {
  const { portsText, ...rest } = c
  return {
    ...rest,
    name: c.name.trim(),
    command: c.command.trim(),
    dir: c.dir.trim().replace(/\\/g, '/').replace(/^\.\/?/, '').replace(/\/+$/, ''),
    env: c.env.map(e => ({ name: e.name.trim(), value: e.value })).filter(e => e.name),
    ports: parsePorts(portsText) ?? [],
  }
}

function save(andRun = false) {
  touched.value = true
  if (invalid.value) {
    chosen.value = invalid.value.id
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
    const rows = document.querySelectorAll<HTMLInputElement>('.rcd__var-name')
    rows[rows.length - 1]?.focus()
  })
}
</script>

<template>
  <UiDialog :open="open" :title="t('run.dialog.title', { project: projectName })" :width="820" @close="close">
    <div class="rcd">
      <!-- The list: grouped by folder, with add, copy and remove above it. -->
      <div class="rcd__side">
        <div class="rcd__tools" role="toolbar" :aria-label="t('run.dialog.listActions')">
          <UiIconButton size="sm" :label="t('run.dialog.add')" @click="add"><Plus /></UiIconButton>
          <UiIconButton size="sm" :label="t('run.dialog.remove')" :disabled="!current" @click="remove"><Minus /></UiIconButton>
          <UiIconButton size="sm" :label="t('run.dialog.copy')" :disabled="!current" @click="duplicate"><Copy /></UiIconButton>
          <span class="rcd__tools-gap" />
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
        <div class="rcd__list" role="listbox" :aria-label="t('run.configurations')">
          <template v-for="g in groups" :key="g.dir">
            <div class="rcd__group" :class="{ 'is-mono': !!g.dir }">{{ g.label }}</div>
            <button
              v-for="c in g.items"
              :key="c.id"
              type="button"
              role="option"
              class="rcd__item"
              :class="{ 'is-chosen': c.id === chosen, 'is-bad': touched && Object.keys(problemsOf(c)).length > 0 }"
              :aria-selected="c.id === chosen"
              @click="chosen = c.id"
            >
              <component :is="runKindIcon(c.kind)" class="rcd__item-icon" aria-hidden="true" />
              <span class="rcd__item-name">{{ c.name || t('run.dialog.unnamed') }}</span>
              <span v-if="c.detected" class="rcd__item-tag">{{ t('run.dialog.detected') }}</span>
            </button>
          </template>
          <p v-if="!drafts.length" class="rcd__empty">
            {{ path && runs.detecting[path] ? t('run.looking') : t('run.dialog.empty') }}
          </p>
        </div>
      </div>

      <!-- The chosen configuration. -->
      <form v-if="current" class="rcd__form" novalidate @submit.prevent="save()">
        <p v-if="current.detected" class="rcd__note">{{ t('run.dialog.detectedNote') }}</p>
        <UiField :label="t('run.dialog.name')" for="run-name" :error="touched ? problems.name : null">
          <input id="run-name" v-model="current.name" class="input" type="text" autocomplete="off" spellcheck="false">
        </UiField>
        <UiField :label="t('run.dialog.command')" for="run-command" :hint="remote ? t('run.dialog.commandHintRemote') : t('run.dialog.commandHint')" :error="touched ? problems.command : null">
          <input id="run-command" v-model="current.command" class="input input--mono" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="pnpm run dev">
        </UiField>
        <UiField :label="t('run.dialog.dir')" for="run-dir" :hint="t('run.dialog.dirHint')" :error="touched ? problems.dir : null">
          <input id="run-dir" v-model="current.dir" class="input input--mono" type="text" list="run-dirs" autocomplete="off" autocapitalize="off" spellcheck="false" :placeholder="t('run.dialog.dirPlaceholder')">
          <datalist id="run-dirs">
            <option v-for="d in knownDirs" :key="d" :value="d" />
          </datalist>
        </UiField>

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

        <!-- Forwarding: only where the project runs elsewhere. -->
        <div v-if="remote" class="rcd__section">
          <UiField :label="t('run.dialog.ports')" for="run-ports" :hint="t('run.dialog.portsHint')" :error="touched ? problems.ports : null">
            <input id="run-ports" v-model="current.portsText" class="input input--mono" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="3000, 5173">
          </UiField>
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

    <template #footer>
      <p v-if="touched && invalid" class="rcd__foot-error" role="alert">{{ t('run.dialog.fixFirst', { name: invalid.name || t('run.dialog.unnamed') }) }}</p>
      <UiButton variant="ghost" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton :disabled="!current" @click="save(true)"><Play class="rcd__btn-icon" aria-hidden="true" />{{ t('run.dialog.saveRun') }}</UiButton>
      <UiButton variant="primary" @click="save()">{{ t('common.actions.save') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.rcd {
  display: grid;
  grid-template-columns: 236px minmax(0, 1fr);
  gap: var(--space-5);
  min-height: 380px;
}

/* ---------- list ---------- */
.rcd__side {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  overflow: hidden;
}
.rcd__tools {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: var(--space-1);
  border-bottom: 1px solid var(--line-soft);
}
.rcd__tools-gap { flex: 1; }
.rcd__list {
  flex: 1;
  min-height: 0;
  max-height: 52vh;
  overflow-y: auto;
  padding: var(--space-1);
}
.rcd__group {
  padding: var(--space-3) var(--space-2) var(--space-1);
  font-size: var(--text-2xs);
  font-weight: 560;
  color: var(--fg-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rcd__group:first-child { padding-top: var(--space-1); }
.rcd__group.is-mono { font-family: var(--font-mono); }
.rcd__item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  height: 28px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  color: var(--fg-muted);
  text-align: left;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.rcd__item:hover { background: var(--bg-hover); color: var(--fg); }
.rcd__item.is-chosen { background: var(--bg-active); color: var(--fg); }
.rcd__item.is-bad .rcd__item-name { color: var(--ripe-error-fg); }
.rcd__item-icon { width: 14px; height: 14px; flex: none; stroke-width: 1.85; color: var(--fg-subtle); }
.rcd__item.is-chosen .rcd__item-icon { color: var(--accent-ink); }
.rcd__item-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rcd__item-tag { flex: none; font-size: var(--text-2xs); color: var(--fg-faint); }
.rcd__empty { margin: 0; padding: var(--space-3) var(--space-2); font-size: var(--text-xs); color: var(--fg-subtle); }

/* ---------- form ---------- */
.rcd__form { display: flex; flex-direction: column; gap: var(--space-4); min-width: 0; padding-top: var(--space-1); }
.rcd__form :deep(.field + .field) { margin-top: 0; }
.rcd__form--empty { align-items: flex-start; justify-content: center; }
.rcd__note { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); line-height: var(--leading-tight); }
.input--mono { font-family: var(--font-mono); font-size: var(--text-xs); }
.rcd__section { display: flex; flex-direction: column; gap: var(--space-2); padding-top: var(--space-3); border-top: 1px solid var(--line-soft); }
.rcd__section-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.rcd__label { font-size: var(--text-xs); font-weight: 560; color: var(--fg-muted); }
.rcd__hint { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); line-height: var(--leading-tight); }
.rcd__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error); }
.rcd__vars { display: flex; flex-direction: column; gap: var(--space-1); }
.rcd__var { display: grid; grid-template-columns: minmax(0, 2fr) auto minmax(0, 3fr) auto; align-items: center; gap: var(--space-2); }
.rcd__var .input {
  height: 28px;
  width: 100%;
  padding: 0 var(--space-2);
  background: var(--bg-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
}
.rcd__var .input:focus-visible { outline: none; }
.rcd__var .input:focus { border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.rcd__eq { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-faint); }
.rcd__switch-row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); margin-top: var(--space-1); }
.rcd__switch-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.rcd__btn-icon { width: 14px; height: 14px; stroke-width: 1.85; }
.rcd__foot-error { margin: 0 auto 0 0; font-size: var(--text-xs); color: var(--ripe-error); }

@media (max-width: 900px) {
  .rcd { grid-template-columns: 200px minmax(0, 1fr); gap: var(--space-4); }
}
</style>
