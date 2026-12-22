<script setup lang="ts">
import { shareDay, shareExpired, useEnvironments } from '~/stores/environments'
import type { EnvJoinPreview } from '~/types/ipc'

/**
 * Join an environment someone shared: paste their link (or arrive here from a
 * `mango://join/…` deep link, already filled in), see what it is before
 * anything is saved, optionally name it, and join. Mango then connects straight
 * into that one environment; no server of the user's own is involved.
 */
const { t } = useI18n()
const envs = useEnvironments()

const open = computed(() => envs.dialog?.kind === 'join')
const raw = ref('')
const name = ref('')
const preview = ref<EnvJoinPreview | null>(null)
const previewError = ref<string | null>(null)
const checking = ref(false)
const joining = ref(false)
const joinError = ref<string | null>(null)

/** Chat apps and mail wrap long lines: whitespace is never part of a link. */
const link = computed(() => raw.value.replace(/\s+/g, ''))

/** The field grows with the link (to six lines), so its start, mango://join/, stays in view. */
const linkRows = computed(() => Math.min(6, Math.max(3, Math.ceil(raw.value.length / 64))))
function showStart(e: ClipboardEvent) {
  const el = e.target as HTMLTextAreaElement
  nextTick(() => { el.scrollTop = 0 })
}

watch(open, (o) => {
  if (!o) return
  raw.value = envs.dialog?.kind === 'join' ? envs.dialog.link : ''
  name.value = ''
  preview.value = null
  previewError.value = null
  joinError.value = null
  joining.value = false
  if (raw.value) check()
}, { immediate: true })

/* ---------- read the link as it is pasted or typed ---------- */

const PREFIX = 'mango://join/'
let seq = 0
let debounce: ReturnType<typeof setTimeout> | undefined
async function check() {
  clearTimeout(debounce)
  const l = link.value
  const mine = ++seq
  joinError.value = null
  // Nothing yet, or still typing the start of one: nothing to say.
  if (!l || (l.length <= PREFIX.length && PREFIX.startsWith(l))) {
    preview.value = null
    previewError.value = null
    checking.value = false
    return
  }
  if (!l.startsWith(PREFIX)) {
    preview.value = null
    previewError.value = t('envs.join.notALink', { prefix: PREFIX })
    checking.value = false
    return
  }
  checking.value = true
  try {
    const p = await envs.joinPreview(l)
    if (mine !== seq) return
    preview.value = p
    previewError.value = null
  } catch (e) {
    if (mine !== seq) return
    preview.value = null
    previewError.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (mine === seq) checking.value = false
  }
}
watch(link, () => {
  if (!open.value) return
  clearTimeout(debounce)
  debounce = setTimeout(check, 250)
})
onBeforeUnmount(() => clearTimeout(debounce))

const expired = computed(() => !!preview.value && shareExpired(preview.value.expiresAt))
const canJoin = computed(() => !!preview.value && !expired.value && !checking.value && !joining.value)

async function submit() {
  if (!canJoin.value) return
  joining.value = true
  joinError.value = null
  try {
    await envs.join(link.value, name.value.trim() || null)
    envs.dialog = null
  } catch (e) {
    joinError.value = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')
  } finally {
    joining.value = false
  }
}

function close() {
  if (!joining.value) envs.dialog = null
}
</script>

<template>
  <UiDialog :open="open" :title="t('envs.home.joinShared')" :width="560" :dismissible="!joining" @close="close">
    <form id="env-join-form" class="f" novalidate @submit.prevent="submit">
      <p class="f__say">{{ t('envs.join.lede') }}</p>
      <UiField :label="t('envs.join.link')" for="jn-link" :error="previewError">
        <UiTextarea id="jn-link" v-model="raw" class="jn__link" mono :rows="linkRows" placeholder="mango://join/…" autocomplete="off" autocapitalize="off" spellcheck="false" :disabled="joining" :aria-invalid="!!previewError || undefined" @keydown.enter.exact.prevent="submit" @paste="showStart" />
      </UiField>

      <!-- what the link leads to, before anything is saved -->
      <p v-if="checking && !preview" class="f__say" role="status"><UiStatus tone="busy">{{ t('envs.join.reading') }}</UiStatus></p>
      <div v-else-if="preview" class="jn__facts" role="status">
        <div class="m-kv"><span>{{ t('envs.tool.title') }}</span><span>{{ preview.instance }}</span></div>
        <div class="m-kv"><span>{{ t('envs.join.sharedFrom') }}</span><span>{{ preview.sharedFrom }}</span></div>
        <div class="m-kv"><span>{{ t('envs.common.connectsTo') }}</span><span>{{ preview.endpoint }}</span></div>
        <div class="m-kv"><span>{{ t('envs.common.accessEnds') }}</span><span :class="{ 'is-wait': expired }">{{ expired ? t('envs.join.expired', { day: shareDay(preview.expiresAt!) }) : preview.expiresAt ? shareDay(preview.expiresAt) : t('envs.common.whenRevoked') }}</span></div>
      </div>
      <p v-if="expired" class="f__say">{{ t('envs.join.expiredNote') }}</p>
      <p v-else-if="preview?.alreadyJoined" class="f__say">{{ t('envs.join.already') }}</p>

      <UiField v-if="preview && !expired" :label="t('envs.common.name')" for="jn-name" :note="t('envs.join.optional')">
        <UiInput id="jn-name" v-model="name" :placeholder="preview.instance" autocomplete="off" spellcheck="false" :disabled="joining" />
      </UiField>
      <p v-if="joinError" class="f__bad selectable" role="alert">{{ t('envs.join.failed', { error: joinError }) }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="joining" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="env-join-form" :loading="joining" :disabled="!canJoin && !joining">{{ t('envs.join.submit') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.f { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.f p { margin: 0; text-wrap: pretty; }
.f__say { color: var(--fg-muted); }
.f__bad { color: var(--ripe-error-fg); font-size: var(--text-xs); line-height: var(--lh-xs); }
.jn__link { word-break: break-all; }
.jn__facts .m-kv { padding: 0; }
.jn__facts .is-wait { color: var(--ripe-waiting-fg); }
</style>
