<script setup lang="ts">
import { Check, Copy } from 'lucide-vue-next'
import { shareDay, sshHostName, useEnvironments } from '~/stores/environments'
import type { EnvShareLink, EnvShareVia } from '~/types/ipc'
import { copyToClipboard } from '~/utils/agentCli'
import EnvQr from './EnvQr.vue'

/**
 * Share one instance: who it is for, how they reach it (a public port on the
 * server, or the instance's tailnet address), and when access ends. Creating
 * the first share of an instance sets up an SSH server inside it, which takes a
 * while, so the dialog shows that it is working. The result is the link, once:
 * Mango keeps no copy of its key.
 *
 * A single machine is shared through its own SSH server, as its agent user: at the
 * address Mango reaches it at (or its public address), or at its tailnet address.
 * Nothing is installed or opened there, so creating a link is quick. The one exception
 * is the person's click: where Tailscale SSH takes port 22 on the tailnet address, the
 * machine's SSH server may also listen on port 22022 (`tailnetPort`).
 */
const props = defineProps<{ open: boolean; hostId: string; instance: string }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const envs = useEnvironments()
const host = computed(() => envs.host(props.hostId))
const machine = computed(() => !!host.value?.machine)
/** "Over the internet" through the server's port, or a machine's own address ("Over the network"). */
const publicWord = computed(() => (machine.value ? t('envs.common.overNetwork') : t('envs.common.overInternet')))
/** What the dialog calls it: a machine by its own name, an instance by its name. */
const shownName = computed(() => (machine.value && host.value ? host.value.name : props.instance))
const inst = computed(() => envs.instance(props.hostId, props.instance))
const tailnetIp = computed(() => inst.value?.tailscaleIp ?? null)

type Days = '1' | '7' | '30' | 'never'
const label = ref('')
const via = ref<EnvShareVia>('public')
const days = ref<Days>('7')
const step = ref<'form' | 'creating' | 'done'>('form')
const touched = ref(false)
const error = ref<string | null>(null)
const result = ref<EnvShareLink | null>(null)
const copied = ref(false)
const cmdCopied = ref(false)

/**
 * The backend's note on what is left to do, e.g. "… ufw is active on it: sudo ufw allow 22101/tcp".
 * A command at its end is shown as code, whole and copyable, instead of wrapping as prose.
 */
const todo = computed(() => {
  const note = result.value?.note?.trim()
  if (!note) return null
  // "<sentence>: <command>" at the end; anything else stays one sentence.
  const m = /^([\s\S]*):\s+((?:sudo|ufw|firewall-cmd|iptables|nft)\s[^\n]+?)\.?$/.exec(note)
  return m ? { text: `${m[1]!.trim()}:`, command: m[2]!.trim() } : { text: note, command: null }
})

async function copyCommand() {
  if (!todo.value?.command) return
  await copyToClipboard(todo.value.command)
  cmdCopied.value = true
  setTimeout(() => (cmdCopied.value = false), 1800)
}
const linkInput = ref<{ focus: () => void } | null>(null)

/* How long creating has taken: honest progress for a step that reports none. */
const elapsed = ref(0)
let tick: ReturnType<typeof setInterval> | undefined
const stopTick = () => clearInterval(tick)
onBeforeUnmount(stopTick)

watch(() => props.open, (o) => {
  if (!o) return
  label.value = ''
  via.value = 'public'
  days.value = '7'
  step.value = 'form'
  touched.value = false
  error.value = null
  result.value = null
  copied.value = false
})

/**
 * Where a share over the internet points: the server's public address, else its SSH host. A machine's
 * with the port Mango connects to when it is not 22 (an alias's own Port is the backend's to find).
 */
const publicHost = computed(() => {
  const h = host.value
  if (!h) return t('envs.share.theServer')
  const a = h.publicAddress?.trim() || sshHostName(h.ssh)
  return machine.value && h.port && h.port !== 22 ? `${a}:${h.port}` : a
})

const viaOptions = computed(() => [
  { value: 'public' as const, label: publicWord.value },
  {
    value: 'tailscale' as const,
    label: 'Tailscale',
    disabled: !tailnetIp.value,
    title: tailnetIp.value ? undefined : t('envs.share.notOnTailnet', { name: shownName.value }),
  },
])
const dayOptions = computed<Array<{ value: Days; label: string }>>(() => [
  { value: '1', label: t('envs.share.days', 1) },
  { value: '7', label: t('envs.share.days', 7) },
  { value: '30', label: t('envs.share.days', 30) },
  { value: 'never', label: t('envs.share.never') },
])

const labelError = computed(() => {
  if (!touched.value) return null
  const l = label.value.trim()
  if (!l) return t('envs.share.labelEmpty')
  if (l.length > 60) return t('envs.share.labelLong')
  return null
})

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')

/** The backend's refusal while only Tailscale SSH's port 22 is there (`MACHINE_CREATE` in shares.rs, whose test holds the wording). */
const offerPort = computed(() => machine.value && via.value === 'tailscale'
  && !!error.value?.includes('Tailscale SSH answers port 22 on the tailnet address of'))

/** `tailnetPort`: the person chose to add port 22022 to the machine's SSH server. */
async function submit(tailnetPort = false) {
  if (step.value !== 'form') return
  touched.value = true
  error.value = null
  if (labelError.value) return
  step.value = 'creating'
  elapsed.value = 0
  tick = setInterval(() => elapsed.value++, 1000)
  try {
    result.value = await envs.createShare(
      props.hostId, props.instance, label.value.trim(), via.value, days.value === 'never' ? null : Number(days.value), tailnetPort,
    )
    step.value = 'done'
    // The link, selected: ready to copy with the keyboard too.
    await nextTick()
    linkInput.value?.focus()
  } catch (e) {
    error.value = errorText(e)
    step.value = 'form'
  } finally {
    stopTick()
  }
}

async function copy() {
  if (!result.value) return
  await copyToClipboard(result.value.url)
  copied.value = true
  setTimeout(() => (copied.value = false), 1800)
}

/** The whole link at once: it only works whole. */
const selectAll = (e: Event) => {
  const input = e.target as HTMLInputElement
  // Selected backwards, so the field keeps showing the start (mango://join/…) rather than scrolling to the end.
  input.setSelectionRange(0, input.value.length, 'backward')
  input.scrollLeft = 0
}

/** The server needs a public address first: its dialog, in place of this one. */
function editServer() {
  emit('close')
  envs.dialog = { kind: 'host', id: props.hostId }
}

function close() {
  if (step.value !== 'creating') emit('close')
}

const title = computed(() => (step.value === 'done' && result.value ? t('envs.share.linkFor', { name: result.value.share.label }) : t('envs.share.title', { name: shownName.value })))
const clock = computed(() => `${Math.floor(elapsed.value / 60)}:${String(elapsed.value % 60).padStart(2, '0')}`)
</script>

<template>
  <UiDialog :open="open" :title="title" :width="560" :dismissible="step !== 'creating'" @close="close">
    <!-- 1. who, how, how long -->
    <form v-if="step !== 'done'" id="env-share-form" class="f" novalidate @submit.prevent="submit()">
      <p class="f__say">
        {{ machine && host ? t('envs.share.ledeMachine', { name: host.name })
          : host ? t('envs.share.lede', { name: instance, host: host.name }) : t('envs.share.ledeServer', { name: instance }) }}
      </p>
      <UiField :label="t('envs.share.who')" for="sh-label" :hint="t('envs.share.whoHint')" :error="labelError">
        <UiInput id="sh-label" v-model="label" data-autofocus placeholder="Sam" autocomplete="off" spellcheck="false" maxlength="80" :disabled="step === 'creating'" :invalid="!!labelError" />
      </UiField>
      <UiField :label="t('envs.share.how')">
        <template #hint>
          <i18n-t v-if="via === 'public'" :keypath="machine ? 'envs.share.machineHint' : 'envs.share.publicHint'" scope="global">
            <template #host><span class="selectable">{{ publicHost }}</span></template>
            <template #name>{{ shownName }}</template>
          </i18n-t>
          <i18n-t v-else :keypath="machine ? 'envs.share.machineTailscaleHint' : 'envs.share.tailscaleHint'" scope="global">
            <template #name>{{ shownName }}</template>
            <template #ip><span class="selectable">{{ tailnetIp }}</span></template>
          </i18n-t>
          <template v-if="via === 'public' && !host?.publicAddress">{{ ` ${machine ? t('envs.share.machineQuiet') : t('envs.share.publicQuiet')}` }}</template>
        </template>
        <UiSegmented v-model="via" :options="viaOptions" :label="t('envs.share.how')" />
      </UiField>
      <UiField :label="t('envs.common.accessEnds')" :hint="days === 'never' ? t('envs.share.untilRevoked') : t('envs.share.after', Number(days))">
        <UiSegmented v-model="days" :options="dayOptions" :label="t('envs.common.accessEnds')" />
      </UiField>

      <p v-if="step === 'creating'" class="sh__run" role="status">
        <UiStatus tone="busy">{{ t('envs.share.settingUp', { name: shownName }) }}</UiStatus>
        <span class="m-grow">{{ machine ? t('envs.share.machineSettingUpNote', { name: shownName }) : t('envs.share.settingUpNote') }}</span>
        <span class="tabular" aria-hidden="true">{{ clock }}</span>
      </p>
      <p v-if="error" class="f__bad selectable" role="alert">{{ t('envs.share.failed', { error }) }}</p>
      <div v-if="offerPort" class="sh__fix">
        <p class="f__say">{{ t('envs.share.addPortHint', { name: shownName }) }}</p>
        <UiButton @click="submit(true)">{{ t('envs.share.addPort') }}</UiButton>
      </div>
      <div v-if="error && /public address/i.test(error)" class="sh__fix">
        <UiButton @click="editServer">{{ host ? t('envs.share.editServer', { name: host.name }) : t('envs.share.editServerUnnamed') }}</UiButton>
      </div>
    </form>

    <!-- 2. the link, once -->
    <div v-else-if="result" class="f">
      <UiField :label="t('envs.join.link')" for="sh-link" :hint="machine ? t('envs.share.noteMachine', { name: shownName }) : t('envs.share.note', { name: instance })">
        <div class="sh__link">
          <UiInput id="sh-link" ref="linkInput" class="m-grow" mono readonly :model-value="result.url" spellcheck="false" @focus="selectAll" />
          <UiButton variant="primary" @click="copy">{{ copied ? t('common.actions.copied') : t('common.actions.copy') }}</UiButton>
        </div>
      </UiField>
      <div class="sh__two">
        <EnvQr :value="result.url" :label="t('envs.share.qr', { name: result.share.label })" />
        <div class="sh__facts">
          <div class="m-kv"><span>{{ t('envs.share.reaches') }}</span><span>{{ result.share.via === 'public' ? publicWord : t('envs.share.overTailscale') }}</span></div>
          <div class="m-kv"><span>{{ t('envs.lore.address') }}</span><span>{{ result.share.endpoint }}</span></div>
          <div class="m-kv"><span>{{ t('envs.common.accessEnds') }}</span><span>{{ result.share.expiresAt ? shareDay(result.share.expiresAt) : t('envs.share.whenRevoked') }}</span></div>
          <p class="f__say sh__open">{{ t('envs.share.openHint') }}</p>
        </div>
      </div>
      <!-- what the owner may still need to do, e.g. open the port in a firewall -->
      <template v-if="todo">
        <p class="f__say selectable">{{ todo.text }}</p>
        <div v-if="todo.command" class="m-box is-mono">
          <code class="m-box__v selectable">{{ todo.command }}</code>
          <UiIconButton :label="cmdCopied ? t('common.actions.copied') : t('envs.share.copyCommand')" size="sm" @click="copyCommand"><Check v-if="cmdCopied" /><Copy v-else /></UiIconButton>
        </div>
      </template>
    </div>

    <template #footer>
      <UiButton v-if="step === 'done'" @click="emit('close')">{{ t('common.actions.done') }}</UiButton>
      <template v-else>
        <UiButton variant="ghost" :disabled="step === 'creating'" @click="close">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" type="submit" form="env-share-form" :loading="step === 'creating'">{{ t('envs.share.create') }}</UiButton>
      </template>
    </template>
  </UiDialog>
</template>

<style scoped>
.f { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.f p { margin: 0; text-wrap: pretty; }
.f__say { color: var(--fg-muted); }
.f__bad { color: var(--ripe-error-fg); font-size: var(--text-xs); line-height: var(--lh-xs); }
.sh__run { display: flex; gap: 16px; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.sh__fix { display: grid; justify-items: start; gap: 8px; }
.sh__link { display: flex; gap: 8px; }
.sh__two { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 24px; align-items: start; }
.sh__facts .m-kv { padding: 0; }
.sh__open { padding-top: 8px; }
</style>
