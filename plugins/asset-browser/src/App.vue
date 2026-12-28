<script setup lang="ts">
import { computed, provide, watch } from 'vue'
import { ASSETS, readRoute, type Route } from './context.ts'
import OwnFile from './shell/OwnFile.vue'
import { SESSION, type Session } from './shell/session.ts'
import './shell/shell.css'
import Workspace from './shell/Workspace.vue'
import { ASSET_HOST } from './ui/host.ts'

/** One tab: the collections with their files, or one file in a tab of its own. All tabs of a window share the session and its store. */
const props = defineProps<{
  /** Made when the first tab shows: until then the plugin has read nothing. */
  session: () => Session
  /** `replace`: nobody went there. Where a state is an address, going back must not lead to the one before. */
  ctx: { readonly state: unknown; setState(state: unknown, replace?: boolean): void; setTitle(title: string): void; close(): void }
}>()
// eslint-disable-next-line vue/no-setup-props-reactivity-loss -- one session for as long as it is mounted
const session = props.session()
const { host, store } = session

const route = computed<Route>(() => {
  const r = readRoute(props.ctx.state) ?? { collection: null }
  if (r.collection) return r
  const all = store.collections.value
  const last = store.lastKey()
  if (last && all.some(c => `${c.place}:${c.id}` === last)) return { ...r, collection: last }
  // The one of last time is on a place that has not answered yet: not another one for a moment.
  if (last && store.places.value.some(p => last.startsWith(`${p.id}:`) && !p.ready && !p.error && p.loading)) return r
  return { ...r, collection: all[0] ? `${all[0].place}:${all[0].id}` : null }
})
function go(next: Partial<Route>, replace = false) {
  const elsewhere = next.collection !== undefined && next.collection !== route.value.collection
  props.ctx.setState({ ...(elsewhere ? {} : route.value), ...next }, replace)
}
// The one it began with stays: it must not turn into another when a collection comes or goes.
watch([() => route.value.collection, () => readRoute(props.ctx.state)?.collection], ([now, said]) => {
  if (now && !said) props.ctx.setState({ ...route.value }, true)
}, { immediate: true })
provide(SESSION, session)
provide(ASSET_HOST, host)
provide(ASSETS, { host, store, route, go })
</script>

<template>
  <OwnFile v-if="route.own && route.file && route.collection" :collection-key="route.collection" :file="route.file" @title="t => ctx.setTitle(t)" @close="ctx.close()" />
  <Workspace v-else />
</template>
