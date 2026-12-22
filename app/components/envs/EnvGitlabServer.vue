<script setup lang="ts">
import { useEnvironments } from '~/stores/environments'
import { GITHUB_COM, GITLAB_COM, normalizeHost } from '~/utils/gitHosts'

/**
 * Which GitLab server to sign in to, inside an environment: gitlab.com, one Mango knows, or one typed here.
 * Emits the name cleaned up the way the backend stores it; the backend checks it again.
 */
const emit = defineEmits<{ pick: [host: string]; cancel: [] }>()

const { t } = useI18n()
const envs = useEnvironments()
const id = useId()
const value = ref('')
const touched = ref(false)
const input = ref<{ focus: () => void } | null>(null)
const known = computed(() => [GITLAB_COM, ...(envs.gitlabHosts ?? [])])

const problem = computed(() => {
  if (!value.value.trim()) return t('envs.gitlab.empty')
  const host = normalizeHost(value.value)
  if (!host) return t('envs.gitlab.invalid')
  if (host === GITHUB_COM) return t('envs.gitlab.github')
  return null
})
function submit() {
  touched.value = true
  const host = normalizeHost(value.value)
  if (problem.value || !host) return
  emit('pick', host)
}
onMounted(() => {
  void envs.loadGitlabHosts()
  input.value?.focus()
})
</script>

<template>
  <form class="gls" novalidate @submit.prevent="submit" @keydown.esc.stop="emit('cancel')">
    <UiField :label="t('envs.instance.gitlabServer')" :for="id" :error="touched ? problem : null">
      <div class="gls__row">
        <UiInput :id="id" ref="input" v-model="value" class="m-grow" placeholder="gitlab.example.com" autocomplete="off" autocapitalize="off" spellcheck="false" />
        <UiButton variant="ghost" @click="emit('cancel')">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton type="submit">{{ t('common.actions.signIn') }}</UiButton>
      </div>
    </UiField>
    <div class="gls__known">
      <UiButton v-for="h in known" :key="h" variant="ghost" size="sm" @click="emit('pick', h)">{{ h }}</UiButton>
    </div>
  </form>
</template>

<style scoped>
.gls { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; }
.gls__row { display: flex; gap: 8px; }
.gls__known { display: flex; flex-wrap: wrap; margin-left: -8px; }
</style>
