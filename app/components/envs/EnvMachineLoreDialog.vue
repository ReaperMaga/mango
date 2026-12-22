<script setup lang="ts">
import type { EnvMachineLook } from '~/types/ipc'
import { machineLore } from '~/composables/envActions'
import { machineProblem, useEnvironments } from '~/stores/environments'
import { useLore } from '~/stores/lore'
import { validEmail } from '~/utils/loreSignIn'
import { type MachineLoreDraft, machineLoreDraft, machineLoreProblem } from '~/utils/machineLore'
import EnvMachineLoreFields from './EnvMachineLoreFields.vue'

/**
 * A single machine's Lore server: set it up, or change how it runs, where it listens and who may sign in (with sign-in,
 * also add and remove password users or type the GitHub secret again). It closes at once: the work is a job on the
 * machine's page (`machineLore`), which saves the setup and its entry in Settings > Version control when it ends.
 */
const { t } = useI18n()
const envs = useEnvironments()
const lore = useLore()

const open = computed(() => envs.dialog?.kind === 'machine-lore')
const hostId = ref('')
const host = computed(() => envs.host(hostId.value))
const saved = computed(() => host.value?.machine?.lore ?? null)
const instance = computed(() => host.value?.machine?.instance ?? '')
/** Its entry in Settings > Version control > Lore, by where it runs. */
const entry = computed(() => (lore.servers ?? []).find(s => s.origin?.hostId === hostId.value && s.origin.instance === instance.value) ?? null)
/** Mango can't sign in as its agent user yet: the user's own account runs it (ssh and sudo may ask). */
const asAdmin = computed(() => machineProblem(envs.probes[hostId.value]) === 'setup')

const draft = ref<MachineLoreDraft>(machineLoreDraft(null))
const touched = ref(false)
const person = ref('')
const personTouched = ref(false)
const look = ref<EnvMachineLook | null>(null)

watch(() => envs.dialog, async (d) => {
  if (d?.kind !== 'machine-lore') return
  hostId.value = d.hostId
  if (!lore.servers) await lore.loadServers()
  draft.value = machineLoreDraft(saved.value, entry.value)
  touched.value = false
  person.value = ''
  personTouched.value = false
  look.value = null
  // Its addresses and what it runs, to offer them (as the agent user; nothing to look at before it is set up).
  if (!asAdmin.value) {
    const id = d.hostId
    envs.lookMachine(id).then((l) => { if (hostId.value === id) look.value = l }).catch(() => {})
  }
}, { immediate: true })

const problem = computed(() => machineLoreProblem(draft.value, lore.servers ?? [], entry.value?.id ?? null))
const personError = computed(() => (personTouched.value && !validEmail(person.value) ? t('lore.signIn.emailBad') : null))

const close = () => { envs.dialog = null }
/** Its page shows the job, whichever page this was opened from. */
function follow() {
  const id = hostId.value
  close()
  envs.openInstance(id, instance.value)
}
function submit() {
  touched.value = true
  if (problem.value || !host.value) return
  void machineLore(hostId.value, 'setup', { draft: structuredClone(toRaw(draft.value)) })
  follow()
}
/** Add or remove a password user, or type the GitHub secret again, on the server as it is saved. */
function people(action: 'user-add' | 'user-remove' | 'github-secret') {
  if (!saved.value) return
  if (action !== 'github-secret') {
    personTouched.value = true
    if (!validEmail(person.value)) return
  }
  void machineLore(hostId.value, action, { email: action === 'github-secret' ? null : person.value.trim().toLowerCase() })
  follow()
}

const name = computed(() => host.value?.name ?? '')
const title = computed(() => (saved.value ? t('envs.machine.loreChange', { name: name.value }) : t('envs.machine.loreSetUp', { name: name.value })))
</script>

<template>
  <UiDialog :open="open" :title="title" :width="560" @close="close">
    <form id="env-machine-lore-form" class="ml" novalidate @submit.prevent="submit">
      <p class="ml__say">{{ asAdmin ? t('envs.machine.loreLedeAdmin') : t('envs.machine.loreLedeAgent') }}</p>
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
      <UiField v-if="saved?.auth?.passwords" :label="t('lore.signIn.machineUsers')" for="ml-person" :hint="t('lore.signIn.machineUsersHint', { host: name })" :error="personError">
        <div class="ml__people">
          <UiInput id="ml-person" v-model="person" class="m-grow" type="email" placeholder="you@example.com" :invalid="!!personError" autocomplete="off" spellcheck="false" />
          <UiButton @click="people('user-add')">{{ t('lore.signIn.add') }}</UiButton>
          <UiButton variant="ghost" @click="people('user-remove')">{{ t('lore.signIn.remove') }}</UiButton>
        </div>
      </UiField>
      <div v-if="saved?.auth?.github"><UiButton @click="people('github-secret')">{{ t('lore.signIn.newSecret') }}</UiButton></div>
    </form>
    <template #footer>
      <UiButton variant="ghost" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="env-machine-lore-form">{{ saved ? t('lore.machine.submitChange') : t('lore.machine.submit') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.ml { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.ml__say { margin: 0; color: var(--fg-muted); text-wrap: pretty; }
.ml__people { display: flex; gap: 8px; }
</style>
