import { useEffect } from 'react'
import { useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { LOCALES } from '~/i18n/locales'
import { AGENTS } from '~/types/chat'
import { useT } from '@/i18n'
import { lookSummary, useAppearance, useTheme } from '@/theme'
import { icon, ListRow, ListSection } from '@/ui'
import { hostOf } from '@/remote/mangoServer'
import { useEnvs } from '@/state/envs'
import { usePrefs } from '@/state/prefs'
import { useServer } from '@/state/server'
import { useThreads } from '@/state/threads'
import { languageLabel, useVoicePrefs } from '@/voice'
import { ScreenScroll } from '@/screens/Screen'
import { SETTINGS_GROUPS, settingsHref, type SettingsId } from '@/screens/settings/sections'

/**
 * Settings: the categories, grouped and named as on the desktop. Each row opens its own screen and says in a
 * word what is set there, so most of what you want to know needs no tap.
 */
export default function SettingsScreen() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const { appearance, look } = useAppearance()
  const prefs = usePrefs()
  const envCount = useEnvs(st => st.envs.length)
  const account = useServer(st => st.account)
  const archived = useThreads(st => Object.values(st.threads).filter(c => c.archived && !c.parentId).length)
  const language = useVoicePrefs(st => st.language)
  useEffect(() => { void useVoicePrefs.getState().load(); void useServer.getState().load() }, [])

  const mode = tr(`general.modes.${prefs.defaultMode}.label`)
  // What an agent is set to is in its environment: that row has nothing to say without asking there.
  const detail: Partial<Record<SettingsId, string>> = {
    general: prefs.locale === 'system' ? tr('general.language.system') : LOCALES[prefs.locale],
    appearance: `${tr(`appearance.theme.${appearance}`)} · ${lookSummary(look, tr)}`,
    notifications: tr(prefs.notify.enabled ? 'm.kit.on' : 'm.kit.off'),
    voice: languageLabel(language),
    chats: prefs.defaultAgent ? `${AGENTS[prefs.defaultAgent].name} · ${mode}` : mode,
    environments: envCount ? String(envCount) : undefined,
    server: account ? (account.signedOut ? tr('agents.cli.notSignedIn') : hostOf(account.url)) : undefined,
    plugins: prefs.plugins.length ? tr('m.settings.enabled', undefined, prefs.plugins.length) : tr('m.kit.off'),
    archive: archived ? String(archived) : undefined,
    about: Constants.expoConfig?.version ?? undefined,
  }

  return (
    <ScreenScroll>
      {SETTINGS_GROUPS.map(group => (
        <ListSection key={group.title} title={tr(group.title)}>
          {group.items.map(({ id, label, icon: Icon }) => (
            <ListRow
              key={id}
              title={tr(label)}
              leading={<Icon size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
              detail={detail[id]}
              onPress={() => router.push(settingsHref(id))}
            />
          ))}
        </ListSection>
      ))}
    </ScreenScroll>
  )
}
