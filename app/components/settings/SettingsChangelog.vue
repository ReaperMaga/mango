<script setup lang="ts">
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-vue-next'
import { Marked } from 'marked'
import changelogSource from '~~/docs/changelog.md?raw'
import { openExternal } from '~/composables/useBackend'
import { parseChangelog } from '~/utils/changelog'
import { releaseUrl, RELEASES_URL } from '~/utils/releases'
import { safeHtml } from '~/utils/safeHtml'
import { useWorkspace } from '~/stores/workspace'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'

/**
 * Settings > What's new (the changelog, reached from Maintenance and the rail's foot): what changed in each
 * version, newest first, from the same file as the docs site (`docs/changelog.md`, baked into the build).
 * The version you run is marked; the newest entry starts open, the others are one-line rows that open on a click.
 */
const { t } = useI18n()
const ws = useWorkspace()
const crumbs = computed(() => [{ label: t('settings.nav.maintenance'), onClick: () => ws.openSettings('maintenance') }])
const build = useBuildInfo()
const releases = parseChangelog(changelogSource)

/* Opening the changelog, from anywhere, clears the "What's new" dot in the sidebar footer. */
const { markSeen } = useWhatsNew()
onMounted(markSeen)

/** The file is ours, but the text still goes through the allow-list before `v-html`. */
const md = new Marked({ gfm: true, renderer: { html: ({ text }) => text } })
const inline = (text: string) => safeHtml(md.parseInline(text) as string)

const open = reactive(new Set<string>(releases.slice(0, 1).map(r => r.version)))
const toggle = (v: string) => { if (!open.delete(v)) open.add(v) }
/** A click anywhere on a release's line opens or closes it, except on its GitHub link. */
function onHead(e: MouseEvent, v: string) {
  if ((e.target as HTMLElement).closest('.icon-btn')) return
  toggle(v)
}

const isCurrent = (v: string) => v === build.version
const isReleased = (v: string) => /^\d/.test(v)

/** Links in an entry open in the browser, never inside Mango's window. */
function onClick(e: MouseEvent) {
  const a = (e.target as HTMLElement | null)?.closest('a')
  if (!a) return
  e.preventDefault()
  const href = a.getAttribute('href') ?? ''
  if (/^https:\/\//i.test(href)) void openExternal(href)
}
</script>

<template>
  <SettingsSection :title="t('settings.whatsNew')" :description="t('settings.changelog.description')" :crumbs="crumbs">
    <SettingsGroup>
      <div v-for="r in releases" :key="r.version" class="rel" :class="{ 'is-open': open.has(r.version) }" @click="onClick">
        <h3 class="rel__head" @click="onHead($event, r.version)">
          <button type="button" class="rel__toggle" :aria-expanded="open.has(r.version)">
            <span class="rel__version tabular">{{ r.version }}</span>
            <span v-if="isCurrent(r.version)" class="tag">{{ t('settings.changelog.installed') }}</span>
          </button>
          <UiIconButton
            v-if="isReleased(r.version) && open.has(r.version)"
            size="sm"
            :label="t('settings.changelog.release', { version: r.version })"
            @click="openExternal(releaseUrl(r.version))"
          >
            <ExternalLink />
          </UiIconButton>
          <component :is="open.has(r.version) ? ChevronDown : ChevronRight" class="rel__caret" aria-hidden="true" />
        </h3>

        <div v-if="open.has(r.version)" class="rel__body">
          <p v-for="(p, i) in r.intro" :key="i" class="rel__intro" v-html="inline(p)" />
          <section v-for="(g, gi) in r.groups" :key="gi" class="rel__group">
            <h4 v-if="g.title" class="rel__group-title">{{ g.title }}</h4>
            <ul class="rel__items">
              <li v-for="(it, ii) in g.items" :key="ii" v-html="inline(it)" />
            </ul>
          </section>
        </div>
      </div>

      <template #note>
        <i18n-t keypath="settings.changelog.all" tag="span" scope="global">
          <template #link><a :href="RELEASES_URL" class="link" @click.prevent="openExternal(RELEASES_URL)">{{ t('settings.updates.githubReleases') }}</a></template>
        </i18n-t>
      </template>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.rel:first-child { border-top-left-radius: inherit; border-top-right-radius: inherit; }
.rel:last-child { border-bottom-left-radius: inherit; border-bottom-right-radius: inherit; }
.rel:not(.is-open):hover { background: var(--bg-hover); }

.rel__head { display: flex; align-items: center; gap: var(--space-1); margin: 0; padding-right: var(--space-3); }
.rel__toggle {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: 1;
  min-width: 0;
  min-height: 42px;
  padding: 0 var(--space-2) 0 var(--space-4);
  text-align: left;
  border-radius: inherit;
}
.rel.is-open .rel__toggle { min-height: 48px; }
.rel__version { font-size: var(--text-md); font-weight: 600; color: var(--fg); }
.rel:not(.is-open) .rel__version { font-weight: 500; }
.rel__head { cursor: pointer; }
.rel__caret { flex: none; width: 14px; height: 14px; color: var(--fg-faint); }
.tag {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-2xs);
  font-weight: 500;
  color: var(--fg-subtle);
  white-space: nowrap;
}

.rel__body { padding: 0 var(--space-4) var(--space-4); max-width: 72ch; }
.rel__intro { margin: 0 0 var(--space-2); font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.rel__group + .rel__group { margin-top: var(--space-3); }
.rel__group-title { margin: 0 0 var(--space-1); font-size: var(--text-xs); font-weight: 600; color: var(--fg-subtle); }
.rel__items { margin: 0; padding-left: var(--space-4); display: grid; gap: var(--space-1); font-size: var(--text-sm); line-height: var(--leading-normal); color: var(--fg-muted); }
.rel__items li::marker { color: var(--fg-faint); }
.rel__items :deep(strong) { font-weight: 560; color: var(--fg); }
.rel__items :deep(code), .rel__intro :deep(code) {
  font-family: var(--font-mono);
  font-size: 0.92em;
  padding: 0 4px;
  border-radius: var(--radius-xs);
  background: var(--bg-inset);
  color: var(--fg);
}
.rel__items :deep(a), .rel__intro :deep(a) { color: var(--accent-ink); text-underline-offset: 2px; }
.link { color: var(--accent-ink); text-underline-offset: 2px; }
</style>
