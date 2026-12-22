<script setup lang="ts">
import { type EnvJob, useEnvJobs } from '~/stores/envJobs'
import LoginTerminal from '~/components/settings/LoginTerminal.vue'

/**
 * What a job says, in a real terminal: links, colours, and answers typed into it. The job goes on when this leaves the
 * page and is here from its beginning when it comes back. `ask`: it wants something typed, so the keyboard goes there.
 */
withDefaults(defineProps<{ job: EnvJob; rows?: number; ask?: boolean }>(), { rows: 12, ask: false })
const jobs = useEnvJobs()
</script>

<template>
  <div class="elog">
    <p v-if="job.hint && job.phase === 'running'" class="elog__hint">{{ job.hint }}</p>
    <div class="elog__box">
      <LoginTerminal :key="job.id" :attach="jobs.source(job.id)" :label="job.label" :rows="rows" :quiet="!ask" />
    </div>
  </div>
</template>

<style scoped>
.elog { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.elog__hint { margin: 0; color: var(--fg-muted); text-wrap: pretty; }
.elog__box { overflow: hidden; border: 1px solid var(--line-soft); border-radius: var(--radius-sm); }
.elog__box:focus-within { border-color: var(--focus-ring); }
</style>
