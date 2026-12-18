<script setup lang="ts">
import { useOverlay } from '~/composables/useOverlay'

const props = defineProps<{
  scroller: HTMLElement
  prompts: { id: string; text: string }[]
}>()
const emit = defineEmits<{ jump: [id: string] }>()
const { t } = useI18n()
const rail = ref<HTMLElement>()
const current = ref(0)
const focused = ref<number>()
const tip = ref<{ index: number; left: number; top: number }>()
useOverlay(() => !!tip.value)

function label(index: number) {
  return t('chat.pane.promptOf', { at: index + 1, total: props.prompts.length })
}

// Find the last prompt that reached the top. Only read a handful of positions
// per scroll, even when a chat spans hundreds of turns.
let rows: HTMLElement[] = []
let endTarget: number | undefined
function track() {
  const el = props.scroller
  if (el.scrollHeight - el.scrollTop - el.clientHeight <= 1) {
    current.value = endTarget ?? props.prompts.length - 1
    return
  }
  // Leave room for the scroll margin above a prompt and subpixel rounding.
  const top = el.getBoundingClientRect().top + 16
  let lo = 0
  let hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (rows[mid]!.getBoundingClientRect().top <= top) lo = mid + 1
    else hi = mid
  }
  current.value = Math.max(0, lo - 1)
}

function syncRows() {
  const ids = new Set(props.prompts.map(p => p.id))
  rows = [...props.scroller.querySelectorAll<HTMLElement>('[data-message-id]')]
    .filter(row => ids.has(row.dataset.messageId!))
  tip.value = undefined
  endTarget = undefined
  if (!rail.value?.matches(':focus-within')) focused.value = undefined
  track()
}
watch(() => props.prompts, syncRows, { flush: 'post' })

// A long rail scrolls independently. Don't move a target under the pointer.
function follow() {
  const el = rail.value
  if (!el || el.scrollHeight <= el.clientHeight || el.matches(':hover') || el.querySelector(':focus-visible')) return
  const dot = el.children[current.value]
  if (dot) dot.scrollIntoView({ block: 'nearest' })
}
watch(current, follow, { flush: 'post' })
onMounted(() => {
  syncRows()
  const el = props.scroller
  let previousTop = el.scrollTop
  function onScroll() {
    if (el.scrollTop < previousTop) endTarget = undefined
    previousTop = el.scrollTop
    track()
  }
  el.addEventListener('scroll', onScroll, { passive: true })
  const resize = new ResizeObserver(entries => {
    track()
    if (entries.some(entry => entry.target === el)) {
      tip.value = undefined
      follow()
    }
  })
  resize.observe(el)
  if (el.firstElementChild) resize.observe(el.firstElementChild)
  onBeforeUnmount(() => {
    resize.disconnect()
    el.removeEventListener('scroll', onScroll)
  })
})

function jump(index: number) {
  tip.value = undefined
  // Several short turns may share the same final scroll position. Keep the
  // one that was picked highlighted until the reader scrolls away.
  const el = props.scroller
  const remaining = el.scrollHeight - el.clientHeight - el.scrollTop
  const row = rows[index]
  endTarget = row && row.getBoundingClientRect().top - el.getBoundingClientRect().top >= remaining
    ? index : undefined
  if (remaining <= 1 && endTarget !== undefined) current.value = index
  emit('jump', props.prompts[index]!.id)
}

function preview(button: HTMLElement, index: number) {
  const rect = button.getBoundingClientRect()
  tip.value = { index, left: rect.right, top: rect.top + rect.height / 2 }
}
function focus(event: FocusEvent, index: number) {
  focused.value = index
  const button = event.currentTarget as HTMLElement
  if (button.matches(':focus-visible')) {
    button.scrollIntoView({ block: 'nearest' })
    preview(button, index)
  }
}
function navigate(event: KeyboardEvent, index: number) {
  const last = props.prompts.length - 1
  let next: number | undefined
  switch (event.key) {
    case 'ArrowUp': next = Math.max(0, index - 1); break
    case 'ArrowDown': next = Math.min(last, index + 1); break
    case 'Home': next = 0; break
    case 'End': next = last; break
    case 'Escape':
      if (!tip.value) return
      tip.value = undefined
      break
    default: return
  }
  event.preventDefault()
  event.stopPropagation()
  if (next !== undefined) (rail.value?.children[next] as HTMLElement | undefined)?.focus()
}
</script>

<template>
  <nav
    ref="rail"
    class="prompts"
    :aria-label="t('chat.pane.jumpToPrompt')"
    @mouseleave="tip = undefined; follow()"
  >
    <button
      v-for="(prompt, i) in prompts"
      :key="prompt.id"
      type="button"
      class="prompts__dot"
      :aria-current="i === current ? 'location' : undefined"
      :aria-label="label(i) + ' · ' + prompt.text"
      :tabindex="i === (focused ?? current) ? 0 : -1"
      @mouseenter="preview($event.currentTarget as HTMLElement, i)"
      @focus="focus($event, i)"
      @blur="focused = undefined; tip = undefined"
      @keydown="navigate($event, i)"
      @click="jump(i)"
    />
  </nav>
  <Teleport to="body">
    <div
      v-if="tip && prompts[tip.index]"
      class="prompt-tip"
      aria-hidden="true"
      :style="{ '--tip-left': tip.left + 'px', top: tip.top + 'px' }"
    >
      <div class="prompt-tip__label tabular">{{ label(tip.index) }}</div>
      <div class="prompt-tip__text">{{ prompts[tip.index]!.text }}</div>
    </div>
  </Teleport>
</template>

<style scoped>
.prompts {
  position: absolute;
  left: max(0px, (100% - var(--chat-w)) / 2 - var(--space-10));
  top: 50%;
  translate: 0 -50%;
  max-height: calc(100% - var(--space-6));
  overflow-y: auto;
  scrollbar-width: none;
  overscroll-behavior: contain;
}
.prompts::-webkit-scrollbar { display: none; }
.prompts__dot {
  display: grid;
  place-items: center;
  width: var(--space-6);
  height: var(--space-5);
  border-radius: var(--radius-xs);
  color: var(--fg-faint);
}
.prompts__dot::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.8;
  transition: transform var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out);
}
.prompts__dot:is(:hover, :focus-visible) { color: var(--fg); background: var(--bg-hover); }
.prompts__dot:focus-visible { outline-offset: -2px; }
.prompts__dot:is(:hover, :focus-visible)::before { opacity: 1; transform: scale(1.3); }
.prompts__dot[aria-current] { color: var(--accent-ink); }
.prompts__dot[aria-current]::before { width: 8px; height: 8px; opacity: 1; }
.prompt-tip {
  position: fixed;
  z-index: 50;
  left: var(--tip-left);
  translate: var(--space-1) -50%;
  pointer-events: none;
  max-width: min(320px, 100vw - var(--tip-left) - var(--space-4));
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg-raised);
  box-shadow: var(--shadow-pop);
}
.prompt-tip__label { font-size: var(--text-xs); color: var(--fg-subtle); margin-bottom: var(--space-1); }
.prompt-tip__text {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: var(--text-sm);
}
</style>
