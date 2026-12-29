<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'

/** A part of the details under its heading. `fold`: it opens on a click, for what is rarely wanted. */
const props = defineProps<{ title: string; aside?: string; fail?: boolean; fold?: boolean; open?: boolean }>()
const on = ref(!props.fold || !!props.open)
const id = useId()
</script>

<template>
  <section class="pp">
    <button v-if="fold" type="button" class="m-head" :aria-expanded="on" :aria-controls="on ? id : undefined" @click="on = !on">
      <h3 class="m-cut">{{ title }}</h3><ChevronRight class="pp__c" :class="{ 'is-open': on }" aria-hidden="true" /><span v-if="aside" class="m-head__e pp__a tabular" :class="{ 'is-fail': fail }">{{ aside }}</span>
    </button>
    <div v-else class="m-head"><h3 class="m-cut">{{ title }}</h3><span v-if="aside || $slots.aside" class="m-head__e pp__a tabular"><slot name="aside">{{ aside }}</slot></span></div>
    <div v-if="on" :id="id"><slot /></div>
  </section>
</template>

<style scoped>
.pp { margin-top: 12px; }
.pp__c { flex: none; }
.pp__c.is-open { transform: rotate(90deg); }
.pp__a { flex: none; }
</style>
