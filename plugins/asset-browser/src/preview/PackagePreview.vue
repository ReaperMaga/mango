<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { formatSize } from '../ui/format.ts'
import { useHost } from '../ui/host.ts'
import type { PackageListing } from '../unity/package.ts'
import PackageTree from '../unity/PackageTree.vue'
import { strings } from '../unity/strings.ts'
import { treeOf, type Tree } from '../unity/tree.ts'
import type { KindEvents, KindProps } from './file.ts'

/** What is in a Unity package, with the pictures Unity made of it. */
const props = defineProps<KindProps>()
const emit = defineEmits<KindEvents>()
const { Button, Search } = useHost().components

const SEARCH_FROM = 15
const listing = shallowRef<PackageListing | null>(null)
const tree = shallowRef<Tree | null>(null)
const query = ref('')
const searching = computed(() => props.mode === 'page' && (tree.value?.files.length ?? 0) >= SEARCH_FROM)
watch(searching, (on) => { if (!on) query.value = '' })

function open() {
  const { file } = props
  if (!file.listing) return
  query.value = ''
  listing.value = file.listing
  tree.value = treeOf(file.listing.files)
  emit('ready', file, { files: file.listing.files.length })
}
onMounted(open)
watch(() => props.file, open)
</script>

<template>
  <div class="ab-kind">
    <div class="ab-stage ab-pack">
      <component :is="Search" v-if="searching" v-model="query" class="ab-pack__find" :label="strings.find" />
      <PackageTree v-if="tree" class="ab-pack__tree" :tree="tree" :query="query" :label="strings.list(file.name)" :nothing="query ? strings.nothingFound : strings.empty" />
    </div>
    <footer class="ab-foot">
      <span v-if="listing" class="m-cut tabular ab-pack__sum">{{ strings.files(listing.files.length) }} · {{ strings.unpacked(formatSize(listing.bytes)) }}</span>
      <component :is="Button" v-if="importable && listing?.files.length" size="sm" @click="emit('import')">{{ strings.importFrom }}</component>
    </footer>
  </div>
</template>

<style scoped>
.ab-pack { display: flex; flex-direction: column; }
.ab-pack__find { flex: none; margin: 8px 8px 0; }
.ab-pack__tree { flex: 1; }
.ab-pack__sum { flex: 1; }
</style>
