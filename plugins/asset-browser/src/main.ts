import { computed, effectScope, shallowRef, watch, type Component, type EffectScope } from 'vue'
import type { MangoPluginApi } from '../../mango-plugin'
import App from './App.vue'
import { registerAgentTools } from './agent/index.ts'
import { readRoute, TAB_KEY, VIEW_ID, type Route } from './context.ts'
import { createConnection, type CloudConnection } from './data/connection.ts'
import { LocalSource } from './data/local.ts'
import { createDesktopHost } from './desktop.ts'
import { createSession, type Session } from './shell/session.ts'
import { createAssetStore } from './store/index.ts'
import { words } from './store/words.ts'
import { strings } from './strings.ts'

const ICON = 'package-open'
/** How long Settings waits for the server after Connect. */
const ANSWER_MS = 10_000

export function activate(mango: MangoPluginApi) {
  /** Everything there is, made when a tab first shows: until then nothing is read and nobody is asked. */
  const running = shallowRef<{ session: Session; cloud: CloudConnection; scope: EffectScope } | null>(null)

  function start() {
    if (running.value) return running.value
    // Not in the scope of the tab that happened to be first: it outlives it.
    const scope = effectScope(true)
    return running.value = scope.run(() => {
      const host = createDesktopHost(mango)
      const cloud = createConnection({ server: mango.server, log: host.log })
      const local = new LocalSource({
        call: (command, args) => mango.backend.call(command, args),
        on: (event, handler) => mango.backend.on(event, handler),
      })
      const store = createAssetStore({
        host,
        sources: computed(() => (cloud.source.value ? [cloud.source.value, local] : [local])),
        waiting: computed(() => (cloud.status.value && !cloud.source.value ? { place: 'cloud' as const, status: cloud.status.value } : null)),
      })
      const session = createSession({
        host,
        store,
        retry: () => cloud.retry(),
        openTab: (route, title) => mango.ui.tabs.open(VIEW_ID, { title, key: route.own ? `file:${route.collection}/${route.file}` : TAB_KEY, state: { ...route } }),
        showSaved(dir) {
          // Mango's Files window has the project; there is no other place it could show.
          const project = mango.workspace.activeProject()
          return project && (dir === project || /^[/\\]/.test(dir.slice(project.length)) && dir.startsWith(project)) ? () => void mango.ui.files.reveal(dir).catch(e => host.log('Showing what was saved', e)) : null
        },
      })
      mango.onDispose(() => {
        store.dispose()
        local.dispose()
        cloud.dispose()
        host.dispose()
        scope.stop()
        running.value = null
      })
      return { session, cloud, scope }
    })!
  }

  const isOpen = () => mango.ui.tabs.active()?.viewId === VIEW_ID
  const isMain = () => { const tab = mango.ui.tabs.active(); return tab?.viewId === VIEW_ID && !readRoute(tab.state)?.own }

  /** Shows the main tab, where it was or at `route`. */
  function open(route?: Route): boolean {
    if (!mango.workspace.activeProject()) {
      mango.ui.toast({ title: strings.noProject, body: strings.noProjectBody })
      return false
    }
    mango.ui.tabs.open(VIEW_ID, { title: strings.title, key: TAB_KEY, state: route ? { ...route } : undefined })
    return true
  }

  mango.ui.tabs.register({
    id: VIEW_ID,
    icon: ICON,
    header: 'none',
    restore: true,
    view: { component: App as Component, props: { session: () => start().session } },
  })
  const KEYWORDS = 'models textures sounds pictures files library share team assets'
  const names = () => [
    mango.ui.navItems.register({ id: 'assets', title: strings.title, icon: ICON, shortcut: 'assets', active: isOpen, run: () => open() }),
    mango.shortcuts.register({
      id: 'assets',
      label: strings.commands.open,
      key: 'Mod+Shift+L',
      run: () => { if (isMain()) mango.ui.tabs.close(VIEW_ID, TAB_KEY); else open() },
    }),
    mango.commands.register({ id: 'open', title: strings.commands.open, icon: ICON, keywords: KEYWORDS, run: () => { open() } }),
    mango.commands.register({ id: 'new-collection', title: strings.commands.newCollection, icon: ICON, keywords: KEYWORDS, run: () => { if (open()) start().session.wish.value = 'new' } }),
    mango.commands.register({ id: 'add-files', title: strings.commands.addFiles, icon: ICON, keywords: `${KEYWORDS} upload`, run: () => { if (open()) start().session.wish.value = 'add' } }),
  ]
  // Their titles are read once: in another language they are registered again.
  let named: { dispose(): void }[] = []
  mango.onDispose(watch(() => strings.commands.open, () => {
    for (const d of named) d.dispose()
    named = names()
  }, { immediate: true }))

  registerAgentTools(mango, () => start().session)

  /** The row in Settings > Mango Cloud. There is nothing to set up: it connects with the first tab. */
  const online = () => !!running.value?.cloud.source.value && running.value.session.store.places.value.some(p => p.id === 'cloud' && p.online)
  mango.server?.registerService({
    id: 'assets',
    title: strings.title,
    icon: ICON,
    description: () => (running.value ? strings.service : `${strings.service} ${strings.serviceIdle}`),
    connected: online,
    async connect() {
      const { cloud, session } = start()
      cloud.retry()
      const status = () => cloud.status.value && !cloud.source.value ? cloud.status.value : session.store.places.value.find(p => p.id === 'cloud') ?? null
      if (!online()) {
        await new Promise<void>((done) => {
          // There, or a reason why not.
          const stop = watch(() => online() || ![null, undefined, words.connecting].includes(status()?.message), (known) => { if (known) end() })
          const timer = setTimeout(end, ANSWER_MS)
          function end() {
            clearTimeout(timer)
            stop()
            done()
          }
        })
      }
      return online() ? null : status()?.message ?? strings.serviceSlow
    },
  })
}
