<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue'
import { PLANNER, type Planner } from '../context.ts'
import type { ServerConnection } from '../data/connection.ts'
import { SERVER } from '../data/routed.ts'
import { strings } from '../strings.ts'

/**
 * Settings > Planner server: connect this computer to a planner server's space, see how the connection is, or end it.
 * The token is only ever sent to the server; once connected it is not shown again.
 */
const props = defineProps<{ planner: Planner; server: ServerConnection }>()
// Outside of the planner's tab: its components still find it.
provide(PLANNER, props.planner)
const { mango, store } = props.planner
const { Button, Field, Input } = mango.ui.components
const s = strings.server

const address = ref('')
const token = ref('')
const error = ref<string | null>(null)
const busy = ref(false)

const url = computed(() => props.server.url.value)
const said = computed(() => props.server.space.value)
const place = computed(() => store.places.value.find(p => p.id === SERVER) ?? null)
const state = computed(() => {
  const status = place.value?.status
  if (!status) return null
  if (!status.online && status.readonly) return { tone: 'bad', text: status.message ?? s.refused }
  if (!status.online) return { tone: 'warn', text: status.message ?? s.offline }
  return { tone: 'good', text: s.connected }
})
const access = computed(() => `${said.value?.role === 'write' ? s.canEdit : s.readOnly} · ${s.collections(onServer.value)}`)

/* ---------- your name */

const me = computed(() => props.server.me.value)
const draft = ref('')
const nameError = ref<string | null>(null)
const renaming = ref(false)
const renamed = ref(false)
// The field follows the name as the server says it, until it is typed in.
watch(() => me.value?.name, (name) => { if (!renaming.value) draft.value = name ?? '' }, { immediate: true })
const changed = computed(() => !!me.value && draft.value.trim() !== '' && draft.value.trim() !== me.value.name)
function typed() {
  nameError.value = null
  renamed.value = false
}
async function rename() {
  if (!changed.value || renaming.value) return
  renaming.value = true
  nameError.value = null
  try {
    nameError.value = await props.server.rename(draft.value)
    if (!nameError.value) {
      draft.value = me.value?.name ?? draft.value.trim()
      renamed.value = true
    }
  } finally {
    renaming.value = false
  }
}
const onServer = computed(() => store.allCollections.value.filter(c => store.placeOf(c.id) === SERVER).length)

async function connect() {
  if (busy.value) return
  busy.value = true
  error.value = null
  try {
    error.value = await props.server.connect(address.value, token.value)
    if (!error.value) {
      address.value = ''
      token.value = ''
    }
  } finally {
    busy.value = false
  }
}

const mangoServer = computed(() => mango.server?.current() ?? null)
const asking = ref(false)
const mangoError = ref<string | null>(null)
async function connectMango() {
  if (asking.value) return
  asking.value = true
  try {
    mangoError.value = await props.server.connectMango()
  } finally {
    asking.value = false
  }
}

async function disconnect() {
  const ok = await mango.ui.confirm({ title: s.disconnectTitle, body: s.disconnectBody, confirmLabel: s.disconnect })
  if (ok) props.server.disconnect()
}
</script>

<template>
  <div class="pl-server">
    <p class="pl-server__intro">{{ s.intro }}</p>

    <template v-if="url">
      <div class="m-set">
        <div>
          <span>{{ said?.space.name ?? s.space }}</span>
          <span class="m-set__s pl-server__url">{{ url }}</span>
        </div>
        <div class="m-set__c"><component :is="Button" @click="disconnect">{{ s.disconnect }}</component></div>
      </div>
      <div class="m-set">
        <div>{{ s.connection }}<span v-if="state && state.tone !== 'good'" class="m-set__s" :class="state.tone === 'warn' ? 'is-wait' : 'is-fail'" role="status">{{ state.text }}</span></div>
        <div class="m-set__c"><span v-if="state?.tone === 'good'" class="is-done" role="status">{{ state.text }}</span></div>
      </div>
      <form class="m-set" :class="{ 'is-stacked': !!me }" @submit.prevent="rename">
        <div>
          <label for="pl-server-name">{{ s.yourName }}</label>
          <span class="m-set__s">{{ me ? s.yourNameHint(said?.space.name ?? s.space) : s.noName }}</span>
        </div>
        <div v-if="me" class="m-set__c pl-server__name">
          <component
            :is="Input"
            id="pl-server-name"
            v-model="draft"
            maxlength="64"
            :invalid="!!nameError"
            aria-describedby="pl-server-name-note"
            @input="typed"
          />
          <component :is="Button" type="submit" :disabled="!changed" :loading="renaming">{{ s.rename }}</component>
        </div>
        <span v-if="nameError || renamed" id="pl-server-name-note" class="m-set__s" :class="nameError ? 'is-fail' : 'is-done'" role="status">{{ nameError ?? s.renamed }}</span>
      </form>
      <div class="m-set">
        <div>{{ s.access }}</div>
        <div class="m-set__c m-second">{{ access }}</div>
      </div>
    </template>

    <template v-if="!url && mangoServer">
      <div class="m-set">
        <div>{{ s.mango(mangoServer.host) }}<span v-if="mangoError" class="m-set__s is-fail" role="alert">{{ mangoError }}</span></div>
        <div class="m-set__c"><component :is="Button" variant="primary" :loading="asking" @click="connectMango">{{ s.connectMango }}</component></div>
      </div>
      <p class="pl-server__or">{{ s.orToken }}</p>
    </template>

    <form v-if="!url" class="pl-server__form" @submit.prevent="connect">
      <component :is="Field" :label="s.address" for="pl-server-address">
        <component :is="Input" id="pl-server-address" v-model="address" type="url" inputmode="url" mono placeholder="https://planner.example.com" />
      </component>
      <component :is="Field" :label="s.token" :hint="s.tokenHint" :error="error" for="pl-server-token">
        <component :is="Input" id="pl-server-token" v-model="token" type="password" mono placeholder="pls_…" :invalid="!!error" />
      </component>
      <div><component :is="Button" :variant="mangoServer ? 'secondary' : 'primary'" type="submit" :loading="busy">{{ s.connect }}</component></div>
    </form>
  </div>
</template>

<style scoped>
/* On Mango's settings page: its text starts at 24. */
.pl-server__intro { max-width: 60ch; margin: 0 0 16px; padding: 0 24px; color: var(--fg-muted); text-wrap: pretty; }
.m-set__s.pl-server__url { font-family: var(--font-mono); font-size: var(--text-code); }
.m-set__s.is-wait { color: var(--ripe-waiting-fg); }
.m-set__s.is-fail { color: var(--ripe-error-fg); }
.m-set__s.is-done { color: var(--ripe-done-fg); }
.m-set .pl-server__name { max-width: 400px; }
.pl-server__or { margin: 16px 0; padding: 0 24px; color: var(--fg-muted); }
.pl-server__form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 0 24px; }
</style>
