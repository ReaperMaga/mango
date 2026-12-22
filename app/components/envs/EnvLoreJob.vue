<script setup lang="ts">
import { useEnvJobs } from '~/stores/envJobs'
import EnvLog from './EnvLog.vue'

/** What is being done to a Lore server (its setup, its people), in its terminal: passwords are typed on the server. */
const props = defineProps<{ place: string }>()

const { t } = useI18n()
const jobs = useEnvJobs()
const job = computed(() => jobs.job(props.place, 'lore'))
</script>

<template>
  <div v-if="job" class="ljob">
    <div class="ljob__h">
      <span class="m-grow" role="status">
        <UiStatus :tone="job.phase === 'running' ? 'busy' : job.phase === 'done' ? 'good' : 'bad'">{{ job.phase === 'failed' ? t('lore.machine.failed') : job.phase === 'done' ? t('common.actions.done') : job.label }}</UiStatus>
      </span>
      <UiButton v-if="job.phase === 'running'" variant="ghost" size="sm" @click="jobs.stop(job.id)">{{ t('envs.common.stop') }}</UiButton>
      <template v-else>
        <UiButton variant="ghost" size="sm" @click="jobs.dismiss(job.id)">{{ t('common.actions.close') }}</UiButton>
        <UiButton v-if="job.phase === 'failed'" size="sm" @click="jobs.retry(job.id)">{{ t('common.actions.retry') }}</UiButton>
      </template>
    </div>
    <EnvLog :job="job" ask />
  </div>
</template>

<style scoped>
.ljob { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 8px 24px 16px; }
.ljob__h { display: flex; align-items: center; gap: 8px; min-height: 28px; }
</style>
