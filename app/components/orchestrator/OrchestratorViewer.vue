<script setup lang="ts">
import { ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import type { RunData, ShotMark } from '~/composables/runWorkspace'
import { useStepWords } from '~/composables/runStepWords'
import { chatImage } from '~/utils/chatImages'
import { graphTitle } from '~/utils/runGraph'
import { MAX_ATTACHMENTS } from '~/utils/attachments'
import { openImage } from '~/utils/imageViewer'
import type { Capture } from '~/utils/runWorkspace'
import { useOverlay } from '~/composables/useOverlay'

/**
 * One picture of the run at a time: before and after, the next one, and marks drawn on it that go to the lead with the
 * next message.
 */
const props = defineProps<{ data: RunData }>()
const ui = runView(props.data.run)
const { t, personaName } = useStepWords(() => props.data)
useOverlay(() => !!ui.shot)

const groups = computed(() => props.data.groups)
const index = computed(() => groups.value.findIndex(g => g.some(s => s.id === ui.shot)))
const group = computed<Capture[]>(() => groups.value[index.value] ?? [])
const shot = computed(() => group.value.find(s => s.id === ui.shot) ?? null)
watch(shot, s => { if (ui.shot && !s) ui.shot = null })
const picture = computed(() => {
  const file = shot.value?.file
  if (!file) return null
  const state = chatImage(file.path, props.data.run.projectPath)
  return state.status === 'ready' ? state.url : file.thumb?.startsWith('data:image/') ? file.thumb : null
})
const step = computed(() => [...props.data.taken].find(([, list]) => list.some(s => s.id === shot.value?.id))?.[0])
const from = computed(() => {
  const s = shot.value
  if (!s) return ''
  const by = props.data.run.personas.find(p => p.id === s.actor)
  return [graphTitle(props.data.run.phases.find(p => p.id === s.phase)?.title), by && personaName(by)].filter(Boolean).join(', ')
    + (s.stale ? ` · ${t('runUI.outdated')}` : '')
})
const sides = computed(() => group.value.length < 2 ? [] : group.value.map((s, i) => ({
  value: s.id, label: group.value.length === 2 ? t(i ? 'runUI.after' : 'runUI.before') : t('runUI.revision', { n: s.revision ?? i + 1 }),
})))
function go(by: number) {
  const next = groups.value[index.value + by]
  if (next) ui.shot = next.at(-1)!.id
}
function show() {
  const id = step.value
  ui.shot = null
  if (id) selectStep(props.data.run, id, { reveal: true })
}

/* ---------- marks ---------- */
const marks = computed<ShotMark[]>(() => (shot.value ? ui.marks[shot.value.id] ?? [] : []))
const draft = ref<Omit<ShotMark, 'text'> | null>(null)
const canMark = computed(() => !!picture.value && canFeedback(props.data.run))
const box = (m: Omit<ShotMark, 'text'>) => ({ left: m.x * 100 + '%', top: m.y * 100 + '%', width: m.width * 100 + '%', height: m.height * 100 + '%' })
const clamp = (n: number) => Math.min(1, Math.max(0, n))
function draw(e: PointerEvent) {
  if (!canMark.value || e.button) return
  const area = e.currentTarget as HTMLElement
  const r = area.getBoundingClientRect()
  const point = (x: PointerEvent) => ({ x: clamp((x.clientX - r.left) / r.width), y: clamp((x.clientY - r.top) / r.height) })
  const a = point(e)
  area.setPointerCapture(e.pointerId)
  area.onpointermove = move => {
    const b = point(move)
    draft.value = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
  }
  area.onlostpointercapture = () => {
    area.onpointermove = area.onlostpointercapture = null
    const m = draft.value
    draft.value = null
    if (m && m.width > 0.01 && m.height > 0.01) add(m)
  }
}
function add(m: Omit<ShotMark, 'text'> = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 }) {
  if (!shot.value) return
  ui.marks[shot.value.id] = [...marks.value, { ...m, text: '' }]
  void nextTick(() => panel.value?.querySelector<HTMLInputElement>('.vw__m > :last-child input')?.focus())
}
function remove(i: number) {
  if (shot.value) ui.marks[shot.value.id] = marks.value.filter((_, k) => k !== i)
}
/** A mark moves with the arrow keys, and grows with Shift. */
function nudge(e: KeyboardEvent, m: ShotMark) {
  const dx = e.key === 'ArrowLeft' ? -0.01 : e.key === 'ArrowRight' ? 0.01 : 0
  const dy = e.key === 'ArrowUp' ? -0.01 : e.key === 'ArrowDown' ? 0.01 : 0
  if (!dx && !dy) return
  e.preventDefault()
  e.stopPropagation()
  if (e.shiftKey) {
    m.width = Math.min(1 - m.x, Math.max(0.02, m.width + dx))
    m.height = Math.min(1 - m.y, Math.max(0.02, m.height + dy))
  } else {
    m.x = Math.min(1 - m.width, Math.max(0, m.x + dx))
    m.y = Math.min(1 - m.height, Math.max(0, m.y + dy))
  }
}
const chosen = computed(() => ui.files.some(f => f.id === shot.value?.file?.id))
const full = computed(() => ui.files.length >= MAX_ATTACHMENTS)
function attach() {
  const s = shot.value
  if (!s?.file) return
  if (!chosen.value) ui.files = [...ui.files, { ...s.file, name: s.title.replace(/[\x00-\x1f/\\]/g, ' ').slice(0, 120).trim() || s.file.name }]
  ui.shot = null
  showRun(props.data.run)
  ui.focus++
}

const panel = ref<HTMLElement>()
let back: Element | null = null
watch(() => !!ui.shot, async on => {
  if (on) { back = document.activeElement; await nextTick(); panel.value?.focus() }
  else if (back instanceof HTMLElement && back.isConnected) back.focus()
}, { immediate: true })
function keys(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.stopPropagation(); ui.shot = null; return }
  if ((e.target as Element).closest('input, [role=radio]')) return
  if (e.key === 'ArrowLeft') go(-1)
  else if (e.key === 'ArrowRight') go(1)
  else if (e.key === 'Tab') trap(e)
}
function trap(e: KeyboardEvent) {
  const all = [...panel.value?.querySelectorAll<HTMLElement>('button:not(:disabled), input') ?? []].filter(x => x.offsetParent)
  const last = e.shiftKey ? all[0] : all.at(-1)
  if (document.activeElement !== last && !(e.shiftKey && document.activeElement === panel.value)) return
  e.preventDefault()
  ;(e.shiftKey ? all.at(-1) : all[0])?.focus()
}
</script>

<template>
  <Teleport to="body">
    <div v-if="shot" class="vw" @mousedown.self="ui.shot = null">
      <section ref="panel" class="vw__p" role="dialog" aria-modal="true" :aria-label="shot.title" tabindex="-1" @keydown="keys">
        <header class="vw__h">
          <div class="vw__t">
            <span class="m-name m-cut" :title="shot.title">{{ shot.title }}</span>
            <button type="button" class="m-small m-quiet m-cut" :title="t('teamUI.view.step')" @click="show">{{ from }}</button>
          </div>
          <UiSegmented v-if="sides.length" :model-value="shot.id" :options="sides" :label="t('runUI.compare')" @update:model-value="ui.shot = $event" />
          <span v-else />
          <div class="vw__n">
            <UiIconButton :label="t('teamUI.view.previous')" :disabled="index <= 0" @click="go(-1)"><ChevronLeft /></UiIconButton>
            <span class="m-small m-quiet tabular" aria-live="polite">{{ t('teamUI.view.of', { n: index + 1, total: groups.length }) }}</span>
            <UiIconButton :label="t('runUI.next')" :disabled="index >= groups.length - 1" @click="go(1)"><ChevronRight /></UiIconButton>
            <UiIconButton class="vw__x" :label="t('common.actions.close')" shortcut="Esc" @click="ui.shot = null"><X /></UiIconButton>
          </div>
        </header>
        <div class="vw__c">
          <div v-if="picture" class="vw__i" :class="{ 'is-markable': canMark }" @pointerdown="draw">
            <img :src="picture" :alt="shot.title" draggable="false">
            <span v-for="(m, i) in marks" :key="i" class="mk" :style="box(m)"><b>{{ i + 1 }}</b></span>
            <span v-if="draft" class="mk" :style="box(draft)" />
          </div>
          <span v-else class="m-quiet">{{ t(shot.file ? 'orchestrator.overview.loadingShot' : 'orchestrator.overview.missingShot') }}</span>
        </div>
        <div v-if="marks.length" class="vw__m">
          <div v-for="(m, i) in marks" :key="i" class="vw__r">
            <button type="button" class="vw__b" :title="t('runUI.moveMark')" :aria-label="`${i + 1}. ${t('runUI.moveMark')}`" @keydown="nudge($event, m)">{{ i + 1 }}</button>
            <UiInput v-model="m.text" :placeholder="t('teamUI.view.change')" :aria-label="t('teamUI.view.mark', { n: i + 1 })" />
            <UiIconButton :label="t('teamUI.view.unmark')" @click="remove(i)"><X /></UiIconButton>
          </div>
        </div>
        <footer class="vw__f">
          <span class="m-grow m-small m-quiet">{{ marks.length ? t('teamUI.view.goes') : canMark ? t('teamUI.view.drag') : '' }}</span>
          <UiButton v-if="canMark" variant="ghost" @click="add()">{{ t('teamUI.view.addMark') }}</UiButton>
          <UiButton v-if="shot.file" @click="openImage([shot.file])">{{ t('teamUI.view.full') }}</UiButton>
          <UiButton v-if="shot.file && canFeedback(data.run)" :variant="marks.length ? 'primary' : 'secondary'" :disabled="full && !chosen" @click="attach">{{ t('teamUI.view.attach') }}</UiButton>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.vw { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; background: var(--scrim); }
.vw__p { display: flex; flex-direction: column; width: min(1080px, calc(100vw - 48px)); height: min(820px, calc(100vh - 64px)); background: var(--bg-raised); border: 1px solid var(--line); border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); outline: 0; }
.vw__h { flex: none; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 16px; height: 56px; padding: 0 11px 0 23px; }
.vw__h :deep(.seg button) { min-width: 72px; }
.vw__t { display: grid; justify-items: start; min-width: 0; }
.vw__t > * { max-width: 100%; }
.vw__t button:hover { color: var(--fg); text-decoration: underline; text-underline-offset: 3px; }
.vw__n { display: flex; align-items: center; justify-content: flex-end; gap: 4px; white-space: nowrap; }
.vw__x { margin-left: 8px; }
.vw__c { flex: 1; display: grid; place-items: center; min-height: 0; margin: 0 23px; padding: 0; background: var(--bg-inset); border: 1px solid var(--line-soft); border-radius: var(--radius-sm); overflow: hidden; container-type: size; }
.vw__i { position: relative; display: grid; touch-action: none; user-select: none; }
.vw__i.is-markable { cursor: crosshair; }
.vw__i img { display: block; max-width: 100cqw; max-height: 100cqh; }
.mk { position: absolute; border: 2px solid var(--ripe-error); border-radius: 3px; background: color-mix(in oklab, var(--ripe-error) 8%, transparent); pointer-events: none; }
.mk b, .vw__b { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--ripe-error); color: var(--bg-canvas); font: var(--strong) var(--text-xs)/1 var(--font-ui); }
.mk b { position: absolute; left: -11px; top: -11px; }
.vw__m { flex: none; display: grid; gap: 8px; max-height: 132px; padding: 12px 23px 0; overflow: auto; }
.vw__r { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; gap: 8px; align-items: center; }
.vw__f { flex: none; display: flex; align-items: center; gap: 8px; padding: 12px 23px 20px; }
</style>
