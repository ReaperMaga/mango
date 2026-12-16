<script setup lang="ts">
/**
 * `danger` is an outline in red; in a dialog's footer, and as `danger-solid` anywhere, it is a red fill.
 * `kbd`: the key (or keys) that press this button, shown as key caps after the label, e.g. `Esc` on Cancel and
 * `Enter` on a dialog's action. Only where those keys really do that.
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
const onFill = computed(() => props.variant === 'primary' || props.variant.startsWith('danger'))
</script>

<template>
  <button
    :type="type"
    class="btn"
    :class="[`btn--${variant}`, `btn--${size}`, { 'btn--block': block, 'is-loading': loading }]"
    :disabled="loading || undefined"
    :aria-busy="loading || undefined"
    :aria-keyshortcuts="keys.length ? keys.join(' ') : undefined"
  >
    <span v-if="loading" class="btn__spin" aria-hidden="true" />
    <slot />
    <span v-if="keys.length" class="btn__keys" aria-hidden="true">
      <kbd v-for="k in keys" :key="k" class="kbd-chip" :class="{ 'kbd-chip--on-fill': onFill }">{{ k }}</kbd>
    </span>
  </button>
</template>

<style scoped>
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  font-weight: 550;
  white-space: nowrap;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.btn:active:not(:disabled) { transform: translateY(0.5px); }
.btn :deep(svg) { width: 15px; height: 15px; stroke-width: 1.85; flex: none; }
.btn--sm { height: 26px; padding: 0 var(--space-2); font-size: var(--text-sm); }
.btn--md { height: 30px; padding: 0 var(--space-3); font-size: var(--text-sm); }
.btn--lg { height: 36px; padding: 0 var(--space-4); font-size: var(--text-md); }
.btn--block { width: 100%; }

.btn--primary { background: var(--paint-accent); color: var(--accent-fg); }
.btn--primary:hover:not(:disabled) { background: var(--paint-accent-hover); }
.btn--secondary { background: var(--bg-panel); border-color: var(--line); color: var(--fg); }
.btn--secondary:hover:not(:disabled) { background: var(--bg-raised); border-color: var(--line-strong); }
.btn--ghost { color: var(--fg-muted); }
.btn--ghost:hover:not(:disabled) { background: var(--bg-hover); color: var(--fg); }
.btn--danger { color: var(--ripe-error); border-color: color-mix(in oklch, var(--ripe-error) 40%, transparent); }
.btn--danger:hover:not(:disabled) { background: color-mix(in oklch, var(--ripe-error) 12%, transparent); }
.btn__keys { display: inline-flex; gap: 2px; margin-right: -4px; }
.btn--sm .btn__keys { margin-right: -2px; }
.btn:disabled { opacity: 0.55; }

.btn__spin {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1.75px solid currentColor;
  border-right-color: transparent;
  animation: spin 0.7s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
</style>

<style>
/* The red fill: dark ink on the dark theme's light red, white on the light theme's deeper red (both >= 4.5:1).
   Unscoped, so a dialog's footer can turn its `danger` buttons into it. */
.btn.btn--danger-solid,
.dlg__foot .btn.btn--danger { background: var(--ripe-error); border-color: transparent; color: var(--bg-inset); font-weight: 600; }
:root[data-theme='light'] .btn.btn--danger-solid,
:root[data-theme='light'] .dlg__foot .btn.btn--danger { color: var(--bg-panel); }
.btn.btn--danger-solid:hover:not(:disabled),
.dlg__foot .btn.btn--danger:hover:not(:disabled) { background: color-mix(in oklch, var(--ripe-error) 88%, var(--fg)); }
</style>
