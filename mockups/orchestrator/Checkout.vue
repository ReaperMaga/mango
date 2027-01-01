<script setup>
import { Check, Plus } from 'lucide-vue-next'
defineProps({ expired: Boolean })
</script>

<template>
  <div class="checkout" role="img" :aria-label="expired ? 'Checkout shows one valid and one disabled expired card.' : 'Checkout shows the valid card only.'">
    <div class="card-line row">
      <svg class="issuer" viewBox="0 0 32 22" aria-hidden="true">
        <rect width="32" height="22" rx="4" fill="var(--file-blue)" />
        <path fill="var(--accent-fg)" d="M3 7h4.8l1 5 2-5h2.1l-3.1 8H7.6L6 8.9C5.7 8 4 7.6 3 7Zm10.9 0H16l-1.6 8h-2.1Zm8.2.4-.4 1.7c-1.1-.6-2.9-.5-2.9.2s3.1 1 3.1 3.1c0 2.5-3 3.5-6 2.3l.4-1.8c1.8 1 3.4.5 3.4-.1 0-1.1-3.1-1.3-3.1-3.1 0-2.1 2.7-3.5 5.5-2.3Zm-.6 7.6 3.8-8h2.4l1.5 8h-2.1l-.2-1.3h-2.7l-.5 1.3Zm3.3-3h1.8l-.5-3Z" fill-rule="evenodd"/>
      </svg>
      <span>Visa</span><span class="digits m-second">•••• 4242</span>
      <Check class="is-done" />
    </div>
    <div v-if="expired" class="card-line row m-second">
      <svg class="issuer" viewBox="0 0 32 22" aria-hidden="true">
        <rect width="32" height="22" rx="4" fill="var(--bg-active)" />
        <circle cx="12" cy="11" r="7" fill="var(--ripe-error)" /><circle cx="20" cy="11" r="7" fill="var(--accent)" opacity=".86" />
      </svg>
      <span>Mastercard</span><span class="digits">•••• 5555</span>
      <span class="m-small is-fail">Expired</span>
    </div>
    <div class="card-line row m-second"><Plus />Add a new card</div>
  </div>
</template>

<style scoped>
.checkout { container-type: inline-size; border-radius: var(--radius-sm); background: var(--bg-inset); border: 1px solid var(--line); padding-inline: var(--space-3); font-size: var(--text-xs); }
.issuer { width: 32px; height: 22px; }
.card-line { height: 42px; white-space: nowrap; }
.card-line + .card-line { border-top: 1px solid var(--line-soft); }
.card-line > :nth-child(4) { margin-left: auto; }
.card-line > .lucide:first-child { margin-inline: var(--space-2); }
@container (max-width: 245px) {
  .card-line { gap: var(--space-1); }
  .issuer { width: 24px; }
  .card-line > .lucide:first-child { margin-inline: var(--space-1); }
}
@container (max-width: 210px) { .issuer { display: none; } }
@media (max-height: 720px) { .card-line { height: 32px; } }
</style>
