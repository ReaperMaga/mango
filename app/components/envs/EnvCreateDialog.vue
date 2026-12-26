<script setup lang="ts">
import type { EnvComponentId, EnvKind, EnvVersions } from '~/types/ipc'
import { createEnvironment } from '~/composables/envActions'
import { listNames, TOOL_ORDER } from '~/composables/envView'
import { ENV_IMAGES, effectiveComponents, envComponentName, instanceKey, useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import EnvFold from './EnvFold.vue'
import EnvToolPicker from './EnvToolPicker.vue'

/**
 * New environment: a name and its server; the system, its size and what goes on it say what they are and open to change.
 * It closes as creating starts, and the environment's page shows the rest.
 */
const { t } = useI18n()
const envs = useEnvironments()
const jobs = useEnvJobs()

const open = computed(() => envs.dialog?.kind === 'create')
const hostId = ref('')
const host = computed(() => envs.host(hostId.value))
/** Servers with Incus ready, and the one it was opened for. */
const hosts = computed(() => envs.servers.filter(h => h.id === hostId.value || envs.probes[h.id]?.ok).map(h => ({ value: h.id, label: h.name })))

const name = ref('')
const image = ref<string>(ENV_IMAGES[0].id)
const customImage = ref('')
const kind = ref<EnvKind>('container')
const cpus = ref('')
const memory = ref('')
const disk = ref('')
/** What the user ticked; requirements are added on top. */
const picked = ref<Set<EnvComponentId>>(new Set())
/** Versions picked for Node.js and Java; a missing one installs the default. */
const versions = ref<EnvVersions>({})
const touched = ref(false)
const sizeOpen = ref(false)
const toolsOpen = ref(false)

watch(open, (isOpen) => { if (isOpen) init() })
// Asked for before this page mounted: start from it too.
onMounted(() => { if (open.value) init() })
function init() {
  const d = envs.dialog?.kind === 'create' ? envs.dialog : null
  hostId.value = d?.hostId ?? ''
  name.value = ''
  image.value = ENV_IMAGES[0].id
  customImage.value = ''
  kind.value = 'container'
  cpus.value = memory.value = disk.value = ''
  const ids: EnvComponentId[] = ['base', 'claude', 'gh', 'node']
  if (host.value?.tailscale) ids.push('tailscale')
  picked.value = new Set(ids)
  versions.value = {}
  touched.value = false
  sizeOpen.value = toolsOpen.value = false
}

const taken = (n: string) => (envs.instances[hostId.value] ?? []).some(i => i.name === n) || !!jobs.running(instanceKey(hostId.value, n), 'setup')

/* ---------- what it is, and what goes on it ---------- */

const OTHER = ''
const images = computed(() => [
  ...ENV_IMAGES.map(i => ({ value: i.id as string, label: i.name })),
  { value: OTHER, label: t('envs.create.otherImageMore'), hint: t('envs.create.otherImageHint'), divider: true },
])
const kinds = computed(() => [
  { value: 'container' as const, label: t('envs.common.container') },
  { value: 'vm' as const, label: t('envs.common.vm') },
])
const effective = computed(() => effectiveComponents(picked.value))
const system = computed(() => {
  const what = image.value ? ENV_IMAGES.find(i => i.id === image.value)?.name.replace(' LTS', '') : customImage.value.trim() || t('envs.create.otherImage')
  const limits = [
    cpus.value.trim() && t('envs.server.cpuCount', Number(cpus.value) || 0),
    memory.value.trim() && t('envs.instance.sizeMemory', { size: `${memory.value.trim()} GB` }),
    disk.value.trim() && t('envs.instance.sizeDisk', { size: `${disk.value.trim()} GB` }),
  ].filter(Boolean)
  return [what, t(kind.value === 'vm' ? 'envs.create.vmWord' : 'envs.create.containerWord'), ...(limits.length ? limits : [t('envs.create.noLimits')])].join(', ')
})
const tools = computed(() => {
  const names = TOOL_ORDER.filter(id => effective.value.includes(id)).map(envComponentName)
  return names.length ? listNames(names) : t('envs.create.noTools')
})

/* ---------- checking, creating ---------- */

const nameError = computed(() => {
  const n = name.value.trim()
  if (!n) return t('envs.create.nameEmpty')
  if (!/^[A-Za-z][A-Za-z0-9-]{0,62}$/.test(n) || n.endsWith('-')) return t('envs.common.nameRule')
  return taken(n) ? t('envs.common.nameTaken', { name: n }) : null
})
const imageError = computed(() => {
  if (image.value) return null
  const s = customImage.value.trim()
  if (!s) return t('envs.create.imageEmpty')
  return /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(s) ? null : t('envs.create.imageInvalid')
})
function sizeError(v: string, max: number) {
  const s = v.trim()
  if (!s) return null
  const n = Number(s)
  return Number.isInteger(n) && n > 0 && n <= max ? null : t('envs.common.wholeNumber', { min: 1, max })
}
const cpusError = computed(() => sizeError(cpus.value, 512))
const memoryError = computed(() => sizeError(memory.value, 4096))
const diskError = computed(() => sizeError(disk.value, 65536))
const systemError = computed(() => !!(imageError.value || cpusError.value || memoryError.value || diskError.value))
const num = (v: string) => (v.trim() ? Number(v) : null)

function submit() {
  touched.value = true
  if (systemError.value) sizeOpen.value = true
  if (nameError.value || systemError.value || !host.value) return
  const at = { hostId: hostId.value, instance: name.value.trim() }
  void createEnvironment({
    hostId: at.hostId,
    name: at.instance,
    image: image.value || customImage.value.trim(),
    kind: kind.value,
    cpus: num(cpus.value),
    memoryGib: num(memory.value),
    diskGib: num(disk.value),
    // In the order of the catalogue, so requirements come first.
    components: effective.value,
    // Only for what gets installed.
    versions: Object.fromEntries(Object.entries(versions.value).filter(([id]) => effective.value.includes(id as EnvComponentId))),
    lorePublish: null,
  })
  envs.dialog = null
  envs.select(at.hostId, at.instance)
}
</script>

<template>
  <UiDialog :open="open" :title="t('envs.common.newEnvironment')" :width="560" @close="envs.dialog = null">
    <form id="env-create-form" class="ec" novalidate @submit.prevent="submit">
      <UiField :label="t('envs.common.name')" for="ec-name" :error="touched ? nameError : null">
        <UiInput id="ec-name" v-model="name" data-autofocus placeholder="feature-lab" :invalid="touched && !!nameError" autocomplete="off" autocapitalize="off" spellcheck="false" />
      </UiField>
      <UiField :label="t('envs.server.title')" for="ec-host">
        <UiSelect id="ec-host" v-model="hostId" :options="hosts" />
      </UiField>

      <EnvFold v-model:open="sizeOpen" :label="t('envs.create.system')" :summary="system">
        <div class="ec__two">
          <UiField :label="t('envs.common.image')" for="ec-image">
            <UiSelect id="ec-image" v-model="image" :options="images" />
          </UiField>
          <UiField :label="t('envs.create.type')">
            <UiSegmented v-model="kind" :options="kinds" :label="t('envs.create.type')" />
          </UiField>
        </div>
        <UiField v-if="!image" :label="t('envs.create.imageLabel')" for="ec-image-custom" :error="touched ? imageError : null">
          <UiInput id="ec-image-custom" v-model="customImage" mono placeholder="images:fedora/42" :invalid="touched && !!imageError" autocomplete="off" spellcheck="false" />
        </UiField>
        <div class="ec__three">
          <UiField :label="t('envs.common.cpus')" for="ec-cpus" :error="touched ? cpusError : null">
            <UiInput id="ec-cpus" v-model="cpus" inputmode="numeric" :placeholder="t('envs.create.noLimit')" :invalid="touched && !!cpusError" autocomplete="off" />
          </UiField>
          <UiField :label="t('envs.common.memoryGib')" for="ec-mem" :error="touched ? memoryError : null">
            <UiInput id="ec-mem" v-model="memory" inputmode="numeric" :placeholder="t('envs.create.noLimit')" :invalid="touched && !!memoryError" autocomplete="off" />
          </UiField>
          <UiField :label="t('envs.common.diskGib')" for="ec-disk" :error="touched ? diskError : null">
            <UiInput id="ec-disk" v-model="disk" inputmode="numeric" :placeholder="t('envs.create.noLimit')" :invalid="touched && !!diskError" autocomplete="off" />
          </UiField>
        </div>
        <p class="ec__hint">{{ kind === 'container' ? t('envs.create.containerHint') : t('envs.create.vmHint') }}</p>
      </EnvFold>

      <EnvFold v-model:open="toolsOpen" :label="t('envs.create.tools')" :summary="tools">
        <EnvToolPicker v-model:picked="picked" v-model:versions="versions" @away="envs.dialog = null" />
        <p v-if="effective.includes('tailscale') && !host?.tailscale" class="ec__hint">{{ t('envs.create.tailscaleTags') }}</p>
      </EnvFold>
    </form>
    <template #note>{{ t('envs.create.signInsLater') }}</template>
    <template #footer>
      <UiButton variant="ghost" @click="envs.dialog = null">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="env-create-form" :disabled="!host">{{ t('envs.create.submit') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.ec { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.ec__two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.ec__three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.ec__hint { margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
</style>
