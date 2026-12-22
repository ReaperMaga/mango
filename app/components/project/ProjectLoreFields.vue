<script setup lang="ts">
import type { MenuItem } from '~/types/ui'
import { useLore } from '~/stores/lore'
import { useWorkspace } from '~/stores/workspace'
import { loreRepoNameFrom, loreRepoNameProblem, loreUrlFor } from '~/utils/lore'

/**
 * Where a new Lore repository goes: a saved server (with how it answers this computer) or only the folder itself, and
 * the repository's name, which follows the project's until it is typed. For New project and Create Lore repository.
 */
const props = defineProps<{
  projectName: string
  /** The project is made in an environment on this server: its inside address is used, and its own CLI and sign-in. */
  hostId?: string | null
  /** That environment's name. */
  place?: string | null
  touched?: boolean
  disabled?: boolean
}>()
/** The dialog closes: Settings opens. */
const emit = defineEmits<{ leave: [] }>()
/** The server's address `lore` will use; null: a repository only in the folder. */
const server = defineModel<string | null>('server', { required: true })
const repository = defineModel<string>('repository', { required: true })

const { t } = useI18n()
const ws = useWorkspace()
const lore = useLore()

const OFFLINE = 'offline'
const choice = ref<string>(OFFLINE)
/** Typed by hand: stops following the project's name. */
const edited = ref(!!repository.value && repository.value !== loreRepoNameFrom(props.projectName))
watch(() => props.projectName, (n) => { if (!edited.value) repository.value = loreRepoNameFrom(n) }, { immediate: true })

void lore.loadCli()
void lore.loadServers().then((list) => { choice.value = list[0]?.id ?? OFFLINE })
const chosen = computed(() => lore.servers?.find(s => s.id === choice.value) ?? null)
const url = computed(() => (chosen.value ? loreUrlFor(chosen.value, props.hostId ?? null) : null))
watch(url, (u) => { server.value = u }, { immediate: true })

const items = computed<MenuItem[]>(() => [
  ...(lore.servers ?? []).map(s => ({
    label: s.name,
    hint: loreUrlFor(s, props.hostId ?? null),
    hintMono: true,
    check: 'radio' as const,
    checked: s.id === choice.value,
    onSelect: () => { choice.value = s.id },
  })),
  {
    label: t('project.new.loreOffline'),
    divider: !!lore.servers?.length,
    check: 'radio' as const,
    checked: choice.value === OFFLINE,
    onSelect: () => { choice.value = OFFLINE },
  },
  { label: t('project.new.loreAddServer'), divider: true, onSelect: settings },
])
const label = computed(() => (choice.value === OFFLINE ? t('project.new.loreOffline') : chosen.value ? `${chosen.value.name} · ${url.value}` : ''))

function settings() {
  if (props.disabled) return
  emit('leave')
  ws.openVcs('lore')
}
/** Settings > Version control > Lore, with the sign-in for the chosen server already started in its row. */
function signIn() {
  if (!url.value) return
  lore.signInAsked = url.value
  settings()
}
function install() {
  lore.installAsked = true
  settings()
}

/** How the choice stands, as one line under it with its next step: the CLI, then the server as this computer last saw it. */
interface State { ink?: 'is-done' | 'is-wait' | 'is-fail'; word?: string; text?: string | null; action?: { label: string; run: () => void } }
const state = computed<State>(() => {
  if (!props.place && lore.cli && !lore.cli.installed) return { ink: 'is-wait', word: t('project.new.loreNoCli'), action: { label: t('project.new.loreInstall'), run: install } }
  if (choice.value === OFFLINE) {
    return {
      text: t('project.new.loreOfflineHint', { place: props.place ?? t('project.new.thisComputer') }),
      action: lore.servers && !lore.servers.length ? { label: t('project.new.loreAddShort'), run: settings } : undefined,
    }
  }
  if (props.place) return { text: t('project.new.loreEnvNote', { place: props.place }) }
  const s = url.value ? lore.checkOf(url.value) : null
  const c = s?.check
  if (s?.loading && !c) return { text: t('lore.state.checking') }
  const again = { label: t('project.new.loreCheck'), run: () => { if (url.value) void lore.check(url.value) } }
  if (!c) return s?.error ? { ink: 'is-fail', word: t('lore.state.checkFailed'), text: s.error, action: again } : {}
  if (c.reach === 'udp') return { ink: 'is-wait', word: t('lore.state.udp'), text: c.message, action: again }
  if (c.reach === 'error') return { ink: 'is-fail', word: t('lore.state.error'), text: c.message, action: again }
  if (c.reach !== 'ok') return { ink: 'is-fail', word: t('lore.state.unreachable'), text: c.message, action: again }
  if (c.auth === 'signedOut') return { ink: 'is-wait', word: t('lore.state.signInNeeded'), action: { label: t('project.new.loreSignIn'), run: signIn } }
  const who = c.auth === 'signedIn' && c.user ? t('lore.state.signedInAs', { user: c.user }) : c.auth === 'notRequired' ? t('lore.state.noSignIn') : null
  return { ink: 'is-done', word: t('lore.state.ready'), text: who }
})
watch([url, () => props.place], ([u, place]) => { if (u && !place && !lore.checkOf(u)) void lore.check(u) }, { immediate: true })

const problem = computed(() => loreRepoNameProblem(repository.value))
const field = ref<{ focus: () => void } | null>(null)
defineExpose({ problem, focus: () => field.value?.focus() })
</script>

<template>
  <UiField :label="t('project.new.loreServer')" for="lore-server">
    <template v-if="state.action" #action><UiButton size="sm" variant="ghost" :disabled="disabled" @click="state.action.run">{{ state.action.label }}</UiButton></template>
    <UiSelect id="lore-server" :items="items" :text="label" :placeholder="t('project.new.loreChoose')" :disabled="disabled" :label="t('project.new.loreServer')" />
    <template v-if="state.word || state.text" #hint><span role="status"><span v-if="state.word" :class="state.ink">{{ state.word }}</span>{{ state.word && state.text ? ' · ' : '' }}<span class="selectable">{{ state.text }}</span></span></template>
  </UiField>
  <UiField
    :label="t('project.new.loreRepo')"
    for="lore-repo"
    :error="touched || edited ? problem : null"
    :hint="url && !problem ? t('project.new.loreRepoHint', { url: `${url}/${repository.trim()}` }) : undefined"
  >
    <UiInput id="lore-repo" ref="field" v-model="repository" autocapitalize="off" :placeholder="loreRepoNameFrom(projectName) || 'my-app'" :disabled="disabled" @input="edited = true" />
  </UiField>
</template>
