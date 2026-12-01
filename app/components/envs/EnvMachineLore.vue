<script setup lang="ts">
import { Check, CircleCheck, CircleDashed, Copy, Download, Ellipsis, LockKeyhole, RotateCw, Settings2, Trash2 } from 'lucide-vue-next'
import type { LoreMachineAction } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { instanceKey, machineProblem, useEnvironments } from '~/stores/environments'
import { useLore } from '~/stores/lore'
import { useWorkspace } from '~/stores/workspace'
import EnvTerminal from './EnvTerminal.vue'

/**
 * A single machine's Lore server, on the machine's page: how it runs and where it listens (as Mango set it
 * up there), its sign-in and its entry in Settings > Version control system > Lore. Updating, restarting and removing it run in a
 * terminal here; setting it up or changing it is the Lore server dialog. Removing keeps its data.
 */
const props = defineProps<{ hostId: string; instance: string; running: boolean; jobBusy: boolean }>()

const { t } = useI18n()
const envs = useEnvironments()
const lore = useLore()
const ws = useWorkspace()

const host = computed(() => envs.host(props.hostId))
const setup = computed(() => host.value?.machine?.lore ?? null)
const component = computed(() => envs.components[instanceKey(props.hostId, props.instance)]?.find(c => c.id === 'lore-server') ?? null)
const entry = computed(() => (lore.servers ?? []).find(s => s.origin?.hostId === props.hostId && s.origin.instance === props.instance) ?? null)
const asAdmin = computed(() => machineProblem(envs.probes[props.hostId]) === 'setup')

onMounted(() => { if (!lore.servers) void lore.loadServers() })

const runsAs = computed(() => {
  const r = setup.value?.runtime
  return r === 'docker' ? t('envs.machine.loreDocker') : r === 'service' ? t('envs.machine.loreService') : t('envs.machine.loreAuto')
})
const listens = computed(() => (setup.value ? `${setup.value.address}:${setup.value.listenPort}` : ''))

const copied = ref<string | null>(null)
async function copy(text: string) {
  await navigator.clipboard.writeText(text).catch(() => {})
  copied.value = text
  setTimeout(() => { if (copied.value === text) copied.value = null }, 1500)
}

function change() {
  envs.dialog = { kind: 'machine-lore', hostId: props.hostId }
}

/* ---------- update, restart, remove: in a terminal here ---------- */

interface Job { action: LoreMachineAction; id: number }
const job = ref<Job | null>(null)
const jobRunning = ref(false)
const jobEl = ref<HTMLElement | null>(null)
let seq = 0
const confirmRemove = ref(false)
const error = ref<string | null>(null)

async function run(action: LoreMachineAction) {
  if (!setup.value || jobRunning.value) return
  confirmRemove.value = false
  error.value = null
  job.value = { action, id: ++seq }
  jobRunning.value = true
  await nextTick()
  jobEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

const start = (cols: number, rows: number) =>
  envs.machineLore(props.hostId, setup.value!, job.value!.action, cols, rows, { admin: asAdmin.value })

async function onExit(code: number | null) {
  jobRunning.value = false
  const j = job.value
  if (code !== 0 || !j) return
  if (j.action === 'remove') {
    // Gone from the machine: nothing is left for the entry to point at.
    try {
      await envs.saveMachineLore(props.hostId, null)
      if (entry.value) await lore.remove(entry.value.id)
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    }
  } else if (entry.value) {
    void lore.check(entry.value.url)
  }
  void envs.refreshComponents(props.hostId, props.instance)
}

function closeJob() {
  job.value = null
  jobRunning.value = false
}

const titles = computed(() => {
  const name = host.value?.name ?? ''
  const a = job.value?.action ?? 'setup'
  const key = a === 'restart' || a === 'remove' ? a : 'setup'
  return {
    running: t(`lore.machine.jobRunning.${key}`, { host: name }),
    done: t(`lore.machine.jobDone.${key}`, { host: name }),
    failed: t(`lore.machine.jobFailed.${key}`),
  }
})

const moreItems = computed<MenuItem[]>(() => [
  { label: t('lore.machine.update'), icon: Download, disabled: !props.running || jobRunning.value || props.jobBusy, onSelect: () => run('setup') },
  { label: t('lore.machine.restart'), icon: RotateCw, disabled: !props.running || jobRunning.value || props.jobBusy, onSelect: () => run('restart') },
  {
    label: t('lore.machine.remove'),
    icon: Trash2,
    danger: true,
    divider: true,
    disabled: jobRunning.value || props.jobBusy,
    onSelect: () => { confirmRemove.value = true; job.value = null },
  },
])
</script>

<template>
  <section class="mlo" aria-labelledby="mlo-title">
    <header class="mlo__head">
      <h3 id="mlo-title" class="mlo__h3">{{ t('envs.lore.title') }}</h3>
      <span class="mlo__actions">
        <UiButton size="sm" :disabled="jobRunning || jobBusy" @click="change"><Settings2 />{{ setup ? t('lore.machine.change') : t('envs.machine.loreSetUpShort') }}</UiButton>
        <UiMenu v-if="setup" :items="moreItems" placement="bottom-end" :width="220" :label="t('envs.machine.loreMore')">
          <template #default="{ toggle, open }">
            <UiIconButton size="sm" :label="t('envs.machine.loreMore')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
              <Ellipsis />
            </UiIconButton>
          </template>
        </UiMenu>
      </span>
    </header>

    <p v-if="!setup" class="mlo__desc">{{ t('envs.machine.loreUnknown') }}</p>
    <template v-else>
      <p class="mlo__state" role="status">
        <template v-if="component?.running">
          <CircleCheck class="mlo__icon mlo__icon--ok" aria-hidden="true" />
          <span class="mlo__word mlo__word--ok">{{ t('envs.lore.running') }}</span>
        </template>
        <template v-else-if="component">
          <CircleDashed class="mlo__icon mlo__icon--wait" aria-hidden="true" />
          <span class="mlo__word mlo__word--wait">{{ component.installed ? t('envs.lore.stopped') : t('envs.lore.notInstalled') }}</span>
        </template>
        <span v-if="component" aria-hidden="true">·</span>
        <span>{{ runsAs }}</span>
        <span aria-hidden="true">·</span>
        <span v-if="setup.auth" class="mlo__lock"><LockKeyhole aria-hidden="true" />{{ t('lore.signIn.on') }}</span>
        <span v-else>{{ t('envs.lore.noSignIn') }}</span>
      </p>

      <dl class="mlo__rows">
        <div class="mlo__row">
          <dt>{{ t('lore.machine.listens') }}</dt>
          <dd><code class="mlo__mono selectable">{{ listens }}</code></dd>
        </div>
        <div class="mlo__row">
          <dt>{{ t('lore.machine.clientUrl') }}</dt>
          <dd>
            <span v-if="entry" class="mlo__url">
              <code class="mlo__mono selectable">{{ entry.url }}</code>
              <UiIconButton :label="t('envs.lore.copy', { what: entry.url })" size="sm" @click="copy(entry.url)">
                <Check v-if="copied === entry.url" /><Copy v-else />
              </UiIconButton>
            </span>
            <span v-else class="mlo__sub">{{ t('envs.machine.loreNoEntry') }}</span>
            <button type="button" class="mlo__link" @click="ws.openVcs('lore')">{{ t('envs.machine.loreInSettings') }}</button>
          </dd>
        </div>
        <div v-if="setup.auth" class="mlo__row">
          <dt>{{ t('lore.signIn.title') }}</dt>
          <dd>
            <span class="mlo__sub mlo__sub--strong selectable">{{ setup.auth.domain }}</span>
            <span class="mlo__sub">{{ t('envs.machine.loreUsersHint') }}</span>
          </dd>
        </div>
      </dl>
    </template>

    <div v-if="confirmRemove" class="mlo__confirm" role="group" :aria-label="t('lore.machine.remove')">
      <p class="mlo__confirm-text">{{ t('lore.machine.removeConfirm', { host: host?.name ?? '' }) }}</p>
      <span class="mlo__confirm-actions">
        <UiButton size="sm" variant="ghost" @click="confirmRemove = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton size="sm" variant="danger" @click="run('remove')">{{ t('lore.machine.removeAction') }}</UiButton>
      </span>
    </div>
    <p v-if="error" class="mlo__error selectable" role="alert">{{ error }}</p>

    <div v-if="job" ref="jobEl" class="mlo__job">
      <EnvTerminal
        :key="job.id"
        :start="start"
        :title="titles.running"
        :done-title="titles.done"
        :failed-title="titles.failed"
        :label="t('lore.machine.terminal', { host: host?.name ?? '' })"
        :rows="12"
        @exit="onExit"
        @close="closeJob"
      >
        <template v-if="asAdmin" #hint>{{ host?.machine?.password ? t('lore.machine.runHintPassword') : t('lore.machine.runHint') }}</template>
      </EnvTerminal>
    </div>
  </section>
</template>

<style scoped>
.mlo { display: grid; gap: var(--space-2); margin-top: var(--space-3); }
.mlo__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); }
.mlo__h3 { margin: 0; font-size: var(--text-lg); font-weight: 620; letter-spacing: -0.01em; }
.mlo__actions { display: inline-flex; align-items: center; gap: var(--space-1); }
.mlo__desc { margin: 0; max-width: 70ch; font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }
.mlo__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); text-wrap: pretty; }

.mlo__state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px var(--space-2);
  margin: 0;
  font-size: var(--text-sm);
  color: var(--fg-muted);
}
.mlo__icon { width: 15px; height: 15px; flex: none; }
.mlo__icon--ok { color: var(--ripe-done); }
.mlo__icon--wait { color: var(--ripe-waiting); }
.mlo__word { font-weight: 560; }
.mlo__word--ok { color: var(--ripe-done-fg); }
.mlo__word--wait { color: var(--ripe-waiting-fg); }
.mlo__lock { display: inline-flex; align-items: center; gap: 4px; color: var(--ripe-done-fg); }
.mlo__lock svg { width: 13px; height: 13px; }

.mlo__rows { display: grid; margin: var(--space-1) 0 0; }
.mlo__row {
  display: grid;
  grid-template-columns: minmax(140px, 220px) minmax(0, 1fr);
  gap: var(--space-4);
  padding: var(--space-2) 0;
  border-top: 1px solid var(--line-soft);
}
.mlo__row:last-child { border-bottom: 1px solid var(--line-soft); }
.mlo__row dt { padding-top: 5px; font-size: var(--text-sm); color: var(--fg-muted); }
.mlo__row dd { display: grid; justify-items: start; gap: 4px; min-width: 0; margin: 0; }
.mlo__url { display: inline-flex; align-items: center; gap: var(--space-1); max-width: 100%; min-width: 0; }
.mlo__mono {
  min-width: 0;
  padding: 3px var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--fg);
  background: var(--bg-inset);
  border-radius: var(--radius-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mlo__sub { font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }
.mlo__sub--strong { color: var(--fg-muted); }
.mlo__link {
  font-size: var(--text-xs);
  font-weight: 560;
  color: var(--accent-ink);
  border-radius: var(--radius-xs);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 2px;
  transition: text-decoration-color var(--dur-fast) var(--ease-out);
}
.mlo__link:hover { text-decoration-color: currentColor; }

.mlo__confirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-3);
  background: var(--bg-raised);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-md);
}
.mlo__confirm-text { margin: 0; max-width: 60ch; font-size: var(--text-sm); color: var(--fg); text-wrap: pretty; }
.mlo__confirm-actions { display: inline-flex; gap: var(--space-1); }
.mlo__job { margin-top: var(--space-1); }
</style>
