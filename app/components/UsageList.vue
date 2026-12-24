<script setup lang="ts">
import { ExternalLink } from 'lucide-vue-next'
import { useUsage } from '~/stores/usage'
import { useEnvironments } from '~/stores/environments'
import { AGENTS, isProvider, type AgentId } from '~/types/chat'
import { useProviders } from '~/stores/providers'
import { openExternal } from '~/composables/useBackend'
import { siteOf } from '~/utils/providers'
import { formatLocale } from '~/i18n'
import { parseEnvPath } from '~/utils/envPath'
import { useNow } from '~/utils/time'
import { limitLabel } from '~/utils/usageSummary'

/**
 * Each agent's plan limits (the 5-hour and weekly windows, any per-model limit) and when each
 * starts over, as the CLI reports them: a line each over a bar of what is used, both in their colour once it runs short.
 * Whoever shows it asks the store to read (`useUsage().refreshReadable()`).
 */
const emit = defineEmits<{ 'sign-in': [agent?: AgentId] }>()

const { t } = useI18n()
const usage = useUsage()
const now = useNow(15_000)

const providers = useProviders()
/**
 * Only agents whose plan could be read: one not installed, signed out or out of reach is left out
 * (its sign-in lives in Settings > Agents). Before the first answer, one placeholder while reads run.
 */
const ids = computed(() => usage.shown)

/** Where a provider's plan is managed, its balance topped up, or an agent's usage console opened. */
function manage(id: AgentId): { url: string; site: string; topUp: boolean; label?: string } | null {
  if (id === 'opencode') {
    const url = usage.entries[id].usage?.url
    return url ? { url, site: siteOf(url), topUp: false, label: t('agents.cli.openConsole') } : null
  }
  const info = isProvider(id) ? providers.info(id) : null
  return info?.manageUrl ? { url: info.manageUrl, site: siteOf(info.manageUrl), topUp: info.billing === 'tokens' } : null
}

/** Quiet until it runs short, as at the sidebar's foot. */
const level = (percent: number) => (percent >= 100 ? 'is-fail' : percent >= 80 ? 'is-run' : '')

const clock = (at: number) => new Date(at).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })

/** How far the bar goes: a limit barely touched still shows (the fill's least width), an untouched one is empty. */
const filled = (percent: number) => `${Math.max(0, Math.min(100, percent))}%`

/** "Resets in 2 h 36 min", "Resets Wed 21:00", "Resets 16 Dec". */
function resetText(at: number | null, nowMs: number): string {
  if (at === null) return ''
  const mins = Math.ceil((at - nowMs) / 60_000)
  if (mins <= 0) return t('shell.usage.resetting')
  if (mins < 60) return t('shell.usage.resetsMin', { n: mins })
  if (mins < 24 * 60) return t('shell.usage.resetsHours', { h: Math.floor(mins / 60), m: mins % 60 })
  if (mins < 6 * 24 * 60) return t('shell.usage.resetsAt', { when: `${new Date(at).toLocaleDateString(formatLocale(), { weekday: 'short' })} ${clock(at)}` })
  return t('shell.usage.resetsAt', { when: new Date(at).toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short' }) })
}
const resetTitle = (at: number | null) => (at === null ? undefined : new Date(at).toLocaleString(formatLocale(), { dateStyle: 'full', timeStyle: 'short' }))

/** "today 14:32", or "Wed 14:32" for an older one. */
function whenText(at: number): string {
  const d = new Date(at)
  const today = d.toDateString() === new Date(now.value).toDateString()
  return today ? t('shell.usage.today', { time: clock(at) }) : `${d.toLocaleDateString(formatLocale(), { weekday: 'short' })} ${clock(at)}`
}

/** An environment's agents sign in on its page in Settings > Environments; this computer's where the parent says. */
const envs = useEnvironments()
function signIn(agent?: AgentId) {
  const loc = parseEnvPath(usage.place)
  if (!loc) return emit('sign-in', agent)
  envs.select(loc.hostId, loc.instance)
  envs.openView()
}
</script>

<template>
  <UiStatus v-if="!ids.length && usage.loading" tone="busy">{{ t('shell.usage.readingNow') }}</UiStatus>
  <div v-else-if="!ids.length" class="use__line">
    <span class="m-grow m-second">{{ t('shell.usage.none') }}</span>
    <UiButton @click="signIn()">{{ t('common.actions.signIn') }}</UiButton>
  </div>
  <section v-for="id in ids" :key="id" :aria-busy="usage.entries[id].loading || undefined">
    <header class="use__line use__head">
      <UiAgentIcon :agent="id" />
      <h3 class="m-name">{{ AGENTS[id].name }}</h3>
      <span v-if="usage.entries[id].usage?.plan && !usage.entries[id].error" class="m-small m-quiet">{{ isProvider(id) ? usage.entries[id].usage!.plan : t('shell.usage.plan', { plan: usage.entries[id].usage!.plan! }) }}</span>
      <span v-if="usage.entries[id].simulated" class="m-small m-quiet" :title="t('shell.usage.simulatedTitle')">{{ t('shell.usage.simulated') }}</span>
    </header>
    <template v-if="usage.entries[id].usage">
      <div v-for="w in usage.entries[id].usage!.windows" :key="w.id" class="use__row">
        <span class="m-cut">{{ limitLabel(w) }}</span>
        <span class="m-small m-quiet tabular" :title="resetTitle(w.resetsAt)">{{ resetText(w.resetsAt, now) }}</span>
        <span
          class="use__pct tabular"
          :class="level(w.percent)"
          role="meter"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="Math.round(w.percent)"
          :aria-label="t('shell.usage.meter', { agent: AGENTS[id].name, window: limitLabel(w) })"
        >{{ Math.round(w.percent) }}%</span>
        <span class="use__bar" :class="level(w.percent)" aria-hidden="true"><i v-if="w.percent > 0" :style="{ width: filled(w.percent) }" /></span>
      </div>
      <p v-if="usage.entries[id].usage!.balance" class="use__more tabular" :class="{ 'is-fail': usage.entries[id].usage!.balance!.low }">{{ usage.entries[id].usage!.balance!.text }}</p>
      <p v-if="usage.entries[id].usage!.note" class="use__more m-small m-quiet">{{ usage.entries[id].usage!.note }}</p>
    </template>
    <div v-if="usage.entries[id].resets.length" class="use__line use__more" role="status">
      <div class="m-grow m-small">
        <p v-for="r in usage.entries[id].resets" :key="`${r.windowId}-${r.at}`">
          {{ t('shell.usage.resetEarly', { window: limitLabel({ id: r.windowId, label: r.label }), from: r.from, to: r.to }) }}
          <span class="m-quiet">· {{ t('shell.usage.noticed', { when: whenText(r.at) }) }}</span>
        </p>
      </div>
      <UiButton variant="ghost" size="sm" @click="usage.dismissResets(id)">{{ t('shell.usage.dismiss') }}</UiButton>
    </div>
    <div v-if="usage.entries[id].usage && (usage.entries[id].usage!.connect || manage(id))" class="use__more use__acts">
      <UiButton v-if="usage.entries[id].usage!.connect" variant="ghost" size="sm" @click="signIn(id)">{{ t('shell.usage.connectInSettings') }}</UiButton>
      <UiButton v-if="manage(id)" variant="ghost" size="sm" :title="manage(id)!.url" @click="openExternal(manage(id)!.url)">
        <ExternalLink />{{ manage(id)!.label ?? (manage(id)!.topUp ? t('agents.providers.topUpOn', { site: manage(id)!.site }) : t('agents.subscription.manage', { site: manage(id)!.site })) }}
      </UiButton>
    </div>
  </section>
</template>

<style scoped>
.use__line { display: flex; align-items: center; gap: 8px; }
.use__head { min-height: var(--h-row); }
.use__head h3 { margin: 0; font-size: inherit; }
.use__row { display: grid; grid-template-columns: minmax(0, 1fr) auto 40px; column-gap: 16px; row-gap: 4px; align-items: center; padding: 4px 0 8px 24px; color: var(--fg-muted); }
.use__pct { color: var(--fg); text-align: right; }
.use__pct.is-run { color: var(--ripe-running-fg); }
.is-fail { color: var(--ripe-error-fg); }
.use__bar { grid-column: 1 / -1; height: 4px; overflow: hidden; border-radius: var(--radius-xs); background: var(--bg-active); }
.use__bar i { display: block; min-width: 4px; height: 100%; border-radius: inherit; background: var(--fg-muted); transition: width var(--dur-med) var(--ease-out); }
.use__bar.is-run i { background: var(--ripe-running); }
.use__bar.is-fail i { background: var(--ripe-error); }
@media (prefers-reduced-motion: reduce) { .use__bar i { transition: none; } }
.use__more { margin: 4px 0 0; padding-left: 24px; }
.use__more p { margin: 0; }
.use__acts { display: flex; flex-wrap: wrap; gap: 8px; }
/* Their text, not their box, stands on the text's edge. */
.use__acts > .btn:first-child { margin-left: -8px; }
</style>
