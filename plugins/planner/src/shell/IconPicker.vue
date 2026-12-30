<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { usePlanner } from '../context.ts'
import Icon from '../ui/Icon.vue'
import { shell } from './strings.ts'

/** A collection's icon: a short list of lucide names that suit one, with words to find them by in every language. */
const props = defineProps<{ icon: string }>()
const emit = defineEmits<{ icon: [name: string] }>()

const ICONS: Array<[name: keyof typeof shell.icons, words: string]> = [
  ['square-kanban', 'board tasks aufgaben доска задачи'], ['list-todo', 'tasks todo aufgaben задачи дела'], ['square-check-big', 'done tasks erledigt aufgaben готово задачи'],
  ['table-2', 'table tabelle таблица'], ['notebook-text', 'notes notizen заметки'], ['bug', 'issue defect bug fehler баг ошибка'],
  ['rocket', 'launch release start запуск релиз'], ['package', 'release build релиз сборка'], ['git-branch', 'code код'],
  ['code', 'code код'], ['terminal', 'shell konsole консоль'], ['wrench', 'tools fix werkzeug reparatur инструменты ремонт'],
  ['hammer', 'build bauen werkzeug сборка инструменты'], ['flask-conical', 'test experiment тест эксперимент'], ['lightbulb', 'ideas ideen идеи'],
  ['target', 'goal ziel цель'], ['flag', 'milestone meilenstein веха'], ['calendar', 'date plan datum termin дата план'],
  ['clock', 'time zeit время'], ['inbox', 'incoming eingang входящие'], ['archive', 'old alt старое'],
  ['bookmark', 'reading saved gemerkt lesen сохранённое чтение'], ['book-open', 'docs reading doku lesen документация чтение'], ['file-text', 'document page dokument seite документ страница'],
  ['folder', 'files dateien файлы'], ['users', 'people team leute команда'], ['user', 'person человек'],
  ['message-circle', 'chat feedback чат отзыв'], ['mail', 'email e-mail post почта'], ['phone', 'call anruf звонок'],
  ['shopping-cart', 'buy kaufen покупки'], ['credit-card', 'money payment geld zahlung деньги оплата'], ['wallet', 'money budget geld деньги бюджет'],
  ['trending-up', 'growth metrics wachstum metriken рост метрики'], ['palette', 'design дизайн'], ['image', 'picture foto фото изображение'],
  ['camera', 'photo foto фото'], ['music', 'sound ton звук'], ['video', 'film фильм'],
  ['puzzle', 'plugin плагин'], ['layers', 'stack stapel стек'], ['box', 'model modell модель коробка'],
  ['database', 'data daten данные'], ['server', 'host хост'], ['cloud', 'remote cloud'],
  ['globe', 'web site website сайт интернет'], ['shield', 'security sicherheit безопасность'], ['lock', 'private privat приватное'],
  ['key', 'access zugang доступ'], ['star', 'favourite favorit избранное'], ['heart', 'like mag ich нравится'],
  ['zap', 'fast schnell быстро'], ['flame', 'urgent hot dringend feuer heiß срочно'], ['sprout', 'growing new wachstum neu рост новое'],
  ['leaf', 'plant pflanze растение'], ['sun', 'day tag день'], ['map', 'roadmap дорожная'],
  ['compass', 'explore entdecken исследовать'], ['briefcase', 'work arbeit работа'], ['graduation-cap', 'learn study lernen studium учёба'],
  ['gift', 'present geschenk подарок'], ['coffee', 'break pause перерыв'], ['car', 'travel reise путешествие поездка'],
  ['plane', 'travel reise путешествие'],
]
const PER_ROW = 8
const query = ref('')
const { Search } = usePlanner().mango.ui.components
const input = ref<{ focus(o?: FocusOptions): void } | null>(null)
const grid = ref<HTMLElement | null>(null)
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  return ICONS.filter(([n, w]) => !q || n.includes(q) || shell.icons[n].toLowerCase().includes(q) || w.includes(q)).map(([n]) => n)
})
const current = computed(() => (shown.value.find(n => n === props.icon) ?? shown.value[0]))

function arrows(e: KeyboardEvent, perRow: number) {
  const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: perRow, ArrowUp: -perRow }[e.key]
  if (!by) return
  const all = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button')]
  const next = all[all.indexOf(document.activeElement as HTMLElement) + by]
  e.preventDefault()
  if (next) next.focus()
  else if (e.key === 'ArrowUp') input.value?.focus()
}
function enterGrid() {
  grid.value?.querySelector<HTMLElement>('button[tabindex="0"]')?.focus()
}
onMounted(() => void nextTick(() => input.value?.focus({ preventScroll: true })))
</script>

<template>
  <div class="pl-icons">
    <component
      :is="Search"
      ref="input"
      v-model="query"
      :label="shell.findIcon"
      @keydown.down.prevent="enterGrid"
      @keydown.enter.prevent="current && emit('icon', current)"
    />
    <p v-if="!shown.length" class="pl-icons__none">{{ shell.nothingFound }}</p>
    <div ref="grid" class="pl-icons__grid" @keydown="arrows($event, PER_ROW)">
      <button
        v-for="n in shown"
        :key="n"
        type="button"
        class="pl-icons__icon"
        :class="{ 'is-on': n === icon }"
        :aria-pressed="n === icon"
        :aria-label="shell.icons[n]"
        :title="shell.icons[n]"
        :tabindex="n === current ? 0 : -1"
        @click="emit('icon', n)"
      >
        <Icon :name="n" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.pl-icons { display: grid; gap: 8px; }
.pl-icons__none { margin: 0; padding: 4px 8px; font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg-subtle); }
.pl-icons__grid { display: grid; grid-template-columns: repeat(8, 1fr); max-height: 240px; overflow-y: auto; }
.pl-icons__icon { display: grid; place-items: center; height: 32px; border-radius: var(--radius-sm); color: var(--fg-muted); }
.pl-icons__icon:hover { background: var(--bg-hover); color: var(--fg); }
.pl-icons__icon.is-on { background: var(--bg-active); color: var(--fg); }
.pl-icons__icon:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
</style>
