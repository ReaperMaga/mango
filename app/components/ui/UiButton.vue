<script setup lang="ts">
/**
 * The one button. `primary` is the one thing to do next (one per surface), `secondary` everything else in a form,
 * `ghost` a button in a bar or a heading, `danger` something that cannot be taken back.
 * Two heights: 32px, and `sm` 28px in bars, headings and rows (`lg` is 32 too).
 * `kbd`: the key (or keys) that press this button, told in its tooltip. Only where those keys really do that.
 */
const props = withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
  block?: boolean
  type?: 'button' | 'submit'
  kbd?: string | string[]
}>(), { variant: 'secondary', size: 'md', loading: false, block: false, type: 'button', kbd: undefined })

const keys = computed(() => (props.kbd ? (Array.isArray(props.kbd) ? props.kbd : [props.kbd]) : []))
</script>

<template>
  <button
    :type="type"
    class="btn"
    :class="[`btn--${variant}`, `btn--${size}`, { 'btn--block': block, 'is-loading': loading }]"
    :disabled="loading || undefined"
    :aria-busy="loading || undefined"
    :aria-keyshortcuts="keys.length ? keys.join(' ') : undefined"
    :title="keys.length ? keys.join(' ') : undefined"
  >
    <span v-if="loading" class="btn__spin" aria-hidden="true" />
    <slot />
  </button>
</template>

<style>
/* Not scoped: a button is laid out by what it stands in (parts.css). */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex: none;
  height: var(--h-ctl);
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  line-height: var(--lh-sm);
  font-weight: 400;
  color: var(--fg);
  white-space: nowrap;
  text-decoration: none;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.btn svg:not(.ripe svg) { width: 16px; height: 16px; stroke-width: 1.75; flex: none; }
.btn--sm { height: var(--h-row); padding: 0 7px; }
.btn--sm:is(.btn--secondary, .btn--primary, .btn--danger, .btn--danger-solid) { padding: 0 11px; }
.btn--block { width: 100%; }
.btn--primary { background: var(--paint-accent); color: var(--accent-fg); font-weight: var(--strong); }
.btn--primary:hover:not(:disabled) { background: var(--paint-accent-hover); }
.btn--secondary { background: var(--bg-raised); border-color: var(--line); }
.btn--secondary:hover:not(:disabled) { border-color: var(--line-strong); }
.btn--ghost { color: var(--fg-muted); }
.btn--ghost:hover:not(:disabled) { background: var(--bg-hover); color: var(--fg); }
.btn--danger { color: var(--ripe-error-fg); border-color: color-mix(in oklab, var(--ripe-error) 45%, transparent); }
.btn--danger:hover:not(:disabled) { background: var(--diff-del-bg); }
/* The button that does it, once asked: dark ink on the dark theme's light red, white on the light theme's deeper one. */
.btn--danger-solid, .dlg__foot .btn--danger { background: var(--ripe-error); border-color: transparent; color: var(--bg-inset); font-weight: var(--strong); }
:root[data-theme='light'] :is(.btn--danger-solid, .dlg__foot .btn--danger) { color: var(--bg-canvas); }
:is(.btn--danger-solid, .dlg__foot .btn--danger):hover:not(:disabled) { background: color-mix(in oklab, var(--ripe-error) 88%, var(--fg)); }
.btn:disabled { opacity: 0.45; }
.btn--primary:disabled { opacity: 1; background: var(--bg-active); color: var(--fg-subtle); }
.btn:focus-visible { border-radius: var(--radius-sm); }
.btn svg.btn__chev:not(.ripe svg) { width: 14px; height: 14px; margin: 0 -2px 0 -4px; opacity: 0.7; }
.btn__spin { width: 12px; height: 12px; border-radius: 50%; border: 1.75px solid currentColor; border-right-color: transparent; animation: spin 0.7s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
