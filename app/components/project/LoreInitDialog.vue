<script setup lang="ts">
import type { LoreInitInfo } from '~/types/ipc'
import { useGit } from '~/stores/git'
import { useLore } from '~/stores/lore'
import { useWorkspace } from '~/stores/workspace'
import { loreIgnoreFrom, loreIgnoreProblem } from '~/utils/loreIgnore'

/**
 * Turn an existing local project folder into a Lore repository (`lore_init`): a server (or this computer
 * only), the repository's name and, when the folder has none, a `.loreignore` made from its `.gitignore`
 * and Unity VCS's `ignore.conf` (or a Unity template), shown to edit or leave out before it is written.
 * Its files stay as they are and show as new changes. Opened through `lore.initFor`.
 */
const { t } = useI18n()
const ws = useWorkspace()
const lore = useLore()
const git = useGit()

const target = computed(() => lore.initFor)
const open = computed(() => !!target.value)

const info = ref<LoreInitInfo | null>(null)
const infoError = ref<string | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)
const touched = ref(false)

const loreServer = ref<string | null>(null)
const repoName = ref('')
const loreFields = ref<{ problem: string | null; focus: () => void } | null>(null)
const writeIgnore = ref(false)
const ignoreText = ref('')

function errorText(e: unknown): string {
  if (typeof e === 'string') return e
  if (e instanceof Error) return e.message
  try { return JSON.stringify(e) } catch { return String(e) }
}

watch(target, async (now) => {
  if (!now) return
  info.value = null
  infoError.value = null
  busy.value = false
  error.value = null
  touched.value = false
  repoName.value = ''
  writeIgnore.value = false
  ignoreText.value = ''
  try {
    const read = await call('lore_init_info', { path: now.path })
    if (lore.initFor !== now) return
    info.value = read
    if (!read.loreignore) {
      ignoreText.value = loreIgnoreFrom({
        gitignore: read.gitignore,
        plasticIgnore: read.plasticIgnore,
        git: read.gitHere,
        plastic: read.plasticHere,
        unity: read.unity,
      })
      writeIgnore.value = !!ignoreText.value
    }
  } catch (e) {
    if (lore.initFor === now) infoError.value = errorText(e).replace(/\.$/, '')
  }
}, { immediate: true })

/* ---------- where the folder stands now ---------- */

/** Already Lore, here or above: nothing to do. */
const already = computed(() => (info.value?.vcs === 'lore' ? info.value.vcsRoot : null))
const notice = computed<string | null>(() => {
  const i = info.value
  if (!i || already.value) return null
  if (i.gitHere) return t('project.loreInit.gitHere')
  if (i.plasticHere) return t('project.loreInit.plasticHere')
  if (i.vcs === 'git' && i.vcsRoot) return t('project.loreInit.insideGit', { root: i.vcsRoot })
  if (i.vcs === 'plastic' && i.vcsRoot) return t('project.loreInit.insidePlastic', { root: i.vcsRoot })
  return null
})

/* ---------- the ignore file ---------- */

const ignoreProblem = computed(() => {
  if (!writeIgnore.value) return null
  const p = loreIgnoreProblem(ignoreText.value)
  return p ? t('project.loreInit.ignoreProblem', { line: p.line }) : null
})
const dropped = computed(() => ignoreText.value.split('\n').filter(l => l.startsWith('# Dropped')).length)
const ignoreRows = computed(() => Math.min(12, Math.max(6, ignoreText.value.split('\n').length)))
const ignoreSources = computed(() => {
  const i = info.value
  if (!i) return null
  if (i.plasticIgnore?.trim() && i.gitignore?.trim()) return t('project.loreInit.fromBoth')
  if (i.plasticIgnore?.trim()) return t('project.loreInit.fromPlastic')
  if (i.gitignore?.trim()) return t('project.loreInit.fromGit')
  if (i.unity) return t('project.loreInit.fromUnity')
  return null
})

/* ---------- create ---------- */

const ignoreEl = ref<{ focus: () => void } | null>(null)
const errorEl = ref<HTMLElement | null>(null)
watch(error, async (e) => {
  if (!e) return
  await nextTick()
  errorEl.value?.scrollIntoView({ block: 'nearest' })
})

const canCreate = computed(() => !!info.value && !already.value)

function close() {
  if (busy.value) return
  lore.initFor = null
}

async function submit() {
  const at = target.value
  touched.value = true
  error.value = null
  if (!at || !canCreate.value || busy.value) return
  if (loreFields.value?.problem) {
    loreFields.value.focus()
    return
  }
  if (ignoreProblem.value) {
    ignoreEl.value?.focus()
    return
  }
  busy.value = true
  try {
    await call('lore_init', {
      path: at.path,
      lore: { server: loreServer.value, repository: repoName.value.trim() },
      ignore: writeIgnore.value && ignoreText.value.trim() ? ignoreText.value : null,
    })
    lore.initFor = null
    await git.refresh(at.path)
    if (ws.activeProjectPath === at.path) ws.openTool('changes')
  } catch (e) {
    error.value = errorText(e).replace(/\.$/, '')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UiDialog :open="open" :title="t('project.loreInit.title')" :dismissible="!busy" @close="close">
    <form v-if="target" id="lore-init-form" class="li" novalidate @submit.prevent="submit">
      <p class="m-second" :title="target.path">
        <i18n-t keypath="project.loreInit.intro" scope="global"><template #name><span class="m-name">{{ target.name }}</span></template></i18n-t>
      </p>
      <p v-if="infoError" class="is-fail selectable" role="alert">{{ t('project.loreInit.readFailed') }} {{ infoError }}.</p>
      <p v-else-if="!info" class="m-quiet">{{ t('project.loreInit.reading') }}</p>
      <p v-else-if="already" role="status">{{ already === target.path ? t('project.loreInit.already') : t('project.loreInit.insideLore', { root: already }) }}</p>

      <template v-if="info && !already">
        <p v-if="notice" :class="info.gitHere ? 'is-wait' : 'm-second'" role="note">{{ notice }}</p>
        <ProjectLoreFields ref="loreFields" v-model:server="loreServer" v-model:repository="repoName" :project-name="target.name" :touched="touched" :disabled="busy" @leave="lore.initFor = null" />

        <UiField
          :label="t('project.loreInit.ignore')"
          :error="ignoreProblem"
          :hint="info.loreignore ? t('project.loreInit.ignoreKept', { file: '.loreignore' }) : !writeIgnore ? (ignoreText ? t('project.loreInit.ignoreSkipped') : t('project.loreInit.ignoreNone')) : [ignoreSources, t('project.loreInit.ignoreHint'), dropped ? t('project.loreInit.ignoreDropped', dropped) : ''].filter(Boolean).join(' ')"
        >
          <div v-if="!info.loreignore" class="li__ignore">
            <UiCheckbox v-model="writeIgnore" :label="t('project.loreInit.ignoreWrite', { file: '.loreignore' })" :disabled="busy" />
            <UiTextarea
              v-if="writeIgnore"
              ref="ignoreEl"
              v-model="ignoreText"
              mono
              :rows="ignoreRows"
              :invalid="!!ignoreProblem"
              :aria-label="t('project.loreInit.ignoreLabel')"
              autocapitalize="off"
              wrap="off"
              :disabled="busy"
              placeholder="/Build/"
            />
          </div>
        </UiField>
      </template>
      <p v-if="error" ref="errorEl" class="is-fail selectable" role="alert">{{ t('project.loreInit.failed') }} {{ error }}.</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="busy" @click="close">{{ already ? t('common.actions.close') : t('common.actions.cancel') }}</UiButton>
      <UiButton v-if="!already" variant="primary" type="submit" form="lore-init-form" :loading="busy" :disabled="!canCreate">{{ busy ? t('project.new.creating') : t('project.loreInit.create') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.li { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.li p { margin: 0; overflow-wrap: anywhere; text-wrap: pretty; }
.li__ignore { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
</style>
