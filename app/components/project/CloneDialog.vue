<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import type { EnvRemote } from '~/types/ipc'
import { ENV_WORK_DIR, useEnvironments } from '~/stores/environments'
import { useWorkspace } from '~/stores/workspace'
import { GITLAB_COM } from '~/utils/gitHosts'
import { isLoreUrl, parseLoreRepoUrl } from '~/utils/lore'

/**
 * Clone a git repository into a parent folder. git's own progress lines stream
 * in through `clone://progress`; the percentage drives a thin bar. A `lore://server/repository` URL is
 * cloned with the Lore CLI instead (its lines stream the same way, without a percentage).
 * Where: on this computer, or inside an environment, where its own git (and GitHub or GitLab CLI
 * sign-in) does the cloning and reports no progress, only the outcome.
 */
const { t } = useI18n()
const ws = useWorkspace()
const envs = useEnvironments()

const open = computed(() => ws.dialog === 'clone')

const where = ref<EnvRemote | null>(null)
const url = ref('')
/** Kept apart, so switching Where back and forth keeps each place's folder. */
const localParent = ref('')
const remoteParent = ref(ENV_WORK_DIR)
const parentDir = computed({
  get: () => (where.value ? remoteParent.value : localParent.value),
  set: (v: string) => { if (where.value) remoteParent.value = v; else localParent.value = v },
})
const folder = ref('')
const touched = ref(false)
const browsing = ref(false)
const browseDir = ref<string | null>(null)
const browseSelected = ref<string | null>(null)
const place = computed(() => (where.value ? envLabels(where.value.hostId, where.value.instance) : null))

type Phase = 'idle' | 'cloning' | 'error'
const phase = ref<Phase>('idle')
const log = ref<string[]>([])
const percent = ref<number | null>(null)
const stage = ref('')
const error = ref<{ message: string; hint: string } | null>(null)

const tildify = (path: string) => path.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, '~')

function errorText(e: unknown): string {
  if (typeof e === 'string') return e
  if (e instanceof Error) return e.message
  try { return JSON.stringify(e) } catch { return String(e) }
}

/* ---------- URL parsing ---------- */

interface Parsed { url: string; name: string; shorthand: boolean; lore?: boolean }

function parseRepo(raw: string): Parsed | null {
  const s = raw.trim()
  if (!s) return null
  // Lore: lore://host[:port]/repository, cloned with `lore clone`; the folder is the last part.
  if (isLoreUrl(s)) {
    const lore = parseLoreRepoUrl(s)
    return lore ? { url: `${lore.server}/${lore.name}`, name: lore.name.split('/').pop()!, shorthand: false, lore: true } : null
  }
  const nameFrom = (path: string) => path.replace(/\/+$/, '').split(/[/:]/).pop()!.replace(/\.git$/, '')

  // owner/repo shorthand → GitHub over https
  const short = /^([A-Za-z0-9][\w.-]*)\/([\w.-]+?)(?:\.git)?$/.exec(s)
  if (short && !s.includes(':')) {
    return { url: `https://github.com/${short[1]}/${short[2]}.git`, name: short[2]!, shorthand: true }
  }
  // github.com/owner/repo without a scheme → https
  const bare = /^([\w-]+(?:\.[\w-]+)+)\/([\w./~-]+)$/.exec(s)
  if (bare) {
    const name = nameFrom(bare[2]!)
    return name ? { url: `https://${s}`, name, shorthand: true } : null
  }
  // https://, http://, ssh://, git://
  if (/^(?:https?|ssh|git):\/\//i.test(s)) {
    try {
      const u = new URL(s)
      const name = nameFrom(u.pathname)
      if (!u.hostname || !name) return null
      return { url: s, name, shorthand: false }
    } catch {
      return null
    }
  }
  // scp-like ssh: git@github.com:owner/repo(.git)
  const scp = /^[\w.-]+@[\w.-]+:([\w./~-]+)$/.exec(s)
  if (scp) {
    const name = nameFrom(scp[1]!)
    return name ? { url: s, name, shorthand: false } : null
  }
  return null
}

const parsed = computed(() => parseRepo(url.value))
const urlError = computed(() => {
  if (!url.value.trim()) return t('project.clone.urlMissing')
  if (!parsed.value) return isLoreUrl(url.value) ? t('project.clone.urlBadLore') : t('project.clone.urlBad')
  return null
})
const folderError = computed(() => {
  const f = folder.value.trim()
  if (!f) return null
  if (/[/\\]/.test(f)) return t('project.slashes')
  if (f.startsWith('.')) return t('project.dotName')
  return null
})
const parentError = computed(() => {
  const p = parentDir.value.trim()
  if (!p) return t('project.clone.parentMissing')
  if (where.value && !p.startsWith('/')) return t('project.absolutePath')
  if (where.value && p.split('/').includes('..')) return t('project.dotDot')
  return null
})

const shownUrlError = computed(() => (touched.value ? urlError.value : null))

const parent = computed(() => parentDir.value.trim().replace(/(.)[\\/]+$/, '$1'))
const finalName = computed(() => folder.value.trim() || parsed.value?.name || '')
const urlHint = computed(() => {
  if (parsed.value?.shorthand) return t('project.clone.clones', { url: parsed.value.url })
  return where.value || parsed.value?.lore ? undefined : t('project.clone.ownSignIn')
})
/** Where the clone lands: the Clone button's tooltip. */
const into = computed(() => {
  const leaf = finalName.value || 'repo'
  const path = where.value
    ? `${parent.value === '/' ? '' : parent.value || '…'}/${leaf}`
    : `${withTrailingSep(tildify(parent.value || '…'))}${leaf}`
  return `${t('project.clone.into')} ${path}${place.value ? ` ${t('project.clone.intoPlace', { place: place.value.label })}` : ''}`
})
const cloning = computed(() => phase.value === 'cloning')

/* ---------- lifecycle ---------- */

watch(open, async (isOpen) => {
  if (!isOpen) return
  where.value = projectWhere()
  url.value = ''
  folder.value = ''
  touched.value = false
  browsing.value = false
  reset()
  void envs.loadGitlabHosts()
  if (!localParent.value) localParent.value = await call('default_projects_dir').catch(() => '')
}, { immediate: true })

function changeWhere(w: EnvRemote | null) {
  where.value = w
  ws.setWhere(w)
  browsing.value = false
  reset()
}

/* While browsing, Destination follows the folder list. */
watch([browseDir, browseSelected], ([d, s]) => {
  const at = s ?? d
  if (browsing.value && at) remoteParent.value = at
})

function useFolder(path: string) {
  remoteParent.value = path
  browsing.value = false
}

/** The host a clone URL names: the https one with its port (glab's server name), else the bare name. */
function urlHost(u: string): { name: string; host: string } | null {
  let name: string
  let host: string
  if (/^[a-z+]+:\/\//i.test(u)) {
    try {
      const x = new URL(u)
      name = x.hostname
      host = /^https?:/i.test(u) ? x.host : x.hostname
    } catch {
      return null
    }
  } else {
    const scp = /^[\w.-]+@([\w.-]+):/.exec(u)
    if (!scp) return null
    name = host = scp[1]!
  }
  const clean = (h: string) => h.toLowerCase().replace(/^www\./, '')
  return { name: clean(name), host: clean(host) }
}

/**
 * The GitLab server a clone URL points at, the way the backend tells (`is_gitlab_host_in` in
 * gitlab.rs): gitlab.com, a gitlab.* name, or a server Mango knows. Null for anything else.
 */
const gitlabServer = computed(() => {
  const h = parsed.value ? urlHost(parsed.value.url) : null
  if (!h) return null
  const known = envs.gitlabHosts ?? []
  const listed = known.find(k => k === h.host) ?? known.find(k => k.split(':')[0] === h.name)
  if (listed) return listed
  if (h.name === GITLAB_COM || h.name.endsWith('.gitlab.com')) return GITLAB_COM
  return h.name.startsWith('gitlab.') && h.name.split('.').length >= 3 ? h.host : null
})

/** Sign in to the GitLab CLI for that server inside the environment, for private repositories. */
function signInGitLab() {
  const w = where.value
  if (!w || cloning.value || !gitlabServer.value) return
  ws.dialog = null
  envs.openInstance(w.hostId, w.instance, `login-glab:${gitlabServer.value}`)
}

/** Sign in to the GitHub CLI inside the environment (on its page in Settings), for private repositories. */
function signInGitHub() {
  const w = where.value
  if (!w || cloning.value) return
  ws.dialog = null
  envs.openInstance(w.hostId, w.instance, 'login-gh')
}

function reset() {
  phase.value = 'idle'
  log.value = []
  percent.value = null
  stage.value = ''
  error.value = null
}

function close() {
  // git clone has no cancel yet; keep the dialog until it finishes.
  if (cloning.value) return
  ws.dialog = null
}

async function browse() {
  if (where.value) {
    browsing.value = !browsing.value
    return
  }
  const picked = await pickFolder(t('project.clone.chooseDestination'), localParent.value || undefined)
  if (picked) localParent.value = picked
}

/* ---------- progress ---------- */

const PROGRESS = /^(?:remote:\s*)?([A-Za-z ]+?):\s+(\d{1,3})%/

function pushLine(rawLine: string) {
  // git rewrites progress in place with \r; each segment is a state update.
  for (const seg of rawLine.split(/[\r\n]+/)) {
    const line = seg.replace(/\s+$/, '')
    if (!line) continue
    if (parsed.value?.lore) {
      // lore prints whole lines ("Cloned 2/2 files (24 bytes/24 bytes)"): the latest is the stage.
      log.value.push(line)
      if (log.value.length > 6) log.value.splice(0, log.value.length - 6)
      if (!/^\[(?:warn|error)\]/i.test(line) && !/^\s*at /.test(line)) stage.value = line
      continue
    }
    const m = PROGRESS.exec(line)
    const last = log.value[log.value.length - 1]
    const lastKey = last ? PROGRESS.exec(last)?.[1] : undefined
    if (m && lastKey === m[1]) log.value[log.value.length - 1] = line
    else log.value.push(line)
    if (log.value.length > 6) log.value.splice(0, log.value.length - 6)

    if (m) {
      const label = m[1]!.trim()
      const pct = Math.min(100, Number(m[2]))
      // Receiving is the long part; resolving deltas fills the last stretch.
      if (/receiving objects/i.test(label)) { percent.value = Math.round(pct * 0.9); stage.value = t('project.clone.receiving', { percent: pct }) }
      else if (/resolving deltas/i.test(label)) { percent.value = 90 + Math.round(pct * 0.1); stage.value = t('project.clone.resolving', { percent: pct }) }
      else if (/updating files|checking out/i.test(label)) { percent.value = Math.max(percent.value ?? 0, 98); stage.value = `${label} ${pct}%` }
      else if (percent.value === null) stage.value = `${label.replace(/^remote:\s*/i, '')} ${pct}%`
    } else if (/^Cloning into/i.test(line)) {
      stage.value = t('project.clone.connecting')
    }
  }
}

function explain(message: string): { message: string; hint: string } {
  // The backend words Lore's failures itself ("Could not clone …: … did not answer …").
  if (parsed.value?.lore) return { message: message.trim().replace(/\.$/, ''), hint: t('project.clone.hintLore') }
  const lines = message.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const fatal = lines.filter(l => /^(fatal|error):/i.test(l)).pop() ?? lines.pop() ?? message
  const text = fatal.replace(/^(fatal|error):\s*/i, '').replace(/\.$/, '')
  const pretty = text.charAt(0).toUpperCase() + text.slice(1)
  const m = message.toLowerCase()
  let hint = t('project.clone.hintUrl')
  if (m.includes('already exists and is not an empty directory')) hint = t('project.clone.hintExists')
  else if (m.includes('permission denied (publickey)') || m.includes('host key verification failed')) hint = t('project.clone.hintKey')
  else if (m.includes('authentication failed') || m.includes('could not read username')) hint = t('project.clone.hintCredentials')
  else if (m.includes('not found') || m.includes('does not exist')) hint = t('project.clone.hintNotFound')
  else if (m.includes('could not resolve host') || m.includes('unable to access')) hint = t('project.clone.hintNetwork')
  if (where.value && (m.includes('could not read username') || m.includes('authentication failed') || m.includes('terminal prompts disabled'))) {
    hint = t('project.clone.hintEnvCredentials', { place: place.value?.label ?? t('project.clone.theEnvironment') })
  }
  return { message: pretty, hint }
}

async function submit() {
  touched.value = true
  if (cloning.value || urlError.value || folderError.value || parentError.value || !parsed.value) return
  reset()
  phase.value = 'cloning'
  if (where.value) return cloneRemote(where.value, parsed.value.url)
  stage.value = parsed.value.lore ? t('project.clone.connecting') : t('project.clone.starting')
  const jobId = `clone-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  let unlisten: (() => void) | null = null
  try {
    unlisten = await on('clone://progress', (p) => {
      if (p.jobId === jobId) pushLine(p.line)
    })
    const info = await call('git_clone', {
      url: parsed.value.url,
      parent: parent.value,
      name: folder.value.trim() || null,
      jobId,
    })
    percent.value = 100
    phase.value = 'idle'
    await ws.placeProject(info)
  } catch (e) {
    phase.value = 'error'
    error.value = explain(errorText(e))
  } finally {
    unlisten?.()
  }
}

async function cloneRemote(w: EnvRemote, repo: string) {
  stage.value = t('project.clone.cloningIn', { place: place.value?.label ?? t('project.clone.theEnvironment') })
  try {
    const name = finalName.value
    const base = parent.value === '/' ? '' : parent.value
    const dir = await envs.prepareDir(w.hostId, w.instance, `${base}/${name}`, repo)
    percent.value = 100
    phase.value = 'idle'
    await ws.openEnvProject({ ...w, dir }, name)
    // Cloned either way: the dialog is done even when the user chose not to open it.
    ws.dialog = null
  } catch (e) {
    phase.value = 'error'
    error.value = explain(errorText(e))
  }
}

/* A failure can land below the fold in a short window: bring it into view. */
const errorEl = ref<HTMLElement | null>(null)
watch(error, async (e) => {
  if (!e) return
  await nextTick()
  errorEl.value?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <UiDialog :open="open" :title="t('project.clone.title')" :dismissible="!cloning" @close="close">
    <form id="clone-form" class="cl" novalidate @submit.prevent="submit">
      <UiField :label="t('project.clone.url')" for="cl-url" :error="shownUrlError" :hint="urlHint">
        <UiInput id="cl-url" v-model="url" placeholder="https://github.com/owner/repo.git" autocapitalize="off" :disabled="cloning" @blur="url && (touched = true)" />
      </UiField>
      <UiField
        :label="t('project.where')"
        for="cl-where"
        :hint="!place ? undefined : parsed?.lore ? t('project.clone.noteLore', { place: place.label }) : t('project.clone.note', { place: place.label, tool: gitlabServer ? 'GitLab' : 'GitHub' })"
      >
        <template v-if="place && !parsed?.lore" #action>
          <UiButton size="sm" variant="ghost" :disabled="cloning" @click="gitlabServer ? signInGitLab() : signInGitHub()">{{ t('project.clone.signIn', { server: gitlabServer ?? 'GitHub', place: place.label }) }}</UiButton>
        </template>
        <ProjectWhere id="cl-where" :model-value="where" :disabled="cloning" @update:model-value="changeWhere" />
      </UiField>
      <div class="cl__two">
        <UiField :label="t('project.clone.destination')" for="cl-parent" :error="touched ? parentError : null">
          <UiInput id="cl-parent" v-model="parentDir" :disabled="cloning">
            <template #trail>
              <UiIconButton :disabled="cloning" :aria-expanded="where ? browsing : undefined" :label="where && browsing ? t('common.actions.done') : t('project.browse')" @click="browse">
                <Check v-if="where && browsing" /><UiFolderIcon v-else line />
              </UiIconButton>
            </template>
          </UiInput>
        </UiField>
        <UiField :label="t('project.clone.folder')" :note="t('project.optional')" for="cl-folder" :error="folderError">
          <UiInput id="cl-folder" v-model="folder" :placeholder="parsed?.name || 'repo'" autocapitalize="off" :disabled="cloning" />
        </UiField>
      </div>
      <ProjectEnvFolders
        v-if="where && browsing"
        v-model:dir="browseDir"
        v-model:selected="browseSelected"
        :host-id="where.hostId"
        :instance="where.instance"
        :rows="5"
        :choose-label="t('project.use')"
        :disabled="cloning"
        @choose="useFolder"
      />

      <div v-if="phase !== 'idle' || log.length" class="cl__progress">
        <span class="m-cut tabular" :class="phase === 'error' ? 'is-fail' : 'm-second'" aria-live="polite">{{ phase === 'error' ? t('project.clone.failed') : stage }}</span>
        <div
          v-if="phase !== 'error'"
          class="cl__bar"
          :class="{ 'is-open': percent === null }"
          role="progressbar"
          :aria-label="t('project.clone.progress')"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="percent ?? undefined"
        >
          <span :style="percent !== null ? { width: `${percent}%` } : undefined" />
        </div>
        <pre v-if="log.length" class="m-code m-code--in cl__log selectable" :aria-label="t('project.clone.output')">{{ log.join('\n') }}</pre>
      </div>
      <p v-if="error" ref="errorEl" class="cl__error selectable" role="alert"><span class="is-fail">{{ error.message }}.</span> {{ error.hint }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="cloning" :title="cloning ? t('project.clone.wait') : undefined" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="clone-form" :loading="cloning" :title="into">
        {{ cloning ? t('project.clone.cloning') : phase === 'error' ? t('common.actions.retry') : t('project.clone.clone') }}
      </UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.cl { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.cl__two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.cl__progress { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.cl__bar { position: relative; height: 4px; overflow: hidden; border-radius: var(--radius-xs); background: var(--bg-active); }
.cl__bar > span { position: absolute; inset: 0 auto 0 0; border-radius: inherit; background: var(--accent); transition: width var(--dur-med) var(--ease-out); }
.cl__bar.is-open > span { width: 30%; animation: cl-slide 1.2s var(--ease-in-out) infinite; }
@keyframes cl-slide { from { translate: -100% 0; } to { translate: 340% 0; } }
@media (prefers-reduced-motion: reduce) { .cl__bar.is-open > span { animation: none; width: 100%; opacity: 0.35; } }
/* Six lines, so the dialog keeps its height while git talks. */
.cl__log { box-sizing: border-box; height: calc(6 * var(--lh-sm) + 16px); margin: 0; overflow: hidden; white-space: pre; text-overflow: ellipsis; }
.cl__error { margin: 0; color: var(--fg-muted); overflow-wrap: anywhere; }
</style>
