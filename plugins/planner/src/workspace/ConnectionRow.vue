<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePlanner } from '../context.ts'
import type { Present } from '../data/source.ts'
import { formatTag } from '../i18n/language.ts'
import { hostOf, stateWords, troubleOf, useOffer, useReconnect } from '../shell/connection.ts'
import { everyone, others } from '../shell/presence.ts'
import { shell } from '../shell/strings.ts'
import Icon from '../ui/Icon.vue'
import PeopleStack from '../ui/PeopleStack.vue'
import PersonAvatar from '../ui/PersonAvatar.vue'
import Popover from '../ui/Popover.vue'
import { nodeName } from '../workspace.ts'

/**
 * How it is with the planner server, at the foot of the sidebar: where shared pages are, who you are there, whether
 * your changes have arrived, and who else is online. More of each in a panel. Without a server there is nothing to say,
 * but where Mango Cloud has shared boards for this computer, one click connects them.
 *
 * `saving`: some changes have been on their way for a while. */
const props = defineProps<{ saving: boolean }>()
const planner = usePlanner()
const { store, mango, server } = planner
const { Button } = mango.ui.components
const s = shell.connection

const at = ref<HTMLElement | null>(null)
const url = computed(() => server?.url.value ?? null)
const place = computed(() => store.places.value.find(p => p.id !== 'local') ?? null)
const online = computed(() => everyone(server?.present.value ?? null, server?.people.value ?? null))
const rest = computed(() => others(online.value))
const me = computed(() => server?.me.value ?? null)
const trouble = computed(() => troubleOf(planner))
const since = computed(() => {
  const t = server?.away.value
  return t && server?.state.value === 'offline' ? s.since(new Date(t).toLocaleTimeString(formatTag(), { hour: 'numeric', minute: '2-digit' })) : null
})
const { busy, run } = useReconnect(planner)
const { cloud, busy: asking, connect } = useOffer(planner)

const words = computed(() => stateWords(server?.state.value ?? 'none', store.unsent.value, props.saving))
const names = computed(() => rest.value.map(o => o.person.name).join(', '))

/** Where someone is, as far as this computer can see that page. */
function pageOf(w: Present | undefined) {
  if (!w) return { text: '', id: null }
  if (!w.at) return { text: s.atHome, id: null }
  const node = store.workspace.value.find(c => c.id === w.at!.collectionId)
  return node ? { text: s.at(nodeName(node)), id: node.id } : { text: s.elsewhere, id: null }
}
const rows = computed(() => online.value.map((o) => {
  const { text, id } = pageOf(o.windows[0])
  const devices = [...new Set(o.windows.flatMap(w => (w.device ? [w.device] : [])))]
  return {
    person: o.person,
    detail: [o.person.you ? '' : text, devices.join(', ')].filter(Boolean).join(' · '),
    to: o.person.you ? null : id,
    itemId: o.windows[0]?.at?.itemId,
  }
}))
function go(row: (typeof rows.value)[number]) {
  if (!row.to) return
  at.value = null
  planner.go({ collectionId: row.to, itemId: row.itemId })
}
function settings() {
  at.value = null
  mango.ui.openSettings('server')
}
</script>

<template>
  <template v-if="url && server">
    <button
      type="button"
      class="m-row is-two ws-conn"
      :class="`is-${words.tone}`"
      aria-haspopup="dialog"
      :aria-expanded="!!at"
      @click="at = $event.currentTarget as HTMLElement"
    >
      <Icon :name="words.icon" />
      <span class="m-row__m">
        <span class="m-row__t"><span class="m-cut">{{ place?.label ?? hostOf(url) }}</span></span>
        <span class="m-row__s" role="status"><span class="ws-conn__state">{{ words.text }}</span><template v-if="me && !trouble"> · {{ me.name }}</template></span>
      </span>
      <span class="m-row__e"><PeopleStack :people="rest.map(o => o.person)" :label="s.alsoOnline(names)" /></span>
    </button>
    <Popover v-if="at" :anchor="at" :width="304" :label="s.title" @close="at = null">
      <div class="ws-conn__top">
        <p class="ws-conn__name">{{ place?.label ?? hostOf(url) }}</p>
        <p v-if="place && place.label !== hostOf(url)" class="ws-conn__s selectable">{{ hostOf(url) }}</p>
        <p v-if="me" class="ws-conn__s">{{ s.signedInAs(me.name) }}</p>
      </div>
      <div v-if="trouble" class="ws-conn__trouble">
        <p><b>{{ since ?? trouble.title }}</b> {{ trouble.body }}</p>
        <component :is="Button" v-if="trouble.action" size="sm" :loading="busy" data-autofocus @click="run">{{ trouble.action }}</component>
      </div>
      <template v-else-if="server.present.value">
        <div class="m-head"><b>{{ s.online }}</b></div>
        <component
          :is="row.to ? 'button' : 'div'"
          v-for="row in rows"
          :key="row.person.id"
          :type="row.to ? 'button' : undefined"
          class="m-row ws-conn__person"
          :class="{ 'is-two': row.detail }"
          @click="go(row)"
        >
          <PersonAvatar :person="row.person" />
          <span class="m-row__m">
            <span class="m-row__t"><span class="m-cut">{{ row.person.name }}</span><span v-if="row.person.you" class="ws-conn__you">{{ s.you }}</span></span>
            <span v-if="row.detail" class="m-row__s" :title="row.detail">{{ row.detail }}</span>
          </span>
        </component>
        <p v-if="!rest.length" class="ws-conn__note">{{ s.onlyYou }}</p>
      </template>
      <p v-else-if="server.state.value === 'online' || server.state.value === 'readonly'" class="ws-conn__note">{{ s.notTold }}</p>
      <hr class="ws-conn__line">
      <button type="button" class="m-row" @click="settings"><Icon name="settings-2" /><span>{{ s.settings }}</span></button>
    </Popover>
  </template>
  <button v-else-if="cloud" type="button" class="m-row" :title="s.offerHint(cloud.host)" :disabled="asking" @click="connect">
    <Icon name="cloud" /><span class="m-cut">{{ asking ? s.connecting : s.offer }}</span>
  </button>
</template>

<style scoped>
.ws-conn.is-warn > svg, .ws-conn.is-warn .ws-conn__state { color: var(--ripe-waiting-fg); }
.ws-conn.is-bad > svg, .ws-conn.is-bad .ws-conn__state { color: var(--ripe-error-fg); }
.ws-conn .m-row__e { align-self: center; }
.ws-conn__top { padding: 4px 8px 8px; }
.ws-conn__top p { margin: 0; }
.ws-conn__name { font-weight: var(--strong); overflow-wrap: anywhere; }
.ws-conn__s { font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
.ws-conn__trouble { display: grid; justify-items: start; gap: 8px; padding: 0 8px 8px; font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg-muted); }
.ws-conn__trouble p { margin: 0; text-wrap: pretty; }
.ws-conn__trouble b { display: block; font-weight: var(--strong); color: var(--fg); }
.ws-conn__person { grid-template-columns: 20px minmax(0, 1fr); }
.ws-conn__you { flex: none; font-size: var(--text-xs); color: var(--fg-subtle); }
.ws-conn__note { margin: 0; padding: 4px 8px 8px; font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg-muted); text-wrap: pretty; }
.ws-conn__line { height: 1px; margin: 4px 0; border: 0; background: var(--line-soft); }
</style>
