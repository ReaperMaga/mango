<script setup lang="ts">
import { Container, Layers } from 'lucide-vue-next'
import type { EnvMachineLook, LoreSignIn } from '~/types/ipc'
import { normalizeLoreServer } from '~/utils/lore'
import { ALL_V4, LORE_PORT, defaultLoreAddress, validListenAddress, validPublishPort } from '~/utils/lorePublish'
import { clientUrl, machineHost } from '~/utils/loreMachine'
import { secureUrl, validDomain } from '~/utils/loreSignIn'
import type { MachineLoreDraft } from '~/utils/machineLore'
import SettingsSegmented from '~/components/settings/SettingsSegmented.vue'
import SettingsSwitch from '~/components/settings/SettingsSwitch.vue'
import LoreSignInFields from '~/components/settings/LoreSignInFields.vue'
import EnvLorePublishFields from './EnvLorePublishFields.vue'

/**
 * A single machine's Lore server, as fields: how it runs (Docker or a service), where it listens, its
 * sign-in, and its entry in Settings > Version control system > Lore. What a look at the machine found (`look`) picks the address
 * and the way it runs until the user does. `ssh` names the machine for the address clients use.
 */
const props = defineProps<{
  ssh: string
  look: EnvMachineLook | null
  touched: boolean
  /** Saved Lore servers, to refuse a second entry for the same address. */
  others: ReadonlyArray<{ id: string; name: string; url: string }>
  /** The entry being changed, when there is one. */
  self: string | null
  /** The sign-in as it runs now (changing a server): whether it already has password users. */
  savedAuth?: LoreSignIn | null
  idPrefix: string
}>()
const draft = defineModel<MachineLoreDraft>('draft', { required: true })

const { t } = useI18n()

const host = computed(() => machineHost(props.ssh))
watch(host, (h) => {
  if (!draft.value.nameEdited) draft.value.name = h ? t('lore.machine.defaultName', { host: h }) : ''
}, { immediate: true })

/* ---------- how it runs: what the look found decides until the user does ---------- */

const dockerOk = (l: EnvMachineLook) => l.docker && l.dockerImage
watch(() => props.look, (l) => {
  if (!l) return
  if (!draft.value.addressTouched) draft.value.address = defaultLoreAddress(l.addresses)
  if (draft.value.runtime === 'auto') draft.value.runtime = l.lore ?? (dockerOk(l) ? 'docker' : 'service')
}, { immediate: true })

const runtimeOptions = computed(() => {
  const l = props.look
  const dockerWhy = !l ? undefined
    : !l.docker ? t('lore.machine.noDocker')
      : !l.dockerImage ? t('lore.machine.dockerArch', { arch: l.arch })
        : undefined
  const serviceWhy = l && !l.systemd ? t('lore.machine.noSystemd') : undefined
  return [
    ...(l ? [] : [{ value: 'auto' as const, label: t('lore.machine.runAuto') }]),
    { value: 'docker' as const, label: t('lore.machine.runDocker'), icon: Container, disabled: !!dockerWhy, title: dockerWhy },
    { value: 'service' as const, label: t('lore.machine.runService'), icon: Layers, disabled: !!serviceWhy, title: serviceWhy },
  ]
})
const runtimeHint = computed(() => {
  if (draft.value.runtime === 'docker') return t('lore.machine.dockerHint')
  if (draft.value.runtime === 'service') return t('lore.machine.serviceHint')
  return t('lore.machine.autoHint')
})

/* ---------- where it listens, and the address clients use ---------- */

const address = computed({
  get: () => draft.value.address,
  set: (v: string) => { draft.value.address = v; draft.value.addressTouched = true },
})
const port = computed({
  get: () => draft.value.port,
  set: (v: string) => { draft.value.port = v },
})

const suggestedUrl = computed(() => {
  const d = draft.value
  if (!host.value || !validListenAddress(d.address) || !validPublishPort(d.port)) return ''
  // With sign-in, clients use the domain its certificate is for.
  if (d.signInOn) return validDomain(d.signIn.domain) ? secureUrl(d.signIn.domain, Number(d.port)) : ''
  return clientUrl({ ssh: props.ssh, address: d.address, listenPort: Number(d.port) })
})
watch(suggestedUrl, (u) => { if (!draft.value.urlEdited) draft.value.url = u }, { immediate: true })

const urlError = computed(() => {
  const d = draft.value
  if (!d.url.trim()) return t('lore.servers.urlMissing')
  const url = normalizeLoreServer(d.url)
  if (!url) return t('lore.servers.urlBad')
  const taken = props.others.find(s => s.url === url && s.id !== props.self)
  return taken ? t('lore.servers.urlTaken', { name: taken.name }) : null
})

/** A public IPv4 address it listens at (for an sslip.io name), when there is one. */
const publicAddress = computed(() => {
  if (draft.value.address.trim() !== ALL_V4) return draft.value.address.trim()
  return props.look?.addresses.find(a => a.kind === 'public')?.address ?? (host.value || null)
})
</script>

<template>
  <div class="mlf">
    <fieldset class="mlf__section">
      <legend class="mlf__label">{{ t('lore.machine.runs') }}</legend>
      <SettingsSegmented v-model="draft.runtime" :options="runtimeOptions" :label="t('lore.machine.runs')" :describedby="`${idPrefix}-run-hint`" />
      <p :id="`${idPrefix}-run-hint`" class="mlf__hint">{{ runtimeHint }}</p>
    </fieldset>

    <fieldset class="mlf__section">
      <legend class="mlf__label">{{ t('lore.machine.listens') }}</legend>
      <EnvLorePublishFields
        v-model:address="address"
        v-model:port="port"
        :id-prefix="`${idPrefix}-listen`"
        :addresses="look?.addresses ?? []"
        :note="look ? null : t('lore.machine.noAddresses')"
        :touched="touched"
      />
      <p class="mlf__hint">{{ t('lore.machine.listensHint', { port: draft.port || LORE_PORT }) }}</p>
    </fieldset>

    <fieldset class="mlf__section">
      <legend class="mlf__label">{{ t('lore.signIn.title') }}</legend>
      <div class="mlf__switch">
        <span class="mlf__switch-text">
          <span :id="`${idPrefix}-signin-label`" class="mlf__switch-label">{{ t('lore.signIn.require') }}</span>
          <span class="mlf__hint">{{ t('lore.signIn.requireHint') }}</span>
        </span>
        <SettingsSwitch v-model="draft.signInOn" :labelledby="`${idPrefix}-signin-label`" />
      </div>
      <LoreSignInFields
        v-if="draft.signInOn"
        v-model="draft.signIn"
        :id-prefix="`${idPrefix}-auth`"
        :touched="touched"
        :address="publicAddress"
        :first-user="!savedAuth?.passwords"
      />
      <p v-if="draft.signInOn" class="mlf__hint">{{ draft.runtime === 'docker' ? t('lore.machine.signInDocker') : t('lore.machine.signInService') }}</p>
      <p v-else-if="savedAuth" class="mlf__hint">{{ t('lore.machine.signInOff') }}</p>
    </fieldset>

    <fieldset class="mlf__section">
      <legend class="mlf__label">{{ t('lore.machine.entry') }}</legend>
      <div class="mlf__row">
        <UiField :label="t('lore.servers.name')" :for="`${idPrefix}-name`">
          <input :id="`${idPrefix}-name`" v-model="draft.name" class="input" type="text" autocomplete="off" spellcheck="false" @input="draft.nameEdited = true">
        </UiField>
        <UiField :label="t('lore.machine.clientUrl')" :for="`${idPrefix}-url`" :error="touched ? urlError : null">
          <input :id="`${idPrefix}-url`" v-model="draft.url" class="input mlf__mono" type="text" placeholder="lore://build.example.com" autocomplete="off" spellcheck="false" @input="draft.urlEdited = true">
        </UiField>
      </div>
      <p class="mlf__hint">{{ t('lore.machine.clientUrlHint') }}</p>
    </fieldset>
  </div>
</template>

<style scoped>
.mlf { display: grid; }
.mlf .input.mlf__mono { font-family: var(--font-mono); font-size: var(--text-xs); }
.mlf__label { padding: 0; font-size: var(--text-xs); font-weight: 560; color: var(--fg-muted); }
.mlf__hint { margin: 0; max-width: 62ch; font-size: var(--text-xs); line-height: var(--leading-tight); color: var(--fg-subtle); text-wrap: pretty; }
.mlf__section {
  display: grid;
  gap: var(--space-2);
  min-width: 0;
  margin: var(--space-5) 0 0;
  padding: var(--space-4) 0 0;
  border: 0;
  border-top: 1px solid var(--line-soft);
}
.mlf__section :deep(.seg) { justify-self: start; }
.mlf__section legend { float: left; width: 100%; margin-bottom: var(--space-1); }
.mlf__row { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); align-items: start; width: 100%; }
.mlf__row :deep(.field + .field) { margin-top: 0; }
.mlf__switch { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-4); }
.mlf__switch-text { display: grid; gap: 2px; min-width: 0; }
.mlf__switch-label { font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.mlf__switch :deep(.switch) { margin-top: 2px; }
</style>
