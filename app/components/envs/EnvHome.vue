<script setup lang="ts">
import { ChevronRight, Plus, Server } from 'lucide-vue-next'
import { accessWord, isGuest } from '~/composables/envAccess'
import { type EnvAt, readTools } from '~/composables/envActions'
import { envState } from '~/composables/envProjects'
import { hostState, instanceKey, shareDay, shareExpired, singleOf, useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import type { EnvHost } from '~/types/ipc'
import { SURFACE } from '~/utils/surface'
import { useNow } from '~/utils/time'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import EnvRow from './EnvRow.vue'

/**
 * The first page of Settings > Environments: the user's machines, each server with its environments on its tree line and a
 * single machine as the one environment it is, then what others let this person use on a server, then what others shared. Every environment says one thing: how it stands.
 */
const props = defineProps<{ active: boolean }>()

const { t } = useI18n()
const envs = useEnvironments()
const jobs = useEnvJobs()
const now = useNow()

const adds = computed(() => SURFACE.adds())
const own = computed(() => envs.hosts.filter(h => !h.direct && !isGuest(h)))
const given = computed(() => envs.hosts.filter(isGuest))
const joined = computed(() => envs.joined.filter(h => !isGuest(h)))
const lists = computed(() => [
  { key: 'own', title: t('envs.home.machines'), hosts: own.value },
  { key: 'given', title: t('envs.access.given'), hosts: given.value },
].filter(l => l.hosts.length))
/** Who else has one, where that is known and there is someone. */
const who = (h: EnvHost) => (h.access?.owner || h.access?.people.length ? accessWord(h.access) : null)
/** Its environments, with those still being created that it does not list yet. */
const kids = (h: EnvHost): EnvAt[] => {
  const listed = (envs.instances[h.id] ?? []).map(i => i.name)
  const coming = jobs.jobs.filter(j => j.kind === 'create' && j.place.startsWith(`${h.id}/`)).map(j => j.place.slice(h.id.length + 1)).filter(n => !listed.includes(n))
  return [...listed, ...coming].map(instance => ({ hostId: h.id, instance }))
}
const ready = (id: string) => envs.probes[id]?.ok === true
/** A server says how it stands only when that is not "ready": its environments show that. */
const serverWord = (h: EnvHost) => {
  const s = hostState(envs.probes[h.id], !!envs.probing[h.id])
  if (jobs.running(h.id, 'setup')) return { tone: 'busy' as const, label: t('envs.next.settingUpWord') }
  if (s.tone === 'ready') return envs.errors[h.id] ? { tone: 'bad' as const, label: t('envs.home.listFailed') } : null
  if (s.tone === 'setup') return { tone: 'warn' as const, label: t('envs.home.needsIncus') }
  return { tone: s.tone === 'bad' ? 'bad' as const : s.tone === 'checking' ? 'busy' as const : 'idle' as const, label: s.label }
}
const sshLine = (h: EnvHost) => (h.port ? `${h.ssh}:${h.port}` : h.ssh)
const shareLine = (h: EnvHost) => {
  const by = t('envs.kit.sharedBy', { name: h.direct!.sharedFrom.split('/')[0]! })
  const at = h.direct!.expiresAt
  return at && !shareExpired(at, now.value) ? `${by}, ${t('envs.home.until', { day: shareDay(at, now.value) })}` : by
}
const create = (hostId: string) => { envs.dialog = { kind: 'create', hostId } }
const addMachine = () => { envs.dialog = { kind: 'machine' } }

/* What is signed in where is read once, one environment after the other, so their states are true without opening each. */
let reading = false
async function readAll() {
  if (reading || !props.active) return
  reading = true
  try {
    for (;;) {
      const next = envs.hosts
        .flatMap(h => (envs.instances[h.id] ?? []).map(i => ({ hostId: h.id, instance: i.name })))
        .find((at) => {
          const key = instanceKey(at.hostId, at.instance)
          return !tried.has(key) && envState(at.hostId, at.instance).tone === 'ready' && !envs.components[key] && !envs.loadingComponents[key]
        })
      if (!next || !props.active) return
      tried.add(instanceKey(next.hostId, next.instance))
      await readTools(next)
    }
  } finally {
    reading = false
  }
}
watch(() => [props.active, envs.instances, envs.probes], () => void readAll(), { deep: true, immediate: true })
</script>

<script lang="ts">
/** Environments whose tools were read for the list, once per session. */
const tried = new Set<string>()
</script>

<template>
  <SettingsSection :title="t('envs.common.title')" :description="t('envs.home.description')">
    <template #title><span data-page-title tabindex="-1">{{ t('envs.common.title') }}</span></template>
    <template v-if="adds" #actions>
      <UiButton @click="envs.openJoin()">{{ t('envs.home.join') }}</UiButton>
      <UiButton variant="primary" @click="addMachine">{{ t('envs.home.addMachine') }}</UiButton>
    </template>

    <SettingsGroup v-if="!envs.loaded" :title="t('envs.home.machines')" aria-busy="true" :aria-label="t('envs.home.loadingServers')">
      <div v-for="n in 2" :key="n" class="m-it" aria-hidden="true"><i class="eh__bone" /><i class="eh__bone" /></div>
    </SettingsGroup>

    <template v-else-if="lists.length">
      <SettingsGroup v-for="l in lists" :key="l.key" :title="l.title">
        <template v-for="h in l.hosts" :key="h.id">
          <EnvRow v-if="singleOf(h)" :at="{ hostId: h.id, instance: singleOf(h)! }" :detail="who(h) ?? undefined" />
          <div v-else class="mach">
            <button type="button" class="m-it is-go" :data-row="h.id" @click="envs.select(h.id)">
              <Server aria-hidden="true" />
              <span class="m-cut">{{ h.name }}</span>
              <span class="m-it__d m-cut">{{ [sshLine(h), who(h)].filter(Boolean).join(' · ') }}</span>
              <span class="m-it__e">
                <UiStatus v-if="serverWord(h)" :tone="serverWord(h)!.tone">{{ serverWord(h)!.label }}</UiStatus>
                <ChevronRight aria-hidden="true" />
              </span>
            </button>
            <template v-if="ready(h.id)">
              <EnvRow v-for="(at, i) in kids(h)" :key="at.instance" :at="at" kid :first="i === 0" />
              <button type="button" class="m-it is-kid is-go" :style="{ '--d': 1 }" aria-haspopup="dialog" @click="create(h.id)">
                <UiTreeLines last :first="!kids(h).length" />
                <Plus aria-hidden="true" /><span class="eh__new">{{ t('envs.home.new') }}</span>
              </button>
            </template>
          </div>
        </template>
      </SettingsGroup>
    </template>
    <SettingsGroup v-else :title="t('envs.home.machines')">
      <div class="eh__empty">
        <template v-if="adds">
          <p>{{ t('envs.home.empty') }}</p>
          <p>{{ t('envs.home.emptyNeeds') }}</p>
        </template>
        <p v-else>{{ t('envs.access.nothing') }}</p>
      </div>
    </SettingsGroup>

    <SettingsGroup v-if="joined.length" :title="t('envs.common.sharedWithYou')">
      <EnvRow v-for="h in joined" :key="h.id" :at="{ hostId: h.id, instance: h.direct!.instance }" :detail="shareLine(h)" />
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
/* A server and its environments are one: a little air before the next. */
.mach { padding-bottom: 8px; }
.eh__new { grid-column: 2 / 4; color: var(--fg-muted); white-space: nowrap; }
.eh__empty { display: grid; gap: 4px; padding: 12px 24px; }
.eh__empty p { max-width: 64ch; margin: 0; color: var(--fg-muted); text-wrap: pretty; }
.eh__empty p + p { color: var(--fg-subtle); }
.eh__bone { width: 96px; height: 8px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.eh__bone:first-child { width: 16px; }
</style>
