<script setup lang="ts">
import { Copy, Ellipsis, Laptop, Layers, Plus, X } from 'lucide-vue-next'
import type { EnvComponentId } from '~/types/ipc'
import { type EnvAt, placeOf, power, readTools, setupMachine, signInAll } from '~/composables/envActions'
import { type EnvDialogKind, envMenu } from '~/composables/envMenu'
import { envNext, envWord, isAgentTool, stepOf, toolRows, toolsToAdd } from '~/composables/envView'
import { machineProblem, shareDay, shareExpired, useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import { useWorkspace } from '~/stores/workspace'
import { copyText } from '~/utils/clipboard'
import EnvDialogs from '~/components/envs/EnvDialogs.vue'
import EnvLog from '~/components/envs/EnvLog.vue'
import EnvToolRow from '~/components/envs/EnvToolRow.vue'

/**
 * The Environment tool window: where the active project runs. On this computer, its folder and a terminal there. In an
 * environment, the same rows as on its page in Settings, smaller: what is next, its agents and tools, and what is known
 * about it. Read when the window opens (at most once a minute), never polled; jobs run in stores/envJobs.ts, so they are
 * the same ones as on the page and go on when the window closes.
 */
const { t } = useI18n()
const ws = useWorkspace()
const envs = useEnvironments()
const jobs = useEnvJobs()

const path = computed(() => ws.activeProjectPath)
const place = computed(() => remotePlace(path.value))
const at = computed<EnvAt | null>(() => (place.value ? { hostId: place.value.hostId, instance: place.value.instance } : null))
const key = computed(() => (at.value ? placeOf(at.value) : ''))
const host = computed(() => (at.value ? envs.host(at.value.hostId) : null))
const direct = computed(() => host.value?.direct ?? null)
const machine = computed(() => host.value?.machine ?? null)
const inst = computed(() => (at.value ? envs.instance(at.value.hostId, at.value.instance) : null))
const state = computed(() => (at.value ? envState(at.value.hostId, at.value.instance) : null))
const running = computed(() => state.value?.tone === 'ready')
const busy = computed(() => !!envs.busy[key.value])

const tildify = (p: string) => p.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, '~')
const folder = computed(() => tildify(place.value ? place.value.dir : path.value ?? ''))
/** What copying the folder gives: the path where it is, without Mango's own address of the environment. */
const fullFolder = computed(() => (place.value ? place.value.dir : path.value ?? ''))

/* ---------- catching up: when the window opens, and when the project changes ---------- */

async function catchUp(p: string | null) {
  const pl = remotePlace(p)
  if (!pl) return
  await refreshPlace(p)
  const k = placeOf(pl)
  const h = envs.host(pl.hostId)
  if (!h?.direct && envState(pl.hostId, pl.instance).tone === 'ready' && !envs.shares[k]) await envs.refreshShares(pl.hostId, pl.instance)
}
/** Its tools, once: the page in Settings may have read them already. */
watch(running, (up) => { if (up && at.value && !envs.components[key.value] && !envs.loadingComponents[key.value]) void readTools(at.value) })

/* ---------- what is in it, and what is next ---------- */

const rows = computed(() => (at.value ? toolRows(at.value) : []))
const agents = computed(() => rows.value.filter(r => isAgentTool(r.id)))
const tools = computed(() => rows.value.filter(r => !isAgentTool(r.id)))
const more = computed(() => at.value && running.value && envs.components[key.value] ? toolsToAdd(at.value, rows.value).length > 0 : false)
const word = computed(() => (at.value ? envWord(at.value) : null))
const setup = computed(() => jobs.job(key.value, 'setup'))
const next = computed(() => {
  const n = at.value ? envNext(at.value, rows.value) : null
  return n && (running.value || ('job' in n && n.job.slot === 'setup')) ? n : null
})
const stopped = computed(() => !direct.value && !machine.value && state.value?.tone === 'off' && !busy.value)
const notSetUp = computed(() => !!machine.value && machineProblem(envs.probes[at.value?.hostId ?? '']) === 'setup')
const signLabel = computed(() => {
  const n = next.value?.kind === 'sign' ? next.value.tools.length : 0
  return n === 1 ? t('common.actions.signIn') : n === 2 ? t('envs.next.signBoth') : t('envs.next.signAll', { n })
})
/** "Installing Docker, 2 of 5" while its setup runs. */
const step = computed(() => {
  if (next.value?.kind !== 'setup') return ''
  const s = stepOf(next.value.job)
  if (!s.name) return t('envs.next.preparing', { name: place.value?.label ?? '' })
  return `${t(next.value.job.kind === 'update' ? 'envs.next.updating' : 'envs.next.installing', { name: s.name })} ${t('envs.next.of', { n: s.n, of: s.of })}`
})

const open = ref<EnvComponentId | null>(null)
const log = ref(false)
const asks = computed(() => next.value?.kind === 'password' || next.value?.kind === 'answer')
const dialogs = ref<{ show: (k: EnvDialogKind) => void } | null>(null)
const page = (intent?: 'open-desktop') => { if (at.value) envs.openInstance(at.value.hostId, at.value.instance, intent) }
const menu = computed(() => (at.value
  ? envMenu(at.value, { page: () => page(), dialog: k => dialogs.value?.show(k), desktop: () => page('open-desktop'), log: setup.value ? () => { log.value = !log.value } : undefined })
  : []))

/* ---------- details ---------- */

const spaced = (v: string | null | undefined) => v?.replace(/([0-9])([A-Za-z])/, '$1 $2').replace('GiB', 'GB') ?? null
const size = computed(() => [inst.value?.cpus ? t('envs.server.cpuCount', inst.value.cpus) : null, spaced(inst.value?.memory)].filter(Boolean).join(', '))
const on = computed(() => (direct.value ? t('envs.kit.sharedBy', { name: direct.value.sharedFrom.split('/')[0]! }) : machine.value ? host.value?.ssh ?? '' : host.value ? t('envs.kit.onHost', { host: host.value.name }) : ''))
const people = computed(() => {
  const list = envs.shares[key.value]
  if (direct.value || !list) return null
  const now = list.filter(s => !shareExpired(s.expiresAt))
  return !now.length ? t('envs.tool.onlyYou') : now.length === 1 ? t('envs.tool.youAnd', { name: now[0]!.label }) : t('envs.tool.youAndOthers', now.length)
})

watch(path, (p) => {
  open.value = null
  log.value = false
  void catchUp(p)
}, { immediate: true })

/** Local project: open a folder in an environment instead (the Where flow). */
function openInEnv() {
  if (envs.hosts.length) ws.dialog = 'open-env'
  else envs.openView()
}
</script>

<template>
  <section class="m-tool" :aria-label="t('envs.tool.title')">
    <div v-if="path" class="m-tool__b">
      <!-- this computer -->
      <template v-if="!at || !place">
        <div class="m-row is-two">
          <Laptop aria-hidden="true" />
          <div class="m-row__m"><span class="m-row__t">{{ t('envs.place.thisComputer') }}</span><span class="m-row__s">{{ t('envs.tool.runsHere') }}</span></div>
        </div>
        <div class="te__in"><UiButton @click="ws.newTerminal(path)">{{ t('envs.tool.openTerminal') }}</UiButton></div>
        <div class="te__in te__gap">
          <p>{{ t('envs.tool.about') }}</p>
          <UiButton @click="openInEnv">{{ envs.hosts.length ? t('envs.tool.openInEnv') : t('envs.tool.setUpEnv') }}</UiButton>
        </div>
        <div class="m-head te__gap"><h3>{{ t('envs.kit.details') }}</h3></div>
        <div class="m-kv te__folder"><span>{{ t('envs.tool.folder') }}</span><UiIconButton size="sm" :label="t('envs.tool.copyPath')" @click="copyText(fullFolder)"><Copy /></UiIconButton><span class="m-cut" :title="path">{{ folder }}</span></div>
      </template>

      <!-- an environment -->
      <template v-else>
        <div class="m-row is-two">
          <Layers aria-hidden="true" />
          <div class="m-row__m">
            <span class="m-row__t"><span class="m-cut">{{ place.label }}</span></span>
            <span class="m-row__s"><span v-if="word" :class="`is-${word.tone}`">{{ word.label }}</span>{{ on ? ` · ${on}` : '' }}</span>
          </div>
          <span class="m-row__e">
            <UiMenu :items="menu" placement="bottom-end" :width="240" :label="t('envs.instance.moreActions')">
              <template #default="{ toggle, open: up }">
                <UiIconButton class="te__more" size="sm" :label="t('envs.instance.moreActions')" :active="up" aria-haspopup="menu" :aria-expanded="up" @click="toggle"><Ellipsis /></UiIconButton>
              </template>
            </UiMenu>
          </span>
        </div>

        <!-- what is next -->
        <div v-if="next?.kind === 'sign'" class="te__in">
          <p>{{ t('envs.next.sign', { names: next.names }) }}</p>
          <UiButton variant="primary" block @click="signInAll(at, next.tools)">{{ signLabel }}</UiButton>
        </div>
        <div v-else-if="next?.kind === 'failed'" class="te__in">
          <p>{{ next.name ? t('envs.next.failed', { name: next.name }) : t('envs.next.setupFailed') }}</p>
          <div class="m-acts">
            <UiButton variant="primary" @click="jobs.retry(next.job.id)">{{ t('common.actions.retry') }}</UiButton>
            <UiButton variant="ghost" @click="jobs.dismiss(next.job.id)">{{ t('envs.instance.dismiss') }}</UiButton>
          </div>
        </div>
        <div v-else-if="next && next.kind !== 'signing'" class="te__in">
          <p role="status">{{ asks ? (next.kind === 'password' ? t('envs.next.password') : t('envs.next.answer', { name: stepOf(next.job).name ?? place.label })) : step }}</p>
          <div class="m-acts"><UiButton @click="jobs.stop(next.job.id)">{{ t('envs.common.stop') }}</UiButton></div>
        </div>
        <div v-else-if="stopped" class="te__in">
          <p>{{ state?.status === 'frozen' ? t('envs.tool.frozen', { name: place.label }) : t('envs.next.stopped') }}</p>
          <UiButton variant="primary" block :disabled="!inst" @click="power(at, 'start')">{{ t('envs.instance.start') }}</UiButton>
        </div>
        <div v-else-if="notSetUp" class="te__in">
          <p>{{ t('envs.machine.notSetUp', { name: place.label }) }}</p>
          <UiButton variant="primary" block @click="setupMachine(at.hostId)">{{ t('envs.machine.setUpAction') }}</UiButton>
        </div>
        <div v-else-if="state?.tone === 'bad'" class="te__in">
          <p>{{ t('envs.tool.bad', { state: state.label }) }}</p>
          <UiButton @click="page()">{{ t('envs.tool.seeSettings') }}</UiButton>
        </div>
        <EnvLog v-if="(asks || log) && setup" class="te__log" :job="setup" :rows="10" :ask="asks" />
        <div v-if="envs.notes[key]" class="te__in te__note" role="status">
          <span class="m-grow selectable">{{ envs.notes[key] }}</span>
          <UiIconButton size="sm" :label="t('envs.instance.dismiss')" @click="delete envs.notes[key]"><X /></UiIconButton>
        </div>

        <section v-if="agents.length" class="te__gap">
          <div class="m-head"><h3>{{ t('envs.kit.agents') }}</h3></div>
          <EnvToolRow v-for="r in agents" :key="r.id" small :at="at" :row="r" :open="open === r.id" @toggle="open = open === r.id ? null : r.id" />
        </section>
        <section v-if="tools.length || more" class="te__gap">
          <div class="m-head"><h3>{{ t('envs.kit.tools') }}</h3></div>
          <EnvToolRow
            v-for="r in tools"
            :key="r.id"
            small
            :at="at"
            :row="r"
            :open="open === r.id"
            @toggle="open = open === r.id ? null : r.id"
            @unity="dialogs?.show('unity')"
            @desktop="page('open-desktop')"
          />
          <button v-if="more" type="button" class="m-row m-row--end0" aria-haspopup="dialog" @click="dialogs?.show('tools')"><Plus aria-hidden="true" /><span>{{ t('envs.kit.add') }}</span></button>
        </section>
        <p v-if="envs.componentErrors[key]" class="m-note te__bad selectable" role="alert">{{ t('envs.instance.componentsFailed') }} {{ envs.componentErrors[key] }}</p>
        <p v-else-if="running && !rows.length && envs.loadingComponents[key]" class="m-note te__gap" role="status">{{ t('envs.common.checkingComponents') }}</p>

        <section class="te__gap">
          <div class="m-head"><h3>{{ t('envs.kit.details') }}</h3></div>
          <div class="m-kv te__folder"><span>{{ t('envs.tool.folder') }}</span><UiIconButton size="sm" :label="t('envs.tool.copyPath')" @click="copyText(fullFolder)"><Copy /></UiIconButton><span class="m-cut" :title="place.dir">{{ folder }}</span></div>
          <div v-if="size" class="m-kv"><span>{{ t('envs.instance.size') }}</span><span>{{ size }}</span></div>
          <div v-if="inst?.ipv4.length" class="m-kv"><span>{{ t('envs.lore.address') }}</span><span :title="inst.ipv4.join(', ')">{{ inst.ipv4.join(', ') }}</span></div>
          <div v-if="inst?.tailscaleIp" class="m-kv"><span>Tailscale</span><span>{{ inst.tailscaleIp }}</span></div>
          <div v-if="direct" class="m-kv"><span>{{ t('envs.common.accessEnds') }}</span><span>{{ direct.expiresAt ? shareDay(direct.expiresAt) : t('envs.common.whenRevoked') }}</span></div>
          <div v-if="people" class="m-kv"><span>{{ t('envs.lore.people') }}</span><span>{{ people }}</span></div>
        </section>
        <EnvDialogs :key="key" ref="dialogs" :at="at" />
      </template>
    </div>
    <p v-else class="m-tool__b m-note">{{ t('envs.tool.empty') }}</p>
  </section>
</template>

<style scoped>
.te__gap { margin-top: 12px; }
.is-warn { color: var(--ripe-waiting-fg); }
.is-bad { color: var(--ripe-error-fg); }
.is-busy { color: var(--ripe-running-fg); }
.te__more { margin-right: -6px; }
.te__in { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: 8px; padding: 4px 8px 4px 32px; }
.te__in p { margin: 0; color: var(--fg-muted); text-wrap: pretty; }
.te__note { display: flex; }
.te__log { padding: 4px 8px; }
.te__bad { color: var(--ripe-error-fg); }
.te__folder > .m-cut { color: var(--fg); user-select: text; -webkit-user-select: text; }
/* Copying shows when the row is pointed at, before the value, which keeps the panel's edge. */
.te__folder > .icon-btn { margin: -4px -4px -4px auto; opacity: 0; }
.te__folder:hover > .icon-btn, .te__folder > .icon-btn:focus-visible { opacity: 1; }
</style>
