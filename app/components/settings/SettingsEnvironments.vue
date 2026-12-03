<script setup lang="ts">
import { instanceKey, singleOf, useEnvironments, type EnvSelection } from '~/stores/environments'
import { useWorkspace } from '~/stores/workspace'
import EnvHome from '~/components/envs/EnvHome.vue'
import EnvServerPage from '~/components/envs/EnvServerPage.vue'
import EnvInstancePage from '~/components/envs/EnvInstancePage.vue'
import EnvHostDialog from '~/components/envs/EnvHostDialog.vue'
import EnvCreateDialog from '~/components/envs/EnvCreateDialog.vue'
import EnvJoinDialog from '~/components/envs/EnvJoinDialog.vue'
import EnvMachineDialog from '~/components/envs/EnvMachineDialog.vue'
import EnvMachineLoreDialog from '~/components/envs/EnvMachineLoreDialog.vue'

/**
 * Settings > Environments. Three levels in the content column: the machines, a server's page, an
 * instance's page; each page's breadcrumb leads back up (and Alt+Left). Pages are kept alive while
 * another shows, and Settings keeps this section mounted once it has been opened, so an installer,
 * a sign-in or a shell started here keeps running while the user looks elsewhere.
 *
 * Where it is lives in the store (`envs.selected`); it is mirrored into `ws.settingsPage` as
 * `<hostId>` or `<hostId>/<instance>`, so other places can also open a page that way.
 *
 * `active`: the section is on screen (Settings open on it).
 */
const props = defineProps<{ active: boolean }>()

const envs = useEnvironments()
const ws = useWorkspace()
const root = ref<HTMLElement | null>(null)
const host = computed(() => (envs.selected ? envs.host(envs.selected.hostId) : null))
/** Where we are; a joined environment or a machine has no server page, so it is always its one instance. */
const sel = computed<EnvSelection | null>(() => {
  const s = envs.selected
  const only = singleOf(host.value)
  return s && only ? { hostId: s.hostId, instance: only } : s
})
const single = computed(() => !!singleOf(host.value))

/* ---------- data: fresh every time the section shows ---------- */

async function refresh() {
  if (!envs.loaded) await envs.load().catch(() => { /* the empty state explains */ })
  if (sel.value && !envs.host(sel.value.hostId)) envs.home()
  await Promise.all(envs.hosts.map(h => envs.refreshHost(h.id)))
}

watch(() => props.active, (a) => { if (a) refresh() }, { immediate: true })

/* A starting or stopping instance settles in a few seconds: look again until it has. */
let settleTimer: ReturnType<typeof setInterval> | undefined
watch(() => {
  if (!props.active) return ''
  return envs.hosts
    .filter(h => (envs.instances[h.id] ?? []).some(i => i.status === 'starting' || i.status === 'stopping'))
    .map(h => h.id)
    .join('\n')
}, (ids) => {
  clearInterval(settleTimer)
  if (!ids) return
  settleTimer = setInterval(() => {
    for (const id of ids.split('\n')) if (!envs.loadingInstances[id]) envs.refreshInstances(id)
  }, 2500)
})
onBeforeUnmount(() => clearInterval(settleTimer))

/* ---------- navigation ---------- */

const keyOf = (s: EnvSelection | null) => (s ? (s.instance ? instanceKey(s.hostId, s.instance) : s.hostId) : '')

/**
 * The store's place and `ws.settingsPage` follow each other while Settings shows this section. Coming into
 * view, a page asked for (`ws.openSettings('environments', …, page)`) moves the store, and without one the
 * section opens where the store is (where the user left it, or where `envs.select` put it). Once in view,
 * the store wins when it moved (a row, a crumb), and a new page set from outside moves it.
 */
function go(page: string | null) {
  if (!page) return envs.home()
  const cut = page.indexOf('/')
  envs.select(cut < 0 ? page : page.slice(0, cut), cut < 0 ? null : page.slice(cut + 1) || null)
}
watch(
  [() => keyOf(sel.value), () => (ws.settings === 'environments' ? ws.settingsPage : undefined)],
  ([k, p], [k0, p0]) => {
    if (p === undefined) return
    if (p0 === undefined) {
      if (p) go(p)
      else if (k) ws.settingsPage = k
      return
    }
    if (k !== k0) {
      if (p !== (k || null)) ws.settingsPage = k || null
      return
    }
    if (p !== p0) go(p)
  },
  { immediate: true },
)

function up() {
  const s = sel.value
  if (!s) return
  if (s.instance && !single.value) envs.select(s.hostId)
  else envs.home()
}

/** Alt+Left goes up a level, like Back in a browser. */
function onKey(e: KeyboardEvent) {
  if (!props.active || !sel.value || e.defaultPrevented) return
  if (!(e.altKey && e.key === 'ArrowLeft') || e.ctrlKey || e.metaKey || e.shiftKey) return
  if ((e.target as HTMLElement | null)?.closest?.('.xterm, input, textarea, [contenteditable]')) return
  e.preventDefault()
  up()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

/**
 * After moving between pages: start at the top, and put keyboard focus on the
 * new page's title, or, going back up, on the row of the page just left.
 */
watch(sel, async (now, before) => {
  if (!props.active) return
  const deeper = !!now && (!before || (!!now.instance && !before.instance))
  await nextTick()
  const el = root.value
  if (!el) return
  el.closest('.settings__scroll')?.scrollTo({ top: 0 })
  const row = !deeper && before ? el.querySelector<HTMLElement>(`[data-row="${CSS.escape(keyOf(before))}"]`) : null
  const back = row?.querySelector<HTMLElement>('button') ?? row
  const target = back ?? el.querySelector<HTMLElement>('[data-page-title]')
  // Only when focus was in the section: a page changed by a dialog or the palette leaves focus alone.
  if (target && (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement))) {
    target.focus({ preventScroll: !back })
  }
})
</script>

<template>
  <div ref="root" class="envs">
    <KeepAlive :max="12">
      <EnvInstancePage
        v-if="sel?.instance"
        :key="`i:${instanceKey(sel.hostId, sel.instance)}`"
        :host-id="sel.hostId"
        :name="sel.instance"
      />
      <EnvServerPage v-else-if="sel" :key="`s:${sel.hostId}`" :host-id="sel.hostId" />
      <EnvHome v-else key="home" />
    </KeepAlive>

    <EnvHostDialog />
    <EnvCreateDialog />
    <EnvJoinDialog />
    <EnvMachineDialog />
    <EnvMachineLoreDialog />
  </div>
</template>

<style scoped>
.envs { display: grid; }
/* A page's title takes keyboard focus after moving between pages; it is not a control. */
.envs :deep([data-page-title]:focus) { outline: none; }
</style>
