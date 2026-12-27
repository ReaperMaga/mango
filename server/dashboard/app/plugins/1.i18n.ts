import { i18n } from '~/i18n'
import { resolveLocale } from '~/i18n/locales'
import { useWorkspace } from '~/stores/workspace'

/** The interface language, and the environment screens' texts as they are true on a server (`dashboard.words`). */
export default defineNuxtPlugin(({ vueApp }) => {
  const { global } = i18n
  for (const locale of ['en', 'de', 'ru'] as const) global.mergeLocaleMessage(locale, (global.messages.value[locale] as any).dashboard.words)
  vueApp.use(i18n)

  const ws = useWorkspace()
  ws.init()
  watch(() => resolveLocale(ws.locale, navigator.languages), (locale) => {
    global.locale.value = locale
    document.documentElement.lang = locale
  }, { immediate: true })
})
