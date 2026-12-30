<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import Icon from '../ui/Icon.vue'
import { troubleOf, useReconnect } from './connection.ts'
import { shell } from './strings.ts'

/**
 * One line over a page: that its planner server cannot be reached or does not let this computer in, what becomes of the
 * changes, and the way on. `collectionId` left out: over Home, where shared pages are listed.
 */
const props = defineProps<{ collectionId?: string }>()
const planner = usePlanner()
const { store, server, mango } = planner
const { Button } = mango.ui.components

const status = computed(() => (props.collectionId ? store.statusOf(props.collectionId) : null))
/** Of the server, and it matters here: a page on this computer has nothing to do with it. */
const shared = computed(() => !props.collectionId || store.placeOf(props.collectionId) !== 'local')
const trouble = computed(() => (shared.value ? troubleOf(planner) : null))

// A connection that is back in a moment is not worth a line that moves everything.
const PATIENCE = 2000
const late = ref(server?.state.value === 'offline' && Date.now() - (server.away.value ?? Date.now()) > PATIENCE)
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => server?.state.value, (state) => {
  clearTimeout(timer)
  if (state !== 'offline') late.value = false
  else if (!late.value) timer = setTimeout(() => { late.value = true }, PATIENCE)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(timer))

const note = computed(() => {
  const t = trouble.value
  if (t) return server!.state.value === 'offline' && !late.value ? null : t
  const s = status.value
  if (!s?.readonly) return null
  return { icon: 'lock', title: shell.readonly, body: s.message || shell.readonlyBody, action: null }
})
const { busy, run } = useReconnect(planner)
</script>

<template>
  <div v-if="note" class="pl-note" role="status">
    <Icon :name="note.icon" /><span><b>{{ note.title }}</b> {{ note.body }}</span>
    <component :is="Button" v-if="note.action" size="sm" class="pl-note__act" :loading="busy" @click="run">{{ note.action }}</component>
  </div>
</template>
