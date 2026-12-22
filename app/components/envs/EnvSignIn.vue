<script setup lang="ts">
import { Check, Copy, ExternalLink } from 'lucide-vue-next'
import { openExternal } from '~/composables/useBackend'
import { type EnvAt, loginName, signIn } from '~/composables/envActions'
import { type EnvJob, useEnvJobs } from '~/stores/envJobs'
import { copyText } from '~/utils/clipboard'
import { pageName } from '~/utils/envSignIn'
import EnvGitlabServer from './EnvGitlabServer.vue'
import EnvLog from './EnvLog.vue'

/**
 * A sign-in under its tool's row, always the same shape: what to do, the one thing to press, what happens next. The CLI
 * runs its own sign-in inside the environment; this reads its page and code (utils/envSignIn.ts) and hands back a code
 * that is pasted. A CLI that asks in the terminal gets the terminal. Mango never sees a password.
 */
const props = defineProps<{ at: EnvAt; job: EnvJob }>()

const { t } = useI18n()
const jobs = useEnvJobs()
const s = computed(() => props.job.signIn)
const page = computed(() => pageName(s.value?.link ?? null))
const name = computed(() => loginName(props.job.tool!))

const root = ref<HTMLElement | null>(null)
const code = ref('')
const codeInput = ref<{ focus: () => void } | null>(null)
const opened = ref(false)
const copied = ref(false)
const output = ref(false)
const other = ref(false)
watch(() => props.job.id, () => { code.value = ''; opened.value = false; output.value = false; other.value = false })

async function copyCode() {
  if (!s.value?.code || !(await copyText(s.value.code))) return
  copied.value = true
  setTimeout(() => { copied.value = false }, 1600)
}
async function openPage() {
  if (!s.value?.link) return
  if (s.value.code) await copyCode()
  opened.value = true
  openExternal(s.value.link).catch(() => { output.value = true })
  if (s.value.wantsCode) codeInput.value?.focus()
}
function sendCode() {
  if (!code.value.trim() || !s.value) {
    codeInput.value?.focus()
    return
  }
  s.value.sent = true
  jobs.write(props.job.id, `${code.value.trim()}\r`)
  code.value = ''
}

/** The page is known: the keyboard goes to the button, unless the user is somewhere else. */
watch(() => s.value?.link, async (link, before) => {
  if (!link || before) return
  await nextTick()
  const a = document.activeElement
  if (!a || a === document.body || root.value?.parentElement?.contains(a)) root.value?.querySelector<HTMLElement>('.btn--primary')?.focus({ preventScroll: true })
}, { immediate: true })
onMounted(() => root.value?.scrollIntoView({ block: 'nearest' }))
</script>

<template>
  <div ref="root" class="sign">
    <EnvGitlabServer v-if="other" @pick="h => signIn(at, 'glab', h)" @cancel="other = false" />
    <EnvLog v-else-if="job.typed" :job="job" ask />
    <template v-else>
      <p v-if="!s?.link" class="sign__say"><span class="is-run">{{ t('envs.sign.starting', { name }) }}</span></p>
      <template v-else-if="s.wantsCode">
        <p class="sign__say">{{ t('envs.sign.paste', { page }) }}</p>
        <form class="sign__f" @submit.prevent="sendCode">
          <UiButton :variant="opened ? 'secondary' : 'primary'" @click="openPage"><ExternalLink />{{ t('envs.sign.open') }}</UiButton>
          <UiInput ref="codeInput" v-model="code" class="sign__in" mono :placeholder="t('envs.sign.code')" :aria-label="t('envs.sign.code')" :disabled="s.sent" autocomplete="off" spellcheck="false" />
          <UiButton type="submit" :variant="opened ? 'primary' : 'secondary'" :loading="s.sent">{{ t('envs.terminal.continue') }}</UiButton>
        </form>
      </template>
      <template v-else-if="s.code">
        <p class="sign__say">{{ t('envs.sign.enter', { page }) }}</p>
        <div class="sign__f">
          <span class="m-box sign__code">
            <code class="selectable">{{ s.code }}</code>
            <UiIconButton size="sm" :label="t('envs.sign.copy')" @click="copyCode"><Check v-if="copied" /><Copy v-else /></UiIconButton>
          </span>
          <UiButton :variant="opened ? 'secondary' : 'primary'" @click="openPage"><ExternalLink />{{ t('envs.sign.copyOpen') }}</UiButton>
        </div>
      </template>
      <template v-else>
        <p class="sign__say">{{ t('envs.sign.confirm', { page }) }}</p>
        <div class="sign__f">
          <UiButton :variant="opened ? 'secondary' : 'primary'" @click="openPage"><ExternalLink />{{ t('envs.sign.open') }}</UiButton>
        </div>
      </template>
      <div class="sign__n">
        <span v-if="s?.wantsCode && !s.sent">{{ t('envs.sign.own', { name }) }}</span>
        <span v-else-if="opened || s?.sent" class="is-run" role="status">{{ t('envs.sign.waiting', { page }) }}</span>
        <span v-else-if="s?.link">{{ t('envs.sign.after') }}</span>
        <span v-else />
        <button v-if="job.tool === 'glab'" type="button" @click="other = true">{{ t('envs.sign.otherGitlab') }}</button>
        <button type="button" :aria-expanded="output" @click="output = !output">{{ output ? t('envs.terminal.hideOutput') : t('envs.terminal.showOutput') }}</button>
      </div>
      <EnvLog v-if="output" :job="job" :rows="8" />
    </template>
  </div>
</template>

<style scoped>
.sign { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.sign__say { margin: 0; color: var(--fg-muted); }
.sign__f { display: flex; gap: 8px; }
.sign__in { flex: 1; min-width: 0; }
.sign__code { flex: none; width: 176px; justify-content: space-between; }
.sign__code code { font-weight: var(--strong); }
.sign__n { display: flex; gap: 16px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.sign__n > span { flex: 1; min-width: 0; }
.sign__n button { flex: none; color: var(--fg-muted); }
.sign__n button:hover { color: var(--fg); text-decoration: underline; text-underline-offset: 3px; }
.is-run { color: var(--ripe-running-fg); }
</style>
