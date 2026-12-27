<script setup lang="ts">
import { ref } from 'vue'
import { useAssets } from '../context.ts'
import { keyOf, type PlaceId } from '../model.ts'
import NewCollectionDialog from './NewCollectionDialog.vue'
import { reasonOf, usePlaces } from './places.ts'
import { strings } from './strings.ts'

/** No collection yet: what this is, and the ways to begin. */
const emit = defineEmits<{ made: [key: string] }>()
const { host, store } = useAssets()
const { Icon } = host.components
const { cloud, local, cloudHost, connect } = usePlaces()

const making = ref<PlaceId | null>(null)
const problem = ref<string | null>(null)
let adding = false

function made(key: string) {
  making.value = null
  emit('made', key)
}
/** The folder is all it takes: it has a name already. */
async function fromFolder() {
  if (adding) return
  adding = true
  problem.value = null
  try {
    const dir = await host.pickFolder?.()
    if (!dir) return
    const name = dir.split(/[/\\]/).filter(Boolean).pop() ?? dir
    emit('made', keyOf(await store.createCollection('local', { name, dir })))
  } catch (e) {
    problem.value = reasonOf(e)
  } finally {
    adding = false
  }
}
</script>

<template>
  <div class="ab-start">
    <div class="m-page m-col">
      <header class="m-page__h"><div><h2 class="m-h1">{{ strings.start }}</h2><p>{{ strings.startBody }}</p></div></header>
      <h3 class="m-h2">{{ strings.startWith }}</h3>
      <button v-if="cloud?.online" type="button" class="m-it is-go" @click="making = 'cloud'">
        <component :is="Icon" icon="cloud" />
        <span class="m-name">{{ strings.startCloud }}</span>
        <span class="m-it__d">{{ strings.startCloudHint(cloudHost) }}</span>
      </button>
      <div v-else-if="cloud" class="m-it">
        <component :is="Icon" icon="cloud-off" />
        <span>{{ strings.startCloud }}</span>
        <span class="m-it__d" role="status">{{ cloud.message ?? strings.offline }}</span>
      </div>
      <button v-else-if="connect" type="button" class="m-it is-go" @click="connect()">
        <component :is="Icon" icon="cloud" />
        <span class="m-name">{{ strings.startConnect }}</span>
        <span class="m-it__d">{{ strings.startConnectHint }}</span>
      </button>
      <template v-if="local">
        <button type="button" class="m-it is-go" @click="making = 'local'">
          <component :is="Icon" icon="hard-drive" />
          <span class="m-name">{{ strings.startLocal }}</span>
          <span class="m-it__d">{{ strings.startLocalHint }}</span>
        </button>
        <button v-if="host.pickFolder" type="button" class="m-it is-go" @click="fromFolder">
          <component :is="Icon" icon="folder-open" />
          <span class="m-name">{{ strings.startFolder }}</span>
          <span class="m-it__d">{{ strings.startFolderHint }}</span>
        </button>
      </template>
      <p v-if="problem" class="ab-start__bad" role="alert">{{ problem }}</p>
    </div>
    <NewCollectionDialog :open="!!making" :start="making ?? undefined" @close="making = null" @made="made" />
  </div>
</template>

<style scoped>
.ab-start { flex: 1; min-width: 0; min-height: 0; overflow: auto; container-type: inline-size; }
.m-it { padding-block: 8px; }
.m-it__d { text-wrap: pretty; }
.m-it:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.ab-start__bad { margin: 8px 0 0; padding: 0 24px 0 48px; color: var(--ripe-error-fg); overflow-wrap: anywhere; }
@container (max-width: 560px) {
  .m-it { grid-template-columns: 16px minmax(0, 1fr); }
  .m-it__d { grid-column: 2; }
}
</style>
