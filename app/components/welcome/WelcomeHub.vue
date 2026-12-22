<script setup lang="ts">
import { AppWindow, GitBranch, Server, X } from 'lucide-vue-next'
import type { Component } from 'vue'
import { useWorkspace } from '~/stores/workspace'
import { useEnvironments } from '~/stores/environments'
import { useWindows } from '~/stores/windows'
import type { ProjectInfo } from '~/types/ipc'
import { longAgo, shortAgo, useNow } from '~/utils/time'

/**
 * Shown when no project is open: the ways in (open, new, clone, a remote environment), then the recent projects.
 * Arrow keys walk every row; Enter opens; Delete forgets the focused recent project. With environments saved,
 * "Where" beside the title says where open, new and clone put the project (this computer or an environment).
 */
const { t } = useI18n()
const ws = useWorkspace()
const envs = useEnvironments()
const win = useWindows()
const where = computed(() => projectWhere())
const whereName = computed(() => (where.value ? envLabels(where.value.hostId, where.value.instance).label : null))

const mod = modLabel()
const ariaMod = mod === 'Ctrl' ? 'Control' : 'Meta'

interface Action {
  id: string
  title: string
  description: string
  icon: Component | string
  keys: string[]
  run: () => void | Promise<void>
}

const actions = computed<Action[]>(() => [
  {
    id: 'open',
    title: t('start.hub.open'),
    description: whereName.value ? t('start.hub.openHintIn', { place: whereName.value }) : t('start.hub.openHint'),
    icon: 'folder',
    keys: [mod, 'O'],
    run: () => guard(openFolderFlow),
  },
  {
    id: 'new',
    title: t('start.hub.new'),
    description: whereName.value ? t('start.hub.newHintIn', { place: whereName.value }) : t('start.hub.newHint'),
    icon: 'folder-plus',
    keys: [mod, 'N'],
    run: () => { ws.dialog = 'new' },
  },
  {
    id: 'clone',
    title: t('start.hub.clone'),
    description: whereName.value ? t('start.hub.cloneHintIn', { place: whereName.value }) : t('start.hub.cloneHint'),
    icon: GitBranch,
    keys: [],
    run: () => { ws.dialog = 'clone' },
  },
  {
    id: 'environments',
    title: t('start.hub.remote'),
    description: t('start.hub.remoteHint'),
    icon: Server,
    keys: [],
    run: () => envs.openView(),
  },
])

/* ---------- errors ---------- */

const error = ref<{ message: string; path: string | null } | null>(null)
const opening = ref<string | null>(null)

function errorText(e: unknown): string {
  if (typeof e === 'string') return e
  if (e instanceof Error) return e.message
  try { return JSON.stringify(e) } catch { return String(e) }
}

async function guard(fn: () => Promise<unknown>, path: string | null = null) {
  error.value = null
  try {
    await fn()
  } catch (e) {
    error.value = { message: errorText(e).replace(/\.$/, ''), path }
  }
}

async function open(p: ProjectInfo) {
  if (opening.value) return
  opening.value = p.path
  await guard(() => ws.openProjectAsking(p.path), p.path)
  opening.value = null
}

async function forget(p: ProjectInfo) {
  if (error.value?.path === p.path) error.value = null
  const rows = rowEls()
  const i = rows.indexOf(document.activeElement as HTMLElement)
  await ws.forgetProject(p.path)
  // Keep keyboard users anchored on the list after a row disappears.
  if (i !== -1) {
    await nextTick()
    const next = rowEls()
    next[Math.min(i, next.length - 1)]?.focus()
  }
}

/* ---------- formatting ---------- */

const tildify = (path: string) => path.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, '~')
/** The folder to show: a remote project's is inside its instance (where it is shows as a chip). */
const shownPath = (path: string) => remotePlace(path)?.dir ?? tildify(path)

const now = useNow()
/** What it is on: where a remote project runs, else its branch. */
function onWhat(p: ProjectInfo): { text: string; title?: string } {
  const place = remotePlace(p.path)
  if (place) return { text: place.where, title: t('start.hub.instance', { instance: place.instance, host: place.host }) }
  if (p.isGit) return p.branch ? { text: p.branch, title: t('start.hub.branch', { branch: p.branch }) } : { text: '' }
  return { text: t('start.hub.noVcs') }
}

/** "2h", then "Yesterday", "4 days ago", a date. */
function ago(ms: number): string {
  if (now.value - ms < 86_400_000) return shortAgo(ms, now.value)
  const text = longAgo(ms, now.value)
  return text.charAt(0).toLocaleUpperCase() + text.slice(1)
}

function rowLabel(p: ProjectInfo): string {
  const place = remotePlace(p.path)
  return [
    t('start.hub.openNamed', { name: p.name }),
    ...(place ? [t('start.hub.inPlace', { place: place.where })] : []),
    shownPath(p.path),
    ...(p.branch ? [t('start.hub.onBranch', { branch: p.branch })] : []),
    t('start.hub.opened', { ago: longAgo(p.lastOpened, now.value) }),
  ].join(', ')
}

/* ---------- agents ---------- */

const noAgents = computed(() => ws.agents.length > 0 && ws.agents.every(a => !a.installed))

/* ---------- keyboard ---------- */

const root = ref<HTMLElement | null>(null)
const rowEls = () => Array.from(root.value?.querySelectorAll<HTMLElement>('[data-row]') ?? [])

function onKey(e: KeyboardEvent) {
  if (ws.paletteOpen || ws.dialog || e.altKey || e.ctrlKey || e.metaKey) return
  const target = e.target as HTMLElement | null
  if (target?.closest?.('input, textarea, [contenteditable="true"]')) return
  const rows = rowEls()
  if (!rows.length) return
  const i = rows.indexOf(document.activeElement as HTMLElement)

  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const step = e.key === 'ArrowDown' ? 1 : -1
    const next = i === -1 ? (step === 1 ? 0 : rows.length - 1) : (i + step + rows.length) % rows.length
    rows[next]!.focus()
  } else if (e.key === 'Home' && i !== -1) {
    e.preventDefault(); rows[0]!.focus()
  } else if (e.key === 'End' && i !== -1) {
    e.preventDefault(); rows[rows.length - 1]!.focus()
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && i !== -1) {
    const path = rows[i]!.dataset.path
    const p = path ? ws.recent.find(r => r.path === path) : undefined
    if (p) { e.preventDefault(); forget(p) }
  }
}

onMounted(() => {
  if (!envs.loaded) envs.load().catch(() => {})
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="m-sheet hub__sheet">
    <div ref="root" class="hub">
      <div class="m-col hub__col">
        <header class="m-page__h">
          <div>
            <h1 class="m-h1">{{ t('start.hub.title') }}</h1>
            <p>{{ t('start.hub.lede') }}</p>
          </div>
          <ProjectWhere v-if="envs.hosts.length" class="hub__where" :title="t('start.hub.where')" :model-value="where" @update:model-value="ws.setWhere" />
        </header>

        <div v-if="noAgents" class="m-strip hub__strip">
          <span class="m-grow">{{ t('start.hub.noAgents') }}</span>
          <UiButton variant="primary" @click="ws.openSetup()">{{ t('start.setup.title') }}</UiButton>
        </div>

        <ul :aria-label="t('start.hub.actions')">
          <li v-for="a in actions" :key="a.id">
            <button
              type="button"
              class="m-set is-go"
              data-row
              :aria-keyshortcuts="a.keys.length ? [ariaMod, ...a.keys.slice(1)].join('+') : undefined"
              @click="a.run()"
            >
              <span class="m-set__i">
                <UiFolderIcon v-if="typeof a.icon === 'string'" line :plus="a.icon === 'folder-plus'" />
                <component :is="a.icon" v-else aria-hidden="true" />
              </span>
              <span>
                {{ a.title }}
                <span class="m-set__s">{{ a.description }}</span>
              </span>
              <span v-if="a.keys.length" class="m-small m-quiet" aria-hidden="true">{{ a.keys.join(' ') }}</span>
            </button>
          </li>
        </ul>

        <div v-if="error" class="m-strip hub__strip hub__error" role="alert">
          <span class="m-grow">
            {{ error.path ? t('start.hub.openFailed', { path: tildify(error.path) }) : t('start.hub.openFailedPlain') }}
            <span class="m-second">{{ error.message }}.{{ error.path ? ` ${t('start.hub.moved')}` : '' }}</span>
          </span>
          <UiButton
            v-if="error.path && ws.recent.some(r => r.path === error!.path)"
            @click="forget(ws.recent.find(r => r.path === error!.path)!)"
          >
            {{ t('start.hub.removeRecent') }}
          </UiButton>
          <UiIconButton :label="t('start.hub.dismiss')" @click="error = null"><X /></UiIconButton>
        </div>

        <h2 id="hub-recent" class="m-h2">{{ t('start.hub.recent') }}</h2>
        <ul v-if="ws.listedRecent.length" aria-labelledby="hub-recent">
          <li v-for="p in ws.listedRecent" :key="p.path" class="hub__item">
            <button
              type="button"
              class="m-set is-go"
              :class="{ 'is-opening': opening === p.path }"
              data-row
              :data-path="p.path"
              :aria-busy="opening === p.path || undefined"
              :aria-label="rowLabel(p)"
              @click="open(p)"
            >
              <span class="m-set__i"><UiProjectBadge :name="p.name" :path="p.path" :hue="ws.projectPrefs[p.path]?.color" /></span>
              <span class="hub__name">
                {{ p.name }}
                <span class="m-set__s m-cut" :title="shownPath(p.path)">{{ shownPath(p.path) }}</span>
              </span>
              <span class="hub__end">
                <span class="hub__on m-cut" :title="onWhat(p).title">{{ onWhat(p).text }}</span>
                <span class="hub__when tabular">{{ win.projectElsewhere(p.path) ? t('start.hub.otherWindow') : ago(p.lastOpened) }}</span>
              </span>
            </button>
            <span class="hub__acts">
              <UiIconButton v-if="!win.projectElsewhere(p.path)" :label="t('start.hub.newWindowNamed', { name: p.name })" tabindex="-1" @click="win.openInNewWindow(p.path)"><AppWindow /></UiIconButton>
              <UiIconButton :label="t('start.hub.removeRecentNamed', { name: p.name })" shortcut="Delete" tabindex="-1" @click="forget(p)"><X /></UiIconButton>
            </span>
          </li>
        </ul>
        <p v-else class="hub__empty">{{ t('start.hub.empty') }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hub__sheet { flex: 1; margin: 0 var(--sheet-gap) var(--sheet-gap); }
.hub { flex: 1; min-width: 0; min-height: 0; overflow-y: auto; scrollbar-gutter: stable both-edges; }
.hub__col { padding: max(48px, 14vh) 0 48px; }
.hub ul { margin: 0; padding: 0; list-style: none; }
.hub__where { flex: none; width: 200px; }
.hub__strip { margin-bottom: 24px; }
.hub__error { margin: 8px 0 0; }
.hub__name { min-width: 0; }
.hub__name > .m-set__s { display: block; max-width: none; }
.hub__end { display: flex; gap: 12px; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.hub__on { width: 160px; }
.hub__when { width: 72px; text-align: right; white-space: nowrap; }
.is-opening { opacity: 0.5; cursor: progress; }
/* Its buttons take the age's place, over the row: a button holds no buttons. */
.hub__item { position: relative; }
.hub__acts { position: absolute; top: 14px; right: 18px; z-index: 2; display: flex; opacity: 0; }
.hub__item:is(:hover, :focus-within) .hub__acts { opacity: 1; }
.hub__item:is(:hover, :focus-within) .hub__when { visibility: hidden; }
.hub__empty { margin: 0; padding: 0 24px; color: var(--fg-muted); }
</style>
