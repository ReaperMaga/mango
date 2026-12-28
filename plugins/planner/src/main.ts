import { computed, watch, type Component } from 'vue'
import App from './App.vue'
import { dueCount } from './due.ts'
import { readRoute, TAB_KEY, VIEW_ID, type Planner, type Route } from './context.ts'
import { createConnection } from './data/connection.ts'
import { LocalSource } from './data/local.ts'
import { RoutedSource, SERVER } from './data/routed.ts'
import type { MangoPluginApi } from './host.ts'
import { askCollection, askNewCollection, askNewItem } from './shell/dialogs.ts'
import ServerSettings from './shell/ServerSettings.vue'
import { identifyProjects } from './shell/repository.ts'
import './shell/shell.css'
import { shell } from './shell/strings.ts'
import { createStore, type PlannerStore } from './store.ts'
import { strings } from './strings.ts'
import { scopeOf } from './shell/repository.ts'
import { toastOnce } from './ui/toastOnce.ts'

const ICON = 'square-kanban'
let current: PlannerStore | null = null

export function activate(mango: MangoPluginApi) {
  // This computer's collections, and a planner server's once one is connected.
  const source = new RoutedSource(new LocalSource(mango.data))
  const store = createStore(mango, { source })
  const server = createConnection(mango, source)
  current = store
  const stopIdentifying = identifyProjects(mango, store)
  mango.onBeforeClose(() => store.flushAll())
  mango.onDispose(() => {
    stopIdentifying()
    store.dispose()
    if (current === store) current = null
  })

  const isOpen = () => mango.ui.tabs.active()?.viewId === VIEW_ID

  /** Shows the planner's tab, where it was or at `route`. */
  function open(route?: Route) {
    if (!mango.workspace.activeProject()) return toastOnce(mango, strings.noProject, shell.noProjectBody)
    mango.ui.tabs.open(VIEW_ID, { title: strings.planner, key: TAB_KEY, state: route ? { ...route } : undefined })
  }

  function toggle() {
    if (isOpen()) mango.ui.tabs.close(VIEW_ID, TAB_KEY)
    else open()
  }

  /** For dialogs outside of the tab: going somewhere opens it there. */
  const planner: Planner = {
    mango,
    store,
    route: computed(() => readRoute(mango.ui.tabs.active()?.state) ?? { collectionId: store.lastCollection() }),
    go: route => open({ collectionId: route.collectionId ?? store.lastCollection(), ...route }),
  }

  /** At the end of the planner's row in the sidebar. */
  const due = computed(() => {
    const n = store.collections.value.reduce((sum, c) => sum + dueCount(c, store.items(c.id).items, store.now.value), 0)
    return n ? strings.due(n) : ''
  })

  /** The collections are there; says so when they could not be read. */
  async function loaded(): Promise<boolean> {
    if (store.status.value !== 'ready') await store.load()
    // Another load was under way.
    for (let i = 0; i < 100 && store.status.value === 'loading'; i++) await new Promise(r => setTimeout(r, 50))
    if (store.status.value === 'ready') return true
    mango.ui.toast({ title: strings.loadFailed, body: store.error.value ?? '', kind: 'error' })
    return false
  }

  mango.orchestrator?.registerSource(async (key) => {
    const [collectionId, itemId] = key.split(':')
    if (!collectionId || !itemId || !await loaded()) return false
    if (!store.workspace.value.some(c => c.id === collectionId)) return false
    await store.loadItems(collectionId)
    if (!store.item(collectionId, itemId)) return false
    open({ collectionId, itemId })
    return true
  })

  mango.ui.tabs.register({
    id: VIEW_ID,
    icon: ICON,
    header: 'none',
    restore: true,
    view: { component: App as Component, props: { mango, store } },
  })
  mango.ui.settingsPages.register({
    id: 'server',
    title: strings.server.title,
    icon: 'cloud',
    view: { component: ServerSettings as Component, props: { planner, server } },
  })
  /** The Mango Cloud this computer is signed in to has a space for the planner: connecting takes a click, no token. */
  mango.server?.registerService({
    id: 'boards',
    title: strings.planner,
    description: () => (server.url.value && !server.viaMango.value ? strings.server.elsewhere(server.url.value) : strings.server.boards),
    connected: () => server.viaMango.value,
    async connect() {
      const now = server.url.value
      if (now && !await mango.ui.confirm({ title: strings.server.switchTitle, body: strings.server.switchBody(now), confirmLabel: strings.server.connect })) return null
      return server.connectMango()
    },
  })
  // Signing the computer in anew ended the token the planner had: it gets the new one, once.
  const refused = computed(() => {
    const s = server.viaMango.value && mango.server?.current() ? store.places.value.find(p => p.id === SERVER)?.status : null
    return !!s && !s.online && s.readonly
  })
  mango.onDispose(watch(refused, (is) => { if (is) void server.connectMango() }))
  mango.ui.navItems.register({ id: 'planner', title: strings.planner, icon: ICON, shortcut: 'planner', info: () => due.value, active: isOpen, run: () => open() })
  mango.shortcuts.register({ id: 'planner', label: strings.commands.open, key: 'Mod+Shift+D', run: toggle })

  mango.chat.messageActions.register({
    id: 'save-page',
    label: 'Save as Planner page',
    icon: 'notebook-pen',
    when: ctx => ctx.role === 'assistant' && !!ctx.text.trim(),
    async run({ threadId, text }) {
      if (!await loaded()) return
      const title = await mango.ui.prompt({ title: 'Save as Planner page', value: mango.chat.get(threadId)?.title || 'Notes' })
      if (title === null) return
      const page = store.createCollection({ name: title, workspace: { kind: 'page' }, scope: scopeOf(planner, 'project'), page: { body: text, chats: [threadId] } })
      if (page) open({ collectionId: page.id })
    },
  })
  mango.commands.register({
    id: 'new-page',
    title: 'New Planner page', icon: 'file-plus-2', keywords: 'planner notes document',
    run: async () => {
      if (!await loaded()) return
      const page = store.createCollection({ workspace: { kind: 'page' }, scope: scopeOf(planner, 'project') })
      if (page) open({ collectionId: page.id })
    },
  })
  mango.commands.register({ id: 'open', title: strings.commands.open, icon: ICON, keywords: 'board kanban tasks notes table', run: () => open() })
  mango.commands.register({
    id: 'new-item',
    title: strings.commands.newItem,
    icon: ICON,
    keywords: 'planner task bug note add',
    run: async () => {
      if (!await loaded()) return
      // In the planner it goes into the collection on screen.
      const shown = (isOpen() ? readRoute(mango.ui.tabs.active()?.state)?.collectionId : null) ?? store.lastCollection()
      const collection = store.collections.value.find(c => c.id === shown) ?? store.collections.value[0] ?? await askNewCollection(planner)
      if (!collection) return
      const added = await askNewItem(planner, collection.id)
      if (!added) return
      const route: Route = { collectionId: added.collection.id, itemId: added.item.id }
      if (added.open) return open(route)
      mango.ui.toast({ title: strings.itemAdded(added.collection.name), kind: 'success', action: { label: strings.show, run: () => open(route) } })
    },
  })
  mango.commands.register({
    id: 'new-collection',
    title: strings.commands.newCollection,
    icon: ICON,
    keywords: 'planner board table',
    run: async () => {
      if (!await loaded()) return
      const collection = await askNewCollection(planner)
      if (collection) open({ collectionId: collection.id })
    },
  })
  mango.commands.register({
    id: 'server',
    title: strings.commands.server,
    icon: 'cloud',
    keywords: 'planner sync share team remote',
    run: () => mango.ui.openSettings('server'),
  })
  mango.ui.menus.register('thread', {
    id: 'add',
    label: strings.commands.addThread,
    icon: ICON,
    run: async ({ threadId }) => {
      const title = mango.chat.get(threadId)?.title
      if (title === undefined || !await loaded()) return
      const collection = await askCollection(planner)
      if (!collection) return
      const item = await store.createItem(collection.id, { title, chats: [threadId] })
      if (!item) return
      mango.ui.toast({
        title: strings.itemAdded(collection.name),
        kind: 'success',
        action: { label: strings.show, run: () => open({ collectionId: collection.id, itemId: item.id }) },
      })
    },
  })
}

/** Before the plugin goes: what was typed is written. */
export async function deactivate() {
  await current?.flushAll()
}
