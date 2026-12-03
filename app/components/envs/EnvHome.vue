<script setup lang="ts">
import { Box, HardDrive, Link2, Plus, Server } from 'lucide-vue-next'
import { directState, hostState, instanceKey, machineProblem, machineState, shareDay, shareExpired, useEnvironments } from '~/stores/environments'
import type { EnvHost } from '~/types/ipc'
import { useNow } from '~/utils/time'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import EnvStatus from './EnvStatus.vue'

/**
 * The first page of Settings > Environments: the user's own machines (Incus servers and single machines,
 * each a row to its page, with its state and, where it needs it, the setup to run), then the environments
 * others shared with the user ("Shared with you"). Adding a machine or joining with a link opens its dialog.
 */
const { t } = useI18n()
const envs = useEnvironments()
const now = useNow()

/** Machines of the user's own (Incus servers and single machines). */
const own = computed(() => envs.servers.length + envs.machines.length)
/** Only joined environments: they lead, and the pitch for a machine of one's own follows. */
const onlyJoined = computed(() => !own.value && envs.joined.length > 0)

const stateOf = (id: string) => {
  const h = envs.host(id)
  if (h?.direct) return directState(h, envs.probes[id], !!envs.probing[id])
  if (h?.machine) return machineState(envs.probes[id], !!envs.probing[id])
  return hostState(envs.probes[id], !!envs.probing[id])
}
/** A ready Incus server says how many environments it holds, once they are listed. */
const serverState = (id: string) => {
  const s = stateOf(id)
  const list = envs.instances[id]
  if (s.tone !== 'ready' || !list || envs.errors[id]) return s
  return { tone: s.tone, label: list.length ? t('envs.home.count', list.length) : t('envs.home.countNone') }
}
const addMachine = () => { envs.dialog = { kind: 'machine' } }
/** "until 23 Nov", "access ended 15 Nov", or nothing for a share with no end. */
const accessLine = (h: EnvHost) => {
  const at = h.direct?.expiresAt
  if (!at) return null
  return shareExpired(at, now.value) ? t('envs.home.accessEnded', { day: shareDay(at, now.value) }) : t('envs.home.until', { day: shareDay(at, now.value) })
}

const sshLine = (h: EnvHost) => (h.port ? `${h.ssh}:${h.port}` : h.ssh)

/** Incus needs setting up and Mango can do it: the button that leads to the server's page, with the setup. */
const setupLabel = (id: string) => {
  const p = envs.probes[id]
  if (stateOf(id).tone !== 'setup' || !p?.canSetup) return null
  return p.incus === 'missing' ? t('envs.common.installIncus') : t('envs.common.setUpIncus')
}

function openSetup(id: string) {
  envs.intents[id] = 'setup-incus'
  envs.select(id)
}

/** A machine Mango can't sign in to as its agent user yet: its page, with the setup running. */
function setUpMachine(id: string) {
  const only = envs.host(id)?.machine?.instance
  if (!only) return
  envs.intents[instanceKey(id, only)] = 'setup-machine'
  envs.select(id)
}
</script>

<template>
  <SettingsSection :title="t('envs.common.title')" :description="t('envs.home.description')">
    <template #title><span data-page-title tabindex="-1">{{ t('envs.common.title') }}</span></template>
    <template v-if="envs.hosts.length" #actions>
      <UiButton variant="ghost" size="sm" @click="envs.openJoin()"><Link2 />{{ t('envs.home.join') }}</UiButton>
      <UiButton v-if="own" size="sm" @click="addMachine"><Plus />{{ t('envs.common.addMachine') }}</UiButton>
    </template>

    <SettingsGroup v-if="!envs.loaded" :title="t('envs.home.machines')" aria-busy="true" :aria-label="t('envs.home.loadingServers')">
      <div v-for="n in 2" :key="n" class="eh__bones" aria-hidden="true">
        <span class="bone bone--icon" /><span class="bone bone--name" />
      </div>
    </SettingsGroup>

    <SettingsGroup v-else-if="own" :title="t('envs.home.machines')">
      <SettingsItem
        v-for="h in envs.servers"
        :key="h.id"
        :data-row="h.id"
        :name="h.name"
        :meta="[sshLine(h), t('envs.home.incusServer'), envs.probes[h.id]?.os]"
        to
        @open="envs.select(h.id)"
      >
        <template #icon><Server /></template>
        <template #meta>
          <span class="eh__mono">{{ sshLine(h) }}</span>
          <span>{{ t('envs.home.incusServer') }}</span>
          <span v-if="envs.probes[h.id]?.os">{{ envs.probes[h.id]?.os }}</span>
        </template>
        <EnvStatus :state="serverState(h.id)" />
        <UiButton v-if="setupLabel(h.id)" size="sm" @click="openSetup(h.id)">{{ setupLabel(h.id) }}</UiButton>
        <template v-if="!setupLabel(h.id) && stateOf(h.id).tone === 'setup'" #below>
          <p class="eh__note">{{ envs.probes[h.id]?.setupNote ?? t('envs.home.notReady') }}</p>
        </template>
      </SettingsItem>

      <!-- single machines: each is its own environment, a row straight to its page -->
      <SettingsItem
        v-for="h in envs.machines"
        :key="h.id"
        :data-row="instanceKey(h.id, h.machine!.instance)"
        :name="h.name"
        :meta="[sshLine(h), t('envs.machine.kind'), envs.probes[h.id]?.os]"
        to
        @open="envs.select(h.id)"
      >
        <template #icon><HardDrive /></template>
        <template #meta>
          <span class="eh__mono">{{ sshLine(h) }}</span>
          <span>{{ t('envs.machine.kind') }}</span>
          <span v-if="envs.probes[h.id]?.os">{{ envs.probes[h.id]?.os }}</span>
        </template>
        <EnvStatus :state="stateOf(h.id)" />
        <UiButton v-if="machineProblem(envs.probes[h.id]) === 'setup'" size="sm" @click="setUpMachine(h.id)">{{ t('envs.machine.setUpAction') }}</UiButton>
      </SettingsItem>
    </SettingsGroup>

    <!-- environments joined from someone's link: no server, no Incus; each is its own page -->
    <SettingsGroup v-if="envs.joined.length" :title="t('envs.common.sharedWithYou')">
      <SettingsItem
        v-for="h in envs.joined"
        :key="h.id"
        :data-row="instanceKey(h.id, h.direct!.instance)"
        :name="h.name"
        :meta="[t('envs.home.from', { name: h.direct!.sharedFrom }), accessLine(h)]"
        to
        @open="envs.select(h.id)"
      >
        <template #icon><Box /></template>
        <template #meta>
          <i18n-t keypath="envs.home.from" tag="span" scope="global">
            <template #name><span class="eh__mono">{{ h.direct!.sharedFrom }}</span></template>
          </i18n-t>
          <span v-if="accessLine(h)" class="tabular" :class="{ 'eh__ended': shareExpired(h.direct!.expiresAt, now) }">{{ accessLine(h) }}</span>
        </template>
        <EnvStatus :state="stateOf(h.id)" />
      </SettingsItem>
    </SettingsGroup>
    <!-- no machines of one's own yet: after what was shared, if anything was -->
    <SettingsGroup v-if="envs.loaded && !own" :title="t('envs.home.machines')">
      <div class="eh__empty">
        <h4 class="eh__empty-title">{{ t('envs.home.emptyTitle') }}</h4>
        <i18n-t keypath="envs.home.emptyText" tag="p" class="eh__empty-text" scope="global">
          <template #ssh><code>ssh</code></template>
        </i18n-t>
        <p class="eh__empty-text eh__empty-text--quiet">{{ t('envs.home.emptyNeeds') }}</p>
        <div class="eh__empty-actions">
          <UiButton :variant="onlyJoined ? 'secondary' : 'primary'" @click="addMachine"><Plus />{{ t('envs.common.addMachine') }}</UiButton>
          <p v-if="!envs.hosts.length" class="eh__empty-join">
            {{ t('envs.home.haveLink') }}
            <button type="button" class="eh__link" @click="envs.openJoin()">{{ t('envs.home.joinShared') }}</button>
          </p>
        </div>
      </div>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.eh__mono { font-family: var(--font-mono); font-size: 11px; }
.eh__ended { color: var(--ripe-waiting-fg); }
.eh__note { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }

/* ---- no machines yet ---- */
.eh__empty { display: grid; justify-items: start; gap: var(--space-2); padding: var(--space-4); }
.eh__empty-title { margin: 0; font-size: var(--text-md); font-weight: 600; color: var(--fg); }
.eh__empty-text { margin: 0; max-width: 64ch; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.eh__empty-text--quiet { color: var(--fg-subtle); }
.eh__empty-text code { font-size: var(--text-xs); color: var(--fg); }
.eh__empty-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-4); margin-top: var(--space-2); }
.eh__empty-join { margin: 0; font-size: var(--text-sm); color: var(--fg-subtle); }
.eh__link {
  color: var(--accent-ink);
  font-weight: 560;
  border-radius: var(--radius-xs);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 2px;
  transition: text-decoration-color var(--dur-fast) var(--ease-out);
}
.eh__link:hover { text-decoration-color: currentColor; }

/* ---- loading ---- */
.eh__bones { display: flex; align-items: center; gap: var(--space-3); min-height: 54px; padding: 0 var(--space-4); }
.bone { height: 12px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.bone--icon { width: 28px; height: 28px; border-radius: var(--radius-sm); }
.bone--name { width: 30%; }
</style>
