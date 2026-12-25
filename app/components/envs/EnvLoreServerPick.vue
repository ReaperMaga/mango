<script setup lang="ts">
import { useLore } from '~/stores/lore'
import { loreUrlFor, normalizeLoreServer } from '~/utils/lore'

/**
 * Which Lore server to sign in to inside an environment: one Mango has saved (at the address that reaches it
 * from there) or one typed here. Emits the cleaned address; the backend checks it again.
 */
const props = defineProps<{ hostId: string }>()
const emit = defineEmits<{ pick: [url: string]; cancel: [] }>()

const { t } = useI18n()
const lore = useLore()
const id = useId()
const value = ref('')
const touched = ref(false)
const input = ref<{ focus: () => void } | null>(null)
const saved = computed(() => (lore.servers ?? []).map(s => ({ id: s.id, name: s.name, url: loreUrlFor(s, props.hostId) })))

const problem = computed(() => {
  if (!value.value.trim()) return t('lore.servers.urlMissing')
  return normalizeLoreServer(value.value) ? null : t('lore.servers.urlBad')
})
function submit() {
  touched.value = true
  const url = normalizeLoreServer(value.value)
  if (!url) {
    input.value?.focus()
    return
  }
  emit('pick', url)
}
onMounted(() => {
  void lore.loadServers()
  input.value?.focus()
})
</script>

<template>
  <form class="lls" novalidate @submit.prevent="submit" @keydown.esc.stop="emit('cancel')">
    <UiField :label="t('envs.lore.title')" :for="id" :error="touched ? problem : null">
      <div class="lls__row">
        <UiInput :id="id" ref="input" v-model="value" class="m-grow" mono placeholder="lore://lore.example.com" autocapitalize="off" spellcheck="false" :invalid="touched && !!problem" />
        <UiButton variant="ghost" @click="emit('cancel')">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton type="submit">{{ t('common.actions.signIn') }}</UiButton>
      </div>
    </UiField>
    <div v-if="saved.length" class="lls__known">
      <UiButton v-for="s in saved" :key="s.id" variant="ghost" size="sm" :title="s.url" @click="emit('pick', s.url)">{{ s.name }}</UiButton>
    </div>
  </form>
</template>

<style scoped>
.lls { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; }
.lls__row { display: flex; gap: 8px; }
.lls__known { display: flex; flex-wrap: wrap; margin-left: -8px; }
</style>
