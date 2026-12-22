<script setup lang="ts">
import type { EnvMachineLook, LoreSignIn } from '~/types/ipc'
import { normalizeLoreServer } from '~/utils/lore'
import { ALL_V4, LORE_PORT, defaultLoreAddress, validListenAddress, validPublishPort } from '~/utils/lorePublish'
import { clientUrl, machineHost } from '~/utils/loreMachine'
import { secureUrl, validDomain } from '~/utils/loreSignIn'
import type { MachineLoreDraft } from '~/utils/machineLore'
import LoreSignInFields from '~/components/settings/LoreSignInFields.vue'
import EnvLorePublishFields from './EnvLorePublishFields.vue'

/**
 * A single machine's Lore server, as fields: how it runs (Docker or a service), where it listens, its
 * sign-in, and its entry in Settings > Version control > Lore. What a look at the machine found (`look`) picks the address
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
    { value: 'docker' as const, label: t('lore.machine.runDocker'), disabled: !!dockerWhy, title: dockerWhy },
    { value: 'service' as const, label: t('lore.machine.runService'), disabled: !!serviceWhy, title: serviceWhy },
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
    <UiField :label="t('lore.machine.runs')" :hint="runtimeHint">
      <UiSegmented v-model="draft.runtime" :options="runtimeOptions" :label="t('lore.machine.runs')" />
    </UiField>
    <EnvLorePublishFields v-model:address="address" v-model:port="port" :id-prefix="`${idPrefix}-listen`" :addresses="look?.addresses ?? []" :note="look ? null : t('lore.machine.noAddresses')" :touched="touched" />
    <p class="mlf__hint">{{ t('lore.machine.listensHint', { port: draft.port || LORE_PORT }) }}</p>

    <div class="mlf__switch">
      <span class="m-grow"><span :id="`${idPrefix}-signin-label`">{{ t('lore.signIn.require') }}</span><span class="mlf__hint">{{ t('lore.signIn.requireHint') }}</span></span>
      <UiSwitch v-model="draft.signInOn" :labelledby="`${idPrefix}-signin-label`" />
    </div>
    <LoreSignInFields v-if="draft.signInOn" v-model="draft.signIn" :id-prefix="`${idPrefix}-auth`" :touched="touched" :address="publicAddress" :first-user="!savedAuth?.passwords" />
    <p v-if="draft.signInOn" class="mlf__hint">{{ draft.runtime === 'docker' ? t('lore.machine.signInDocker') : t('lore.machine.signInService') }}</p>
    <p v-else-if="savedAuth" class="mlf__hint">{{ t('lore.machine.signInOff') }}</p>

    <div class="mlf__two">
      <UiField :label="t('lore.servers.name')" :for="`${idPrefix}-name`">
        <UiInput :id="`${idPrefix}-name`" v-model="draft.name" autocomplete="off" spellcheck="false" @input="draft.nameEdited = true" />
      </UiField>
      <UiField :label="t('lore.machine.clientUrl')" :for="`${idPrefix}-url`" :error="touched ? urlError : null">
        <UiInput :id="`${idPrefix}-url`" v-model="draft.url" mono placeholder="lore://build.example.com" :invalid="touched && !!urlError" autocomplete="off" spellcheck="false" @input="draft.urlEdited = true" />
      </UiField>
    </div>
    <p class="mlf__hint">{{ t('lore.machine.clientUrlHint') }}</p>
  </div>
</template>

<style scoped>
.mlf { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.mlf__two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.mlf__hint { display: block; margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
.mlf p.mlf__hint { margin-top: -8px; }
.mlf__switch { display: flex; align-items: flex-start; gap: 16px; }
</style>
