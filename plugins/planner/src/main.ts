import { computed, defineComponent, h, onBeforeUnmount, onMounted, ref, shallowRef, watch, type Component } from 'vue'
import App from './App.vue'
import { dueCount } from './due.ts'
import { readRoute, TAB_KEY, VIEW_ID, type Planner, type Route } from './context.ts'
import { createConnection } from './data/connection.ts'
import { LocalSource } from './data/local.ts'
import { RoutedSource } from './data/routed.ts'
import type { MangoPluginApi } from './host.ts'
import { keepLanguageIn, type Language } from './i18n/language.ts'
import { askCollection, askNewCollection, askNewItem } from './shell/dialogs.ts'
import ServerSettings from './shell/ServerSettings.vue'
import { identifyProjects } from './shell/repository.ts'
import './shell/shell.css'
import { shell } from './shell/strings.ts'
import { createStore, type PlannerStore } from './store.ts'
import { strings } from './strings.ts'
import { scopeOf } from './shell/repository.ts'
import { toastOnce } from './ui/toastOnce.ts'

keepLanguageIn(shallowRef<Language>('en'))

const ICON = 'square-kanban'
let current: PlannerStore | null = null

export function activate(mango: MangoPluginApi) {
  // This computer's collections, and a planner server's once one is connected.
  const source = new RoutedSource(new LocalSource(mango.data))
  const isOpen = () => mango.ui.tabs.active()?.viewId === VIEW_ID
  const store = createStore(mango, { source, inView: isOpen })
  const server = createConnection(mango, source)
  current = store
  const stopIdentifying = identifyProjects(mango, store)
  mango.onBeforeClose(() => store.flushAll())
  mango.onDispose(() => {
    stopIdentifying()
    server.dispose()
    store.dispose()
    if (current === store) current = null
  })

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
    server,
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
    view: { component: App as Component, props: { mango, store, server } },
  })

  /** The settings page is open. */
  const settingsOpen = ref(false)
  const Settings = defineComponent(() => {
    onMounted(() => { settingsOpen.value = true })
    onBeforeUnmount(() => { settingsOpen.value = false })
    return () => h(ServerSettings as Component, { planner, server })
  })
  // Its title is read once, and taking an open page away closes the settings: in another language it is registered again once it is left.
  let page: { title: string; dispose(): void } | null = null
  mango.onDispose(watch(() => [strings.server.title, settingsOpen.value] as const, ([title, open]) => {
    if (open || page?.title === title) return
    page?.dispose()
    const made = mango.ui.settingsPages.register({ id: 'server', title, icon: 'cloud', view: { component: Settings } })
    page = { title, dispose: () => made.dispose() }
  }, { immediate: true }))

  /** Connected through the Mango Cloud this computer is signed in to now, not one it was signed in to before. */
  const usesCloud = () => {
    const [cloud, url] = [mango.server?.current()?.url, server.url.value]
    return server.viaMango.value && !!url && (!cloud || new URL(url).origin === new URL(cloud).origin)
  }
  /** The Mango Cloud this computer is signed in to has a space for the planner: connecting takes a click, no token. */
  mango.server?.registerService({
    id: 'boards',
    title: strings.planner,
    description: () => (server.url.value && !usesCloud() ? strings.server.elsewhere(server.url.value) : strings.server.boards),
    connected: usesCloud,
    status: () => {
      switch (server.state.value) {
        case 'offline': return { tone: 'warn', text: strings.server.away }
        case 'signedOut': return { tone: 'bad', text: strings.server.refused }
        case 'outdated': return { tone: 'bad', text: strings.server.update }
        case 'connecting': return { tone: 'busy', text: strings.server.connecting }
        default: return undefined
      }
    },
    async connect() {
      const now = server.url.value
      if (now && !usesCloud() && !await mango.ui.confirm({ title: strings.server.switchTitle, body: strings.server.switchBody(now), confirmLabel: strings.server.connect })) return null
      return server.connectMango()
    },
  })
  mango.ui.navItems.register({ id: 'planner', title: strings.planner, icon: ICON, shortcut: 'planner', info: () => due.value, active: isOpen, run: () => open() })

  const names = () => [
    mango.shortcuts.register({ id: 'planner', label: strings.commands.open, key: 'Mod+Shift+D', run: toggle }),
    mango.chat.messageActions.register({
      id: 'save-page',
      label: strings.savePage,
      icon: 'notebook-pen',
      when: ctx => ctx.role === 'assistant' && !!ctx.text.trim(),
      async run({ threadId, text }) {
        if (!await loaded()) return
        const title = await mango.ui.prompt({ title: strings.savePage, value: mango.chat.get(threadId)?.title || strings.savedPage })
        if (title === null) return
        const page = store.createCollection({ name: title, workspace: { kind: 'page' }, scope: scopeOf(planner, 'project'), page: { body: text, chats: [threadId] } })
        if (page) open({ collectionId: page.id })
      },
    }),
    mango.commands.register({
      id: 'new-page',
      title: strings.commands.newPage,
      icon: 'file-plus-2',
      keywords: 'planner notes document seite notizen dokument страница заметки документ',
      run: async () => {
        if (!await loaded()) return
        const page = store.createCollection({ workspace: { kind: 'page' }, scope: scopeOf(planner, 'project') })
        if (page) open({ collectionId: page.id })
      },
    }),
    mango.commands.register({ id: 'open', title: strings.commands.open, icon: ICON, keywords: 'board kanban tasks notes table aufgaben notizen tabelle доска задачи заметки таблица', run: () => open() }),
    mango.commands.register({
      id: 'new-item',
      title: strings.commands.newItem,
      icon: ICON,
      keywords: 'planner task bug note add aufgabe notiz hinzufügen задача баг заметка добавить',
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
    }),
    mango.commands.register({
      id: 'new-collection',
      title: strings.commands.newCollection,
      icon: ICON,
      keywords: 'planner board table tabelle доска таблица',
      run: async () => {
        if (!await loaded()) return
        const collection = await askNewCollection(planner)
        if (collection) open({ collectionId: collection.id })
      },
    }),
    mango.commands.register({
      id: 'server',
      title: strings.commands.server,
      icon: 'cloud',
      keywords: 'planner sync share team remote teilen синхронизация команда',
      run: () => mango.ui.openSettings('server'),
    }),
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
    }),
  ]
  // Their titles are read once: in another language they are registered again. The planner's own name is the same in all of them.
  let named: { dispose(): void }[] = []
  mango.onDispose(watch(() => strings.commands.open, () => {
    for (const d of named) d.dispose()
    named = names()
  }, { immediate: true }))
}

/** Before the plugin goes: what was typed is written. */
export async function deactivate() {
  await current?.flushAll()
}
