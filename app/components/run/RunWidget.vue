<script setup lang="ts">
import { Cable, ChevronDown, ChevronRight, Plus, RefreshCw, RotateCw, Settings2, Square, Undo2, Play } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { useWorkspace } from '~/stores/workspace'
import { useRunConfigs } from '~/stores/run'
import { openExternal } from '~/composables/useBackend'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import type { RunConfig } from '~/types/run'
import { commandsOf, groupDir, isCompound, pickerSections } from '~/utils/runConfigs'
import { runConfigIcon } from '~/utils/runKinds'

/**
 * The run configurations of the project in view, top right in the titlebar like an IDE's: the configuration
 * picker, Run (Rerun while it runs), Run proxied in a remote project (its ports forwarded to the same ports
 * here), and Stop while it runs. The picker shows the configurations run last (or a few to start with) and folds
 * the rest under "More configurations"; it also lists the forwarded ports and opens the configurations dialog.
 */
const { t } = useI18n()
const ws = useWorkspace()
const runs = useRunConfigs()

const path = computed(() => ws.activeProjectPath)
const remote = computed(() => isEnvPath(path.value))
const configs = computed(() => runs.configsFor(path.value))
const selected = computed(() => runs.selectedFor(path.value))
const live = computed(() => (path.value && selected.value ? runs.liveRun(path.value, selected.value.id) : null))
const forwards = computed(() => runs.forwardsFor(path.value))
const detecting = computed(() => !!path.value && !!runs.detecting[path.value])

/* Configurations are looked for when a project comes into view, and again (when stale) as the picker opens or the window comes back. */
function look(force = false) {
  if (path.value) void runs.detect(path.value, force)
}
watch(path, () => look(), { immediate: true })
const onFocus = () => { if (path.value && !isEnvPath(path.value)) look() }
onMounted(() => window.addEventListener('focus', onFocus))
onBeforeUnmount(() => window.removeEventListener('focus', onFocus))

/** The project's name heads its own folder's group; a sub-project's folder heads its. */
const groupName = (dir: string) => dir || ws.activeProject?.name || t('run.project')

/** The rest of the configurations are folded under one row until it is opened (kept while the app runs). */
const showAll = ref(false)
const sections = computed(() => pickerSections(configs.value, path.value ? runs.recent[path.value] ?? [] : [], selected.value?.id ?? null))

/** What a configuration's row says under its name: its command line, or each of them. */
const commandHint = (c: RunConfig) => (isCompound(c) ? commandsOf(c).map(x => x.command).join('  +  ') : c.command)

function configItem(p: string, c: RunConfig, withDir: boolean): MenuItem {
  const running = !!runs.liveRun(p, c.id)
  const dir = groupDir(c)
  return {
    label: c.name,
    hint: commandHint(c),
    hintMono: true,
    ...(withDir && dir ? { aside: dir, asideMono: true } : {}),
    icon: runConfigIcon(c),
    checked: c.id === selected.value?.id,
    check: 'radio',
    open: running,
    onSelect: () => runs.select(p, c.id),
    action: { label: running ? t('run.rerunNamed', { name: c.name }) : t('run.runNamed', { name: c.name }), icon: running ? RotateCw : Play, onSelect: () => runs.run(p, c.id) },
  }
}

const items = computed<MenuItem[]>(() => {
  const p = path.value
  if (!p) return []
  const out: MenuItem[] = []
  // First, ports of this project's environment reachable here: open one in the system browser, or stop it.
  forwards.value.forEach((f, i) => out.push({
    ...(i === 0 ? { group: t('run.forwarded') } : {}),
    label: `localhost:${f.local}`,
    labelMono: true,
    aside: f.local === f.port ? t('run.samePort') : t('run.toPort', { port: f.port }),
    icon: Cable,
    onSelect: () => { openExternal(`http://localhost:${f.local}`).catch(() => {}) },
    remove: { label: t('run.unforward', { port: f.local }), onSelect: () => void runs.unforward(f.key) },
  }))
  // The configurations run last, or a few to start with; their folder beside them, as they come from several.
  const { top, rest, recent } = sections.value
  top.forEach((c, i) => out.push({
    ...(i === 0 ? { ...(recent ? { group: t('run.recent') } : {}), divider: out.length > 0 } : {}),
    ...configItem(p, c, true),
  }))
  // The rest, folded: by folder once shown, the project's own first.
  if (rest.length) {
    out.push({
      label: t('run.more'),
      aside: String(rest.length),
      icon: showAll.value ? ChevronDown : ChevronRight,
      divider: top.length > 0,
      keepOpen: true,
      expanded: showAll.value,
      onSelect: () => { showAll.value = !showAll.value },
    })
    if (showAll.value) {
      let group: string | null = null
      for (const c of rest) {
        const g = groupName(groupDir(c))
        out.push({ ...(g !== group ? { group: g } : {}), ...configItem(p, c, false) })
        group = g
      }
    }
  }
  if (!configs.value.length) {
    out.push({ label: detecting.value ? t('run.looking') : runs.detectError[p] ? t('run.lookFailed') : t('run.none'), hint: runs.detectError[p] ?? undefined, disabled: true })
  }
  out.push(
    { label: t('run.edit'), icon: Settings2, divider: true, onSelect: () => runs.openDialog(p) },
    { label: t('run.add'), icon: Plus, onSelect: () => runs.openDialog(p, 'new') },
    { label: detecting.value ? t('run.looking') : t('run.lookAgain'), icon: RefreshCw, disabled: detecting.value, onSelect: () => look(true) },
  )
  if (runs.hidden[p]?.length) out.push({ label: t('run.restore', runs.hidden[p].length), icon: Undo2, onSelect: () => runs.restoreHidden(p) })
  return out
})

function toggleMenu(toggle: () => void, open: boolean) {
  if (!open) look()
  toggle()
}

/** The picker's words: the chosen configuration, with its sub-project before it. */
const pickLabel = computed(() => selected.value?.name ?? t('run.addShort'))
const pickDir = computed(() => (selected.value ? groupDir(selected.value) : ''))
const pickTitle = computed(() => {
  const c = selected.value
  if (!c) return t('run.pickTitle')
  const dir = groupDir(c)
  return `${dir ? `${dir}: ` : ''}${c.name}\n${commandHint(c)}`
})

function runSelected(proxied = false) {
  const p = path.value
  const c = selected.value
  if (!p) return
  if (!c) { runs.openDialog(p, 'new'); return }
  runs.run(p, c.id, proxied)
}
/** Stop every command of the chosen configuration's run. */
function stopSelected() {
  if (path.value && selected.value) runs.stopConfig(path.value, selected.value.id)
}

const runLabel = computed(() => (live.value ? t('run.rerunNamed', { name: selected.value!.name }) : selected.value ? t('run.runNamed', { name: selected.value.name }) : t('run.run')))
/** Run proxied: where it runs, and which ports are forwarded now. */
const proxyLabel = computed(() => {
  const env = parseEnvPath(path.value)
  const base = t('run.runProxied', { place: env?.instance ?? '' })
  const ports = forwards.value.map(f => (f.local === f.port ? `${f.port}` : `${f.local} → ${f.port}`))
  return ports.length ? `${base}\n${t('run.forwardedNow', { ports: ports.join(', ') })}` : base
})
const proxied = computed(() => !!live.value?.run?.proxied)
</script>

<template>
  <div v-if="path" class="run" role="group" :aria-label="t('run.label')">
    <UiMenu :items="items" placement="bottom-end" :width="300" :max-width="480" :max-height="480" :label="t('run.configurations')">
      <template #default="{ toggle, open }">
        <button
          type="button"
          class="run__pick"
          :class="{ 'is-open': open, 'is-empty': !selected }"
          aria-haspopup="menu"
          :aria-expanded="open"
          :title="open ? undefined : pickTitle"
          @click="toggleMenu(toggle, open)"
        >
          <component :is="selected ? runConfigIcon(selected) : Play" class="run__kind" :class="{ 'is-running': !!live }" aria-hidden="true" />
          <span v-if="pickDir" class="run__dir">{{ pickDir }}</span>
          <span class="run__name">{{ pickLabel }}</span>
          <ChevronDown class="run__chev" aria-hidden="true" />
        </button>
      </template>
    </UiMenu>
    <UiIconButton class="run__go" :label="runLabel" :shortcut="ws.keyLabel('run')" @click="runSelected()">
      <RotateCw v-if="live" />
      <Play v-else />
    </UiIconButton>
    <UiIconButton
      v-if="remote"
      class="run__proxy"
      :class="{ 'has-forwards': forwards.length > 0 }"
      :label="proxyLabel"
      :active="proxied"
      :disabled="!selected"
      @click="runSelected(true)"
    >
      <Cable />
    </UiIconButton>
    <UiIconButton
      v-if="live"
      class="run__stop"
      :label="live.run?.stopping ? t('run.stopNow') : t('run.stopNamed', { name: selected?.name ?? '' })"
      :shortcut="ws.keyLabel('run-stop')"
      @click="stopSelected"
    >
      <Square />
    </UiIconButton>
  </div>
</template>

<style scoped>
.run { display: flex; align-items: center; gap: 2px; min-width: 0; }
.run :deep(.menu) { min-width: 0; }

.run__pick {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  height: 28px;
  min-width: 0;
  max-width: 260px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-md);
  font-size: var(--text-xs);
  color: var(--fg);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.run__pick:hover, .run__pick.is-open { background: var(--bg-hover); }
.run__pick.is-empty { color: var(--fg-muted); }
.run__kind { width: 14px; height: 14px; flex: none; color: var(--fg-muted); stroke-width: 1.85; }
.run__kind.is-running { color: var(--ripe-done-fg); }
.run__dir {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--fg-subtle);
}
.run__dir::after { content: '/'; margin-left: var(--space-1); color: var(--fg-faint); }
.run__name { min-width: 0; font-weight: 520; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.run__chev { width: 14px; height: 14px; color: var(--fg-subtle); flex: none; }

/* Run and Stop carry their meaning in colour, as in an IDE; quiet until hovered otherwise. */
.run__go :deep(svg) { color: var(--ripe-done-fg); }
.run__stop :deep(svg) { color: var(--ripe-error-fg); }
.run__proxy.has-forwards :deep(svg) { color: var(--accent-ink); }

@media (max-width: 1180px) {
  .run__dir { display: none; }
  .run__pick { max-width: 180px; }
}
@media (max-width: 1000px) {
  .run__pick { max-width: 130px; }
}
</style>
