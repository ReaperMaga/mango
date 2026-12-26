<script setup lang="ts">
import type { ThreadStatus } from '~/types/chat'
import { type EnvAt, signInAll } from '~/composables/envActions'
import { type EnvNext, stepOf } from '~/composables/envView'
import { useEnvJobs } from '~/stores/envJobs'
import { SURFACE } from '~/utils/surface'
import EnvLog from './EnvLog.vue'

/**
 * The one line on an environment's page that says what is next, with the button that does it, and under it the terminal
 * when the job wants an answer. `log`: it is shown for another reason (the row whose log it is is not on the page).
 */
const props = defineProps<{ at: EnvAt; next: EnvNext; name: string; on: string | null; log?: boolean }>()
const emit = defineEmits<{ log: [] }>()

const { t } = useI18n()
const jobs = useEnvJobs()
const job = computed(() => ('job' in props.next ? props.next.job : null))

const DOT: Record<EnvNext['kind'], ThreadStatus> = { password: 'waiting', answer: 'waiting', setup: 'running', failed: 'error', signing: 'running', sign: 'waiting' }

const say = computed<{ text: string; quiet?: string }>(() => {
  const n = props.next
  switch (n.kind) {
    case 'password': return { text: t('envs.next.password') }
    case 'answer': return { text: t('envs.next.answer', { name: stepOf(n.job).name ?? props.name }) }
    case 'signing': return { text: t('envs.next.signing', { name: n.name }), quiet: n.of > 1 ? t('envs.next.of', { n: n.n, of: n.of }) : undefined }
    case 'sign': return { text: t('envs.next.sign', { names: n.names }) }
    case 'failed':
      if (n.name) return { text: t('envs.next.failed', { name: n.name }) }
      return { text: n.job.kind === 'create' ? t('envs.next.createFailed', { name: props.name }) : n.job.kind === 'machine' ? t('envs.machine.setupFailed') : t('envs.next.setupFailed') }
    case 'setup': {
      const s = stepOf(n.job)
      if (!s.name) {
        if (n.job.kind === 'create') return { text: props.on ? t('envs.next.creating', { name: props.name, host: props.on }) : t('envs.create.creating', { name: props.name }), quiet: t('envs.next.toolsNext') }
        return { text: n.job.kind === 'machine' ? t('envs.next.connecting', { name: props.name }) : t('envs.next.preparing', { name: props.name }) }
      }
      const done = t('envs.next.of', { n: s.n, of: s.of })
      return { text: t(n.job.kind === 'update' ? 'envs.next.updating' : 'envs.next.installing', { name: s.name }), quiet: `${done}. ${t('envs.next.leave')}` }
    }
  }
  return { text: '' }
})
const signLabel = computed(() => {
  if (props.next.kind !== 'sign') return ''
  const n = props.next.tools.length
  return n === 1 ? t('common.actions.signIn') : n === 2 ? t('envs.next.signBoth') : t('envs.next.signAll', { n })
})
/** A machine that does not know the key it is reached with yet: which one to add, where the person can't be expected to know. */
const keyRefused = computed(() => !!SURFACE.keyNote && props.next.kind === 'failed' && props.next.job.kind === 'machine'
  && /Permission denied \(/.test(jobs.source(props.next.job.id).output()))
const asks = computed(() => props.next.kind === 'password' || props.next.kind === 'answer')
</script>

<template>
  <div class="next">
    <div class="m-strip">
      <UiRipenessDot :status="DOT[next.kind]" />
      <span class="m-grow" role="status">{{ say.text }}<span v-if="say.quiet" class="next__quiet">{{ say.quiet }}</span></span>
      <template v-if="next.kind === 'sign'">
        <UiButton variant="primary" @click="signInAll(at, next.tools)">{{ signLabel }}</UiButton>
      </template>
      <template v-else-if="next.kind === 'failed'">
        <UiButton v-if="!next.name" variant="ghost" :aria-expanded="log" @click="emit('log')">{{ log ? t('envs.terminal.hideOutput') : t('envs.terminal.showOutput') }}</UiButton>
        <UiButton variant="ghost" @click="jobs.dismiss(next.job.id)">{{ t('envs.instance.dismiss') }}</UiButton>
        <UiButton variant="primary" @click="jobs.retry(next.job.id)">{{ t('common.actions.retry') }}</UiButton>
      </template>
      <template v-else-if="next.kind !== 'signing'">
        <UiButton v-if="!asks && !stepOf(next.job).name" variant="ghost" :aria-expanded="log" @click="emit('log')">{{ log ? t('envs.terminal.hideOutput') : t('envs.terminal.showOutput') }}</UiButton>
        <UiButton variant="ghost" @click="jobs.stop(next.job.id)">{{ t('envs.common.stop') }}</UiButton>
      </template>
    </div>
    <component :is="SURFACE.keyNote" v-if="keyRefused" refused class="next__log" />
    <EnvLog v-if="job && (asks || log)" class="next__log" :job="job" :ask="asks" />
  </div>
</template>

<style scoped>
.next { margin-bottom: 24px; }
.next__quiet { margin-left: 8px; color: var(--fg-subtle); }
.next__log { margin-top: 8px; }
</style>
