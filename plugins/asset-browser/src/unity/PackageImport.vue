<script setup lang="ts">
/**
 * Importing Unity packages: the question when files that are added have packages among them, and the dialog that chooses what comes
 * out of one. The shell places this once per tab, beside its other dialogs, and calls two things:
 *
 *   <PackageImport ref="packages" :ask="ask" />        `ask`: the question for names that are taken, as `store.uploads.add` takes it
 *
 *   packages.value.add(key, folder, files)             in place of `store.uploads.add(key, folder, files, ask)`, wherever files come
 *                                                      from. Without a package among them it is just that. Rejects as `add` does.
 *   packages.value.open(key, entry, folder?)           "Import files…" of a package in a collection, for those who may edit it. Into
 *                                                      `folder`, or beside the package.
 *
 * Both answer with how many files are on their way, 0 when the person changed their mind. `isPackage(name)` in `package.ts` says
 * where the menu has that row, `strings.importFrom` in `strings.ts` what it is called. `FilePreview` shows the same button when it
 * is given `:importable`, and emits `import`.
 */
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useAssets } from '../context.ts'
import type { UploadFile } from '../data/source.ts'
import type { Entry } from '../model.ts'
import { META } from '../store/companions.ts'
import type { AskTaken } from '../store/index.ts'
import { unpackFiles } from './files.ts'
import ImportDialog from './ImportDialog.vue'
import { isPackage, type PackageFile, type PackageInput, type PackageListing } from './package.ts'
import { strings } from './strings.ts'

const props = defineProps<{ ask: AskTaken }>()
const { host, store } = useAssets()
const { Button, Dialog } = host.components

/** One after the other: files can be dropped while a dialog is open. */
let last: Promise<unknown> = Promise.resolve()
function inTurn<T>(what: () => Promise<T>): Promise<T> {
  const mine = last.then(what)
  last = mine.catch(() => {})
  return mine
}

/* ---- packages among files that are added */

type Answer = 'import' | 'keep' | null
const question = shallowRef<{ names: string[]; rest: number; answer(a: Answer): void } | null>(null)
/** What the dialog says while it goes away. */
const asked = shallowRef<{ names: string[]; rest: number }>({ names: [''], rest: 0 })
const askWhat = (names: string[], rest: number) => new Promise<Answer>((done) => {
  asked.value = { names, rest }
  question.value = { names, rest, answer: (a) => { question.value = null; done(a) } }
})

function add(key: string, folder: string | null, files: readonly UploadFile[]): Promise<number> {
  const packages = files.filter(f => isPackage(f.name))
  if (!packages.length) return store.uploads.add(key, folder, files, props.ask)
  return inTurn(async () => {
    // What Unity knows of the package file itself is of no use without it.
    const theirs = new Set(packages.map(p => `${p.folder}/${p.name}${META}`.toLowerCase()))
    const rest = files.filter(f => !isPackage(f.name) && !theirs.has(`${f.folder}/${f.name}`.toLowerCase()))
    const answer = await askWhat(packages.map(p => p.name), rest.filter(f => !f.name.toLowerCase().endsWith(META)).length)
    if (answer === null) return 0
    if (answer === 'keep') return store.uploads.add(key, folder, files, props.ask)
    let count = rest.length ? await store.uploads.add(key, folder, rest, props.ask) : 0
    for (const p of packages) count += await choose(key, folder, p, p.folder)
    return count
  })
}

function open(key: string, entry: Entry, folder: string | null = entry.parent): Promise<number> {
  return inTurn(() => choose(key, folder, store.content.pieces(key, entry)))
}

/* ---- choosing what is imported */

interface Choosing { key: string; parent: string | null; below: string; input: PackageInput; place: string[]; done(count: number): void }
const choosing = shallowRef<Choosing | null>(null)
/** Kept while the dialog goes away, and dropped with it: a listing can be large. */
const input = shallowRef<PackageInput | null>(null)
const place = computed(() => choosing.value?.place ?? [])
const hidden = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)

function choose(key: string, parent: string | null, from: PackageInput, below = ''): Promise<number> {
  const names = [store.collectionOf(key)?.name ?? '', store.contentsOf(key)?.folderPath(parent) ?? '', below]
  return new Promise((done) => {
    hidden.value = busy.value = false
    error.value = null
    input.value = from
    choosing.value = { key, parent, below, input: from, place: names.join('/').split('/').filter(Boolean), done }
  })
}
function finish(count: number) {
  const c = choosing.value
  choosing.value = null
  input.value = null
  c?.done(count)
}

/** Making its folders on a server can take a moment: then the dialog says so. */
const AGAIN = 400
async function take(listing: PackageListing, chosen: PackageFile[]) {
  const c = choosing.value
  if (!c || busy.value) return
  busy.value = true
  error.value = null
  const { files, unpacker } = unpackFiles(c.input, listing, chosen, c.below)
  let timer: ReturnType<typeof setTimeout> | undefined
  let back = false
  try {
    const count = await store.uploads.add(c.key, c.parent, files, async (taken, of) => {
      // Two dialogs would both hear Escape.
      hidden.value = true
      const answer = await props.ask(taken, of)
      back = answer === null
      if (!back) timer = setTimeout(() => { hidden.value = false }, AGAIN)
      return answer
    })
    if (!count) unpacker.close()
    if (!back) return finish(count)
  } catch (e) {
    unpacker.close()
    error.value = e instanceof Error ? e.message : String(e)
    host.log(`Importing ${c.input.name}`, e)
  } finally {
    clearTimeout(timer)
    busy.value = false
  }
  // What was ticked is still ticked.
  hidden.value = false
}
onBeforeUnmount(() => { question.value?.answer(null); finish(0) })

defineExpose({ add, open })
</script>

<template>
  <component :is="Dialog" :open="question !== null" :title="strings.askTitle(asked.names.length, asked.names[0]!)" :width="480" @close="question?.answer(null)">
    <p class="ab-ask">{{ strings.askBody }}<template v-if="asked.rest">{{ ' ' }}{{ strings.askRest(asked.rest) }}</template></p>
    <template #footer>
      <component :is="Button" @click="question?.answer('keep')">{{ strings.keep(asked.names.length) }}</component>
      <component :is="Button" variant="primary" data-autofocus @click="question?.answer('import')">{{ strings.importThem(asked.names.length) }}</component>
    </template>
  </component>
  <ImportDialog :open="choosing !== null && !hidden" :input="input" :place="place" :busy="busy" :error="error" @close="finish(0)" @import="take" />
</template>

<style scoped>
.ab-ask { color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); text-wrap: pretty; }
</style>
