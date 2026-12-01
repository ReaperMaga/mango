<script setup lang="ts">
import { CircleAlert } from 'lucide-vue-next'
import type { EnvMachineLook, LoreMachineAction } from '~/types/ipc'
import { machineProblem, useEnvironments } from '~/stores/environments'
import { useLore } from '~/stores/lore'
import { firstUserOf, validEmail } from '~/utils/loreSignIn'
import { type MachineLoreDraft, machineLoreDraft, machineLoreProblem, setupFromDraft } from '~/utils/machineLore'
import EnvMachineLoreFields from './EnvMachineLoreFields.vue'
import EnvTerminal from './EnvTerminal.vue'

/**
 * A single machine's Lore server: set it up, or change how it runs, where it listens and who may sign
 * in (with sign-in, also add and remove password users or type the GitHub secret again). Each runs in
 * a terminal here: as the machine's agent user once it is set up, otherwise as the user's own account,
 * where ssh and sudo ask for their passwords. Afterwards the setup is saved with the machine and its
 * entry in Settings > Version control system > Lore points at it.
 */
const { t } = useI18n()
const envs = useEnvironments()
const lore = useLore()

const open = computed(() => envs.dialog?.kind === 'machine-lore')
const hostId = ref('')
const host = computed(() => envs.host(hostId.value))
const saved = computed(() => host.value?.machine?.lore ?? null)
const instance = computed(() => host.value?.machine?.instance ?? '')
/** Its entry in Settings > Version control system > Lore, by where it runs. */
const entry = computed(() => (lore.servers ?? []).find(s => s.origin?.hostId === hostId.value && s.origin.instance === instance.value) ?? null)
/** Mango can't sign in as its agent user yet: the user's own account runs it (ssh and sudo may ask). */
const asAdmin = computed(() => machineProblem(envs.probes[hostId.value]) === 'setup')

const draft = ref<MachineLoreDraft>(machineLoreDraft(null))
const touched = ref(false)
const person = ref('')
const personTouched = ref(false)
const look = ref<EnvMachineLook | null>(null)

type Phase = 'form' | 'running' | 'saving' | 'done' | 'failed'
const phase = ref<Phase>('form')
const notice = ref<string | null>(null)
const runAction = ref<LoreMachineAction>('setup')
const runEmail = ref<string | null>(null)
/** The draft the setup runs with (the form may not change under it). */
const runDraft = ref<MachineLoreDraft | null>(null)

watch(() => envs.dialog, async (d) => {
  if (d?.kind !== 'machine-lore') return
  hostId.value = d.hostId
  if (!lore.servers) await lore.loadServers()
  draft.value = machineLoreDraft(saved.value, entry.value)
  touched.value = false
  person.value = ''
  personTouched.value = false
  phase.value = 'form'
  notice.value = null
  runAction.value = 'setup'
  runEmail.value = null
  runDraft.value = null
  look.value = null
  // Its addresses and what it runs, to offer them (as the agent user; nothing to look at before it is set up).
  if (!asAdmin.value) {
    const id = d.hostId
    envs.lookMachine(id).then((l) => { if (hostId.value === id) look.value = l }).catch(() => {})
  }
}, { immediate: true })

const problem = computed(() => machineLoreProblem(draft.value, lore.servers ?? [], entry.value?.id ?? null))

function submit() {
  touched.value = true
  notice.value = null
  if (problem.value || phase.value !== 'form' || !host.value) return
  runDraft.value = structuredClone(toRaw(draft.value))
  runAction.value = 'setup'
  runEmail.value = draft.value.signInOn ? firstUserOf(draft.value.signIn) : null
  phase.value = 'running'
}

/** Add or remove a password user, or type the GitHub secret again, on the server as it is saved. */
function people(action: 'user-add' | 'user-remove' | 'github-secret') {
  if (!saved.value || phase.value !== 'form') return
  if (action !== 'github-secret') {
    personTouched.value = true
    if (!validEmail(person.value)) return
  }
  notice.value = null
  runDraft.value = machineLoreDraft(saved.value, entry.value)
  runAction.value = action
  runEmail.value = action === 'github-secret' ? null : person.value.trim().toLowerCase()
  phase.value = 'running'
}
const personError = computed(() => (personTouched.value && !validEmail(person.value) ? t('lore.signIn.emailBad') : null))

const start = (cols: number, rows: number) =>
  envs.machineLore(hostId.value, setupFromDraft(runDraft.value!), runAction.value, cols, rows, { email: runEmail.value, admin: asAdmin.value })

const name = computed(() => host.value?.name ?? '')
const runTitles = computed(() => {
  const e = runEmail.value ?? ''
  switch (runAction.value) {
    case 'user-add': return [t('lore.signIn.adding', { email: e }), t('lore.signIn.added', { email: e })]
    case 'user-remove': return [t('lore.signIn.removing', { email: e }), t('lore.signIn.removed', { email: e })]
    case 'github-secret': return [t('lore.signIn.secret'), t('lore.signIn.secretSet')]
    default: return [t('lore.machine.running', { host: name.value }), t('lore.machine.done', { host: name.value })]
  }
})

async function onExit(code: number | null) {
  if (code !== 0) {
    phase.value = 'failed'
    return
  }
  if (runAction.value !== 'setup') {
    phase.value = 'done'
    return
  }
  phase.value = 'saving'
  const d = runDraft.value!
  try {
    await envs.saveMachineLore(hostId.value, setupFromDraft(d))
    const s = await lore.upsert({
      id: entry.value?.id ?? null,
      name: d.name.trim(),
      url: d.url.trim(),
      insideUrl: null,
      origin: { hostId: hostId.value, instance: instance.value },
    })
    if (s) void lore.check(s.url)
    phase.value = 'done'
    void envs.refreshComponents(hostId.value, instance.value)
  } catch (e) {
    phase.value = 'failed'
    notice.value = t('lore.machine.saveFailed', { message: e instanceof Error ? e.message : String(e) })
  }
}

function stop() {
  // Unmounting the terminal ends ssh.
  phase.value = 'form'
  notice.value = t('lore.machine.stopped')
}

function back() {
  phase.value = 'form'
  if (!notice.value) notice.value = t('lore.machine.unfinished')
}

function close() {
  if (phase.value === 'running' || phase.value === 'saving') return
  envs.dialog = null
}

const title = computed(() => (saved.value ? t('envs.machine.loreChange', { name: name.value }) : t('envs.machine.loreSetUp', { name: name.value })))
</script>

<template>
  <UiDialog :open="open" :title="title" :width="580" :dismissible="phase === 'form' || phase === 'done' || phase === 'failed'" @close="close">
    <form v-if="phase === 'form'" id="env-machine-lore-form" class="ml" novalidate @submit.prevent="submit">
      <p class="ml__lede">{{ asAdmin ? t('envs.machine.loreLedeAdmin') : t('envs.machine.loreLedeAgent') }}</p>

      <EnvMachineLoreFields
        v-if="host"
        v-model:draft="draft"
        id-prefix="ml"
        :ssh="host.ssh"
        :look="look"
        :touched="touched"
        :others="lore.servers ?? []"
        :self="entry?.id ?? null"
        :saved-auth="saved?.auth ?? null"
      />

      <fieldset v-if="saved?.auth && (saved.auth.passwords || saved.auth.github)" class="ml__section">
        <legend class="ml__label">{{ t('lore.signIn.machineUsers') }}</legend>
        <p class="ml__hint">{{ t('lore.signIn.machineUsersHint', { host: name }) }}</p>
        <div v-if="saved.auth.passwords" class="ml__people">
          <UiField :label="t('lore.signIn.email')" for="ml-person" :error="personError">
            <input id="ml-person" v-model="person" class="input" type="email" placeholder="you@example.com" autocomplete="off" spellcheck="false">
          </UiField>
          <UiButton @click="people('user-add')">{{ t('lore.signIn.add') }}</UiButton>
          <UiButton variant="ghost" @click="people('user-remove')">{{ t('lore.signIn.remove') }}</UiButton>
        </div>
        <UiButton v-if="saved.auth.github" class="ml__secret" variant="ghost" size="sm" @click="people('github-secret')">{{ t('lore.signIn.newSecret') }}</UiButton>
      </fieldset>

      <p v-if="notice" class="ml__notice" role="status">
        <CircleAlert aria-hidden="true" />
        <span class="selectable">{{ notice }}</span>
      </p>
    </form>

    <div v-else class="ml__run">
      <EnvTerminal
        :start="start"
        :title="runTitles[0]!"
        :done-title="runTitles[1]"
        :failed-title="t('lore.machine.failed')"
        :label="t('lore.machine.terminal', { host: name })"
        :rows="14"
        flat
        :closable="false"
        :retryable="false"
        @exit="onExit"
      >
        <template #hint>
          <template v-if="asAdmin">{{ host?.machine?.password ? t('lore.machine.runHintPassword') : t('lore.machine.runHint') }}</template>
          <template v-if="runDraft?.signInOn">{{ t('lore.signIn.runHint') }}</template>
        </template>
      </EnvTerminal>
      <p v-if="phase === 'failed' && notice" class="ml__error selectable" role="alert">{{ notice }}</p>
      <p v-if="phase === 'done' && runAction === 'setup'" class="ml__hint">
        {{ runDraft?.signInOn ? t('lore.signIn.doneHint', { url: runDraft.url.trim() }) : t('lore.machine.doneHint') }}
      </p>
    </div>

    <template #footer>
      <template v-if="phase === 'form'">
        <UiButton variant="ghost" @click="close">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" type="submit" form="env-machine-lore-form">{{ saved ? t('lore.machine.submitChange') : t('lore.machine.submit') }}</UiButton>
      </template>
      <UiButton v-else-if="phase === 'running'" variant="ghost" @click="stop">{{ t('envs.common.stop') }}</UiButton>
      <template v-else-if="phase === 'failed'">
        <UiButton variant="ghost" @click="close">{{ t('common.actions.close') }}</UiButton>
        <UiButton @click="back">{{ t('lore.machine.back') }}</UiButton>
      </template>
      <UiButton v-else-if="phase === 'done'" variant="primary" data-autofocus @click="close">{{ t('common.actions.done') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.ml { display: grid; border: 0; }
.ml__lede { margin: 0; max-width: 62ch; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.ml__label { padding: 0; font-size: var(--text-xs); font-weight: 560; color: var(--fg-muted); }
.ml__hint { margin: 0; max-width: 62ch; font-size: var(--text-xs); line-height: var(--leading-tight); color: var(--fg-subtle); text-wrap: pretty; }
.ml__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); text-wrap: pretty; white-space: pre-line; }
.ml__section {
  display: grid;
  gap: var(--space-2);
  min-width: 0;
  margin: var(--space-5) 0 0;
  padding: var(--space-4) 0 0;
  border: 0;
  border-top: 1px solid var(--line-soft);
}
.ml__section legend { float: left; width: 100%; margin-bottom: var(--space-1); }
.ml__people { display: grid; grid-template-columns: 1fr auto auto; gap: var(--space-2); align-items: end; }
.ml__people :deep(.field) { min-width: 0; }
.ml__secret { justify-self: start; }
.ml__notice {
  display: flex;
  gap: var(--space-2);
  margin: var(--space-4) 0 0;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--ripe-waiting);
}
.ml__notice :deep(svg) { width: 15px; height: 15px; margin-top: 2px; flex: none; }
.ml__notice span { color: var(--fg); }
.ml__run { display: grid; gap: var(--space-3); padding-top: var(--space-2); }
</style>
