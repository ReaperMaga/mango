<script setup lang="ts">
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-vue-next'
import PluginViewHost from '~/components/plugins/PluginViewHost.vue'
import { closeDialog, closeMenu, dismissToast, dropDialog, layers, menuPressed, type PluginContextMenu, type PluginDialog, type Toast } from '~/plugin-host/uiState'
import { pluginRowItems } from '~/plugin-host/menus'
import { report } from '~/plugin-host/registry'
import { useOverlay } from '~/composables/useOverlay'

/**
 * Toasts in the bottom-right corner, the dialogs plugins ask for (confirm, prompt, a view, a project's files) and their menu
 * (`ui.contextMenu`).
 * Mounted once in app.vue. A toast floats over the browsers' native pages, so they step aside while
 * one shows (like a menu); a dialog registers itself through UiDialog.
 */
useOverlay(() => layers.toasts.length > 0)

const { t } = useI18n()
const ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleX }

/* ---------- toasts: each times out unless the pointer or the focus is on it */

const timers = new Map<number, { left: number; started: number; handle: ReturnType<typeof setTimeout> | null }>()
const held = ref(false)

function arm(item: Toast) {
  if (!item.timeout || timers.has(item.id)) return
  timers.set(item.id, { left: item.timeout, started: Date.now(), handle: held.value ? null : setTimeout(() => dismiss(item.id), item.timeout) })
}
function dismiss(id: number) {
  const tm = timers.get(id)
  if (tm?.handle) clearTimeout(tm.handle)
  timers.delete(id)
  dismissToast(id)
}
function hold(on: boolean) {
  held.value = on
  for (const [id, tm] of timers) {
    if (on && tm.handle) {
      clearTimeout(tm.handle)
      tm.handle = null
      tm.left = Math.max(800, tm.left - (Date.now() - tm.started))
    } else if (!on && !tm.handle) {
      tm.started = Date.now()
      tm.handle = setTimeout(() => dismiss(id), tm.left)
    }
  }
}
watch(() => layers.toasts.map(item => item.id), () => {
  for (const item of layers.toasts) arm(item)
  for (const id of [...timers.keys()]) if (!layers.toasts.some(item => item.id === id)) dismiss(id)
}, { immediate: true })
onBeforeUnmount(() => { for (const tm of timers.values()) if (tm.handle) clearTimeout(tm.handle) })

function act(item: Toast) {
  const run = item.action?.run
  dismiss(item.id)
  try { run?.() } catch (e) { if (item.pluginId) report(item.pluginId, e, 'toast action') }
}

/* ---------- a plugin's menu: kept after it closes, so it can fade out */

const menu = shallowRef<PluginContextMenu | null>(null)
const menuRef = ref<{ show(): void; showAt(x: number, y: number): void; close(): void } | null>(null)
const menuItems = computed(() => (menu.value ? pluginRowItems(menu.value.pluginId, menu.value.rows) : []))
/** Over the element it hangs from (UiMenu measures its own root); at a point it needs no place. */
const menuStyle = computed(() => {
  const at = menu.value?.at
  if (!(at instanceof HTMLElement)) return { position: 'fixed', left: '0', top: '0', pointerEvents: 'none' } as const
  const r = at.getBoundingClientRect()
  return { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, pointerEvents: 'none' } as const
})
watch(() => layers.menu, async (m) => {
  if (!m) { menuRef.value?.close(); return }
  menu.value = m
  await nextTick()
  if (layers.menu !== m) return
  if (m.at instanceof HTMLElement) menuRef.value?.show()
  else menuRef.value?.showAt(m.at.x, m.at.y)
})
onBeforeUnmount(() => { if (layers.menu) closeMenu(layers.menu.id) })

/* Pressing the element a menu hangs from closes it: the click that follows is not for opening it again. */
function onPress(e: Event) {
  const at = layers.menu?.at
  menuPressed(at instanceof HTMLElement && at.contains(e.target as Node) ? at : null)
}
const onClicked = () => { setTimeout(() => menuPressed(null)) }
onMounted(() => {
  window.addEventListener('pointerdown', onPress, true)
  window.addEventListener('click', onClicked, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onPress, true)
  window.removeEventListener('click', onClicked, true)
})

/* ---------- dialogs: one at a time, the oldest first */

type FilesDialog = Extract<PluginDialog, { kind: 'files' }>
const dialog = computed(() => layers.dialogs.find((d): d is Exclude<PluginDialog, FilesDialog> => d.kind !== 'files') ?? null)
/** Files are chosen over the view that asked for them, as with the system's own dialog. */
const picking = computed(() => layers.dialogs.find((d): d is FilesDialog => d.kind === 'files') ?? null)
const answer = ref('')
watch(dialog, (d) => { answer.value = d?.kind === 'prompt' ? d.value ?? '' : '' })

function cancel() {
  if (dialog.value) dropDialog(dialog.value)
}
function accept() {
  const d = dialog.value
  if (!d) return
  closeDialog(d.id, d.kind === 'confirm' ? true : d.kind === 'prompt' ? answer.value : undefined)
}
const viewCtx = computed(() => {
  const d = dialog.value
  return d ? { close: () => closeDialog(d.id) } : null
})
</script>

<template>
  <Teleport to="body">
    <section v-if="layers.toasts.length" class="toasts" :aria-label="t('plugins.view.notifications')" @pointerenter="hold(true)" @pointerleave="hold(false)" @focusin="hold(true)" @focusout="hold(false)">
      <TransitionGroup name="toast" tag="ol" class="toasts__list">
        <li v-for="item in layers.toasts" :key="item.id" class="toast" :class="`toast--${item.kind}`" :role="item.kind === 'error' || item.kind === 'warning' ? 'alert' : 'status'">
          <component :is="ICONS[item.kind]" class="toast__icon" aria-hidden="true" />
          <div class="toast__text selectable">
            <p>{{ item.title }}</p>
            <p v-if="item.body" class="m-second">{{ item.body }}</p>
            <UiButton v-if="item.action" size="sm" @click="act(item)">{{ item.action.label }}</UiButton>
          </div>
          <UiIconButton :label="t('plugins.dismiss')" @click="dismiss(item.id)"><X /></UiIconButton>
        </li>
      </TransitionGroup>
    </section>
    <UiMenu v-if="menu" :key="menu.id" ref="menuRef" :items="menuItems" :style="menuStyle" :width="220" :max-width="360" @closed="menu && closeMenu(menu.id)" />
  </Teleport>

  <UiDialog :front="dialog?.kind === 'confirm'" :open="!!dialog" :title="dialog?.title ?? ''" :width="dialog?.kind === 'view' ? dialog.width ?? 520 : 420" @close="cancel">
    <template v-if="dialog">
      <p v-if="dialog.kind !== 'view' && dialog.body" class="pl__body">{{ dialog.body }}</p>
      <form v-if="dialog.kind === 'prompt'" @submit.prevent="accept">
        <UiInput v-model="answer" class="pl__field" :placeholder="dialog.placeholder" :aria-label="dialog.title" />
      </form>
      <PluginViewHost v-if="dialog.kind === 'view'" :key="dialog.id" :view="dialog.view" :ctx="viewCtx" :plugin-id="dialog.pluginId" />
    </template>
    <template v-if="dialog && dialog.kind !== 'view'" #footer>
      <UiButton variant="ghost" :data-autofocus="dialog.kind === 'confirm' ? '' : undefined" @click="cancel">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton :variant="dialog.kind === 'confirm' && dialog.danger ? 'danger' : 'primary'" @click="accept">
        {{ dialog.kind === 'confirm' ? dialog.confirmLabel || t('plugins.view.ok') : t('plugins.view.ok') }}
      </UiButton>
    </template>
  </UiDialog>
  <FilesPickDialog v-if="picking" :key="picking.id" :title="picking.title" :root="picking.root" :dir="picking.dir" @close="closeDialog(picking.id, $event)" />
</template>

<style scoped>
.toasts { position: fixed; right: 16px; bottom: 16px; z-index: 65; width: min(360px, calc(100vw - 32px)); pointer-events: none; }
.toasts__list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.toast { pointer-events: auto; display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; align-items: start; column-gap: 8px; padding: 11px 7px 11px 15px; background: var(--bg-raised); border: 1px solid var(--line); border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); }
.toast__icon { width: 16px; height: 16px; margin-top: 2px; stroke-width: 1.75; color: var(--fg-subtle); }
.toast--success .toast__icon { color: var(--ripe-done-fg); }
.toast--warning .toast__icon { color: var(--ripe-waiting-fg); }
.toast--error .toast__icon { color: var(--ripe-error-fg); }
.toast__text { font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; text-wrap: pretty; }
.toast__text p { margin: 0; }
.toast__text .btn { margin-top: 8px; }
.toast > .icon-btn { margin: -4px 0; }
.toast-enter-active, .toast-leave-active { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
.toast-enter-from { opacity: 0; transform: translateY(6px); }
.toast-leave-to { opacity: 0; }
.toast-move { transition: transform var(--dur-med) var(--ease-out); }
.pl__body { color: var(--fg-muted); text-wrap: pretty; overflow-wrap: anywhere; }
.pl__field { width: 100%; }
</style>
