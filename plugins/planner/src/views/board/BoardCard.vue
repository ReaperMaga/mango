<script setup lang="ts">
import { computed } from 'vue'
import { usePlanner } from '../../context.ts'
import { valueOf, type Collection, type Item, type Property, type View } from '../../model.ts'
import { strings as shared } from '../../strings.ts'
import Icon from '../../ui/Icon.vue'
import ValueView from '../../values/ValueView.vue'
import { previewText, taskCount } from './cards.ts'
import { strings } from './strings.ts'

/** What a card shows. It handles nothing itself: the board listens for all of them. */
const props = defineProps<{ collection: Collection; view: View; item: Item }>()
const { mango } = usePlanner()
const { ThreadDot } = mango.ui.components

const values = computed(() => props.view.columns.flatMap((c): Property[] => {
  const p = c.visible ? props.collection.properties.find(e => e.id === c.propertyId) : undefined
  const v = p ? valueOf(props.item, p) : null
  return p && v !== null && v !== false ? [p] : []
}))
const preview = computed(() => (props.view.cardPreview === 'body' ? previewText(props.item.body) : ''))
const hasText = computed(() => !preview.value && props.item.body.trim() !== '')
const tasks = computed(() => taskCount(props.item.body))
/** The newest linked chat that is still there. */
const chat = computed(() => props.item.chats.findLast(id => mango.chat.get(id)) ?? null)
</script>

<template>
  <div class="pl-card">
    <span class="pl-card__title" :class="{ 'is-untitled': !item.title }"><Icon v-if="item.icon" :name="item.icon" class="pl-card__icon" />{{ item.title || shared.untitled }}</span>
    <p v-if="preview" class="pl-card__preview">{{ preview }}</p>
    <div v-if="values.length || hasText || tasks || chat" class="pl-card__foot">
      <span v-if="values.length" class="pl-card__values">
        <span v-for="p in values" :key="p.id" class="pl-card__value" :title="p.name">
          <ValueView :property="p" :item="item" quiet />
          <template v-if="p.type === 'checkbox'">{{ p.name }}</template>
        </span>
      </span>
      <span v-if="hasText || tasks || chat" class="pl-card__marks">
        <span v-if="hasText" class="pl-card__mark" :title="strings.hasText"><Icon name="align-left" /></span>
        <span v-if="tasks" class="pl-card__mark" :title="strings.tasks(tasks.done, tasks.all)"><Icon name="square-check" />{{ tasks.done }}/{{ tasks.all }}</span>
        <span v-if="chat" class="pl-card__mark" :title="strings.linkedChats(item.chats.length)">
          <component :is="ThreadDot" :thread-id="chat" :size="14" /><template v-if="item.chats.length > 1">{{ item.chats.length }}</template>
        </span>
      </span>
    </div>
  </div>
</template>

<style scoped>
.pl-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
  padding: 9px 7px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease-out);
}
.pl-card__title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: var(--text-sm);
  line-height: var(--lh-sm);
  color: var(--fg);
}
.pl-card__title.is-untitled { color: var(--fg-subtle); }
.pl-card__icon { display: inline-block; width: 16px; height: 16px; margin-right: 8px; vertical-align: -3px; color: var(--fg-subtle); }
.pl-card__preview {
  margin: 0;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: var(--text-xs);
  line-height: var(--lh-xs);
  color: var(--fg-subtle);
}
.pl-card__foot { display: flex; align-items: flex-end; gap: 8px; min-width: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.pl-card__values { flex: 1; display: flex; flex-wrap: wrap; min-width: 0; }
.pl-card__value { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
.pl-card__value + .pl-card__value::before { content: '·'; flex: none; margin-left: 4px; }
.pl-card__value :deep(svg) { width: 14px; height: 14px; }
.pl-card__marks { flex: none; display: inline-flex; align-items: center; gap: 8px; margin-left: auto; }
.pl-card__mark { display: inline-flex; align-items: center; gap: 4px; font-variant-numeric: tabular-nums; }
.pl-card__mark > svg { width: 14px; height: 14px; }
</style>
