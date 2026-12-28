<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useAssets } from '../context.ts'
import { formatTag } from '../i18n/language.ts'
import { canEdit, type Entry, type Version } from '../model.ts'
import { infoOf } from '../data/shape.ts'
import { formatOf, kindOf } from '../store/index.ts'
import { formatSize, formatTime, measure } from '../ui/format.ts'
import { reasonOf } from './places.ts'
import { strings } from './strings.ts'
import { ago, agoFirst, exactly, useNow } from './when.ts'

/** What is known of a file or a folder, and its earlier versions. */
const props = defineProps<{ collectionKey: string; entry: Entry }>()
const { host, store } = useAssets()
const { Button, Icon, IconButton } = host.components
const now = useNow()

const collection = computed(() => store.collectionOf(props.collectionKey))
const contents = computed(() => store.contentsOf(props.collectionKey))

interface Row { label: string; value: string; title?: string }
const rows = computed<Row[]>(() => {
  const e = props.entry
  const out: Row[] = []
  const add = (label: string, value: string | null | undefined, title?: string) => { if (value) out.push({ label, value, title }) }
  if (e.kind === 'folder') {
    const t = contents.value?.tally(e.id)
    if (t) {
      add(strings.contains, strings.tally(t.files, t.folders) || strings.empty)
      if (t.files) add(strings.size, formatSize(t.bytes))
    }
  } else {
    // Checked once more: another program may have written it.
    const i = infoOf(e.info) ?? {}
    const some = (n: number | undefined) => (n ? n.toLocaleString(formatTag()) : null)
    add(strings.type, strings.kinds[kindOf(e.name)](formatOf(e.name).toUpperCase()))
    add(strings.size, formatSize(e.size))
    if (i.width && i.height) add(strings.dimensions, `${i.width.toLocaleString(formatTag())} × ${i.height.toLocaleString(formatTag())}`)
    if (i.duration) add(strings.length, formatTime(i.duration, i.duration < 10))
    if (i.sampleRate || i.channels) add(strings.sound, strings.soundOf(i.sampleRate ? strings.rate(i.sampleRate) : '', i.channels ? strings.channels(i.channels) : ''))
    add(strings.triangles, some(i.triangles))
    add(strings.vertices, some(i.vertices))
    if ((i.meshes ?? 0) > 1) add(strings.meshes, some(i.meshes))
    add(strings.materials, some(i.materials))
    add(strings.textures, some(i.textures))
    add(strings.bones, some(i.bones))
    add(strings.clips, some(i.clips))
    if (i.extent?.some(n => n > 0)) add(strings.extent, i.extent.map(measure).join(' × '))
  }
  const path = contents.value?.trail(e.parent).map(f => f.name) ?? []
  add(strings.inFolder, path.at(-1) ?? collection.value?.name, [collection.value?.name, ...path].filter(Boolean).join(' / '))
  add(strings.addedBy, e.by)
  if (e.updatedAt) add(strings.changed, agoFirst(e.updatedAt, now.value), exactly(e.updatedAt))
  return out
})

/* ---- versions: asked for once someone sees them, not for every file the arrow keys pass */

const SETTLE = 200
const root = ref<HTMLElement | null>(null)
const seen = ref(false)
const versions = shallowRef<Version[] | null>(null)
const error = ref<string | null>(null)
const busy = ref<string | null>(null)
const history = computed(() => (props.entry.kind === 'file' && props.entry.versions > 1 ? store.sourceOf(props.collectionKey)?.history ?? null : null))
const may = computed(() => !!collection.value && canEdit(collection.value))
let turn = 0
let timer: ReturnType<typeof setTimeout> | undefined

async function read() {
  const mine = ++turn
  error.value = null
  try {
    const list = await history.value!.list(props.collectionKey.slice(props.collectionKey.indexOf(':') + 1), props.entry.id)
    if (mine === turn) versions.value = list
  } catch (e) {
    if (mine === turn) error.value = reasonOf(e)
  }
}
watch(() => [props.collectionKey, props.entry.id, props.entry.version, seen.value, !!history.value] as const, ([key, id], before) => {
  clearTimeout(timer)
  turn++
  // Another version of the same file: the old list stays until the new one is there.
  if (!before || before[0] !== key || before[1] !== id) versions.value = error.value = null
  if (seen.value && history.value) timer = setTimeout(() => void read(), SETTLE)
}, { immediate: true })

const eye = new IntersectionObserver((all) => { seen.value = all.at(-1)!.isIntersecting })
onMounted(() => { if (root.value) eye.observe(root.value) })
onBeforeUnmount(() => {
  eye.disconnect()
  clearTimeout(timer)
  turn++
})

async function restore(v: Version) {
  if (busy.value) return
  busy.value = v.id
  const { collectionKey: key, entry } = props
  const done = await store.restoreVersion(key, entry.id, v.id)
  busy.value = null
  // What was current is a version now, so taking it back is the same again.
  if (done) host.toast({ title: strings.versionBack(entry.name), kind: 'info', action: { label: strings.undo, run: () => void store.restoreVersion(key, entry.id, entry.version) } })
}

async function save(v: Version, at: HTMLElement) {
  const places = host.savePlaces()
  const c = collection.value
  const source = store.sourceOf(props.collectionKey)
  if (!places.length || !c || !source) return
  const entry: Entry = { ...props.entry, version: v.id, size: v.size }
  const to = async (place: (typeof places)[number]) => {
    try {
      const where = await host.save(source, c, [{ entry, folder: '' }], place)
      if (where) host.toast({ title: strings.savedTo(where), kind: 'success' })
    } catch (e) {
      host.toast({ title: strings.saveFailed, body: reasonOf(e), kind: 'error' })
    }
  }
  if (places.length === 1) await to(places[0]!)
  else await host.menu(at, places.map(p => ({ label: p.label, icon: p.icon, onSelect: () => void to(p) })))
}
</script>

<template>
  <div ref="root" class="ab-details">
    <div v-for="r in rows" :key="r.label" class="m-kv" :title="r.title ?? r.value"><span>{{ r.label }}</span><span>{{ r.value }}</span></div>
    <section v-if="history" class="ab-details__versions">
      <div class="m-head"><h3>{{ strings.versions }}</h3><span>{{ entry.versions }}</span></div>
      <p v-if="error" class="m-note" role="alert">
        {{ strings.versionsFailed }}: {{ error }}
        <component :is="Button" variant="ghost" size="sm" @click="read">{{ strings.retry }}</component>
      </p>
      <p v-else-if="!versions" class="m-note" role="status">{{ strings.loading }}</p>
      <ul v-else :aria-label="strings.versions">
        <li v-for="v in versions" :key="v.id" class="m-row m-row--flat is-two" :title="exactly(v.at)">
          <span class="m-row__m">
            <span class="m-row__t"><span class="m-cut">{{ agoFirst(v.at, now) }}</span></span>
            <span class="m-row__s">{{ [v.by, formatSize(v.size)].filter(Boolean).join(' · ') }}</span>
          </span>
          <span class="m-row__e">
            <template v-if="v.current">{{ strings.current }}</template>
            <template v-else>
              <component :is="IconButton" v-if="host.savePlaces().length" :label="strings.saveVersion(ago(v.at, now))" @click="save(v, $event.currentTarget)"><component :is="Icon" icon="download" /></component>
              <component :is="IconButton" v-if="may" :label="strings.restoreVersion(ago(v.at, now))" :disabled="!!busy" :aria-busy="busy === v.id || undefined" @click="restore(v)"><component :is="Icon" icon="rotate-ccw" /></component>
            </template>
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.ab-details { min-width: 0; }
.ab-details__versions { margin-top: 12px; }
.ab-details ul { margin: 0; padding: 0; list-style: none; }
</style>
