import { defineStore } from 'pinia'
import type { EnvRemote, ProjectInfo } from '~/types/ipc'
import { localePrefOf, type LocalePref } from '~/i18n/locales'
import type { EnvLocation } from '~/utils/envPath'

export type Theme = 'dark' | 'light' | 'system'
export interface ConfirmAsk { title: string; body: string; label: string; danger?: boolean; run: () => void; info?: boolean; subject?: string; kind?: 'archive' | 'delete' }

/** `public/theme.js` reads the same entry before the first paint. */
const KEY = 'mango.dashboard'
function saved(): { theme?: unknown; locale?: unknown } {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') ?? {} } catch { return {} }
}
const themeOf = (v: unknown): Theme => (v === 'dark' || v === 'light' ? v : 'system')

/**
 * What the shared environment screens use of the desktop's workspace: the look, the page of Environments that shows
 * (`pages/environments/[...at].vue` keeps the address in step with it) and the one question at a time. There are no projects.
 */
export const useWorkspace = defineStore('workspace', {
  state: () => ({
    locale: localePrefOf(saved().locale) as LocalePref,
    theme: themeOf(saved().theme),
    scheme: 'mango',
    settings: null as 'environments' | null,
    settingsPage: null as string | null,
    confirm: null as ConfirmAsk | null,
    confirmArchive: true,
    confirmDelete: true,
    recent: [] as ProjectInfo[],
    openProjects: [] as ProjectInfo[],
    activeProjectPath: null as string | null,
    dialogWhere: null as EnvRemote | null,
  }),
  actions: {
    init() {
      this.applyTheme()
      window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => this.applyTheme())
    },
    applyTheme() {
      const light = this.theme === 'light' || (this.theme === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches)
      document.documentElement.dataset.theme = light ? 'light' : 'dark'
    },
    persist() {
      try { localStorage.setItem(KEY, JSON.stringify({ theme: this.theme, locale: this.locale })) } catch { /* not remembered */ }
    },
    setTheme(theme: Theme) {
      this.theme = theme
      this.applyTheme()
      this.persist()
    },
    setLocale(locale: LocalePref) {
      this.locale = locale
      this.persist()
    },
    openSettings(section: string, _part?: unknown, page?: string | null) {
      if (section !== 'environments') return
      this.settings = section
      if (page !== undefined) this.settingsPage = page
    },
    openVcs(_part?: string) {},
    askProject(_dialog: string, _where?: EnvRemote) {},
    async openEnvProject(_at: EnvLocation, _name?: string) {},
    moveEnvInstance(_hostId: string, _from: string, _to: string) {},
  },
})
