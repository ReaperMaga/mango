// First: loading the envs store hands `backend` its env lookup, which every `env://` path needs.
import '@/state/envs'
import { useCallback, useEffect } from 'react'
import { Stack, ThemeProvider as NavigationThemeProvider, useRouter } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useT } from '@/i18n'
import { navigationTheme, ThemeProvider, useAppearance, useTheme } from '@/theme'
import { startApp, useAppLifecycle, useNetworkWatch } from '@/screens/lifecycle'
import { useNotificationTaps } from '@/notify/taps'
import { useThreads } from '@/state/threads'
import { UndoHost } from '@/screens/UndoHost'

// The splash stays up until the saved appearance and its fonts are in, so nothing flashes.
SplashScreen.preventAutoHideAsync().catch(() => {})

/** A deep link straight into a modal (a share link) still has Home underneath to go back to. */
export const unstable_settings = { anchor: 'index' }

export default function RootLayout() {
  useAppLifecycle()
  useNetworkWatch()
  // A tapped notification opens its chat, once the saved chats are in.
  const router = useRouter()
  useNotificationTaps(useCallback((id: string) => {
    void startApp().then(() => {
      if (useThreads.getState().byId(id)) router.push({ pathname: '/chat/[id]', params: { id } })
    })
  }, [router]))
  return (
    <ThemeProvider>
      <Root />
    </ThemeProvider>
  )
}

function Root() {
  const tr = useT()
  const t = useTheme()
  const { ready } = useAppearance()
  const go = ready
  useEffect(() => {
    if (go) SplashScreen.hideAsync().catch(() => {})
  }, [go])
  if (!go) return null

  // Modals float: the Raised ground, as the desktop's dialogs.
  const modal = {
    presentation: 'modal' as const,
    contentStyle: { backgroundColor: t.colors.bgRaised },
    headerStyle: { backgroundColor: t.colors.bgRaised },
  }

  // Home stands on the ground, as the desktop's sidebar; the screens opened from it are the sheet.
  const ground = { backgroundColor: t.colors.bgApp }
  const home = { contentStyle: ground, headerStyle: ground, headerLargeStyle: ground }

  return (
    <NavigationThemeProvider value={navigationTheme(t)}>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: t.colors.bgCanvas },
          headerStyle: { backgroundColor: t.colors.bgCanvas },
          headerShadowVisible: false,
          headerTintColor: t.colors.fgSubtle,
          headerTitleStyle: { ...t.fonts.strong, fontSize: t.type.label.fontSize, color: t.colors.fg },
          headerLargeTitleStyle: { ...t.fonts.strong, color: t.colors.fg },
          headerLargeStyle: { backgroundColor: t.colors.bgCanvas },
          headerLargeTitleShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          // iOS always centres it; the web preview would put it at the left, beside the back arrow.
          headerTitleAlign: 'center',
        }}
      >
        <Stack.Screen name="index" options={{ ...home, title: 'Mango', headerLargeTitle: true }} />
        <Stack.Screen name="join/index" options={{ ...modal, title: tr('m.envs.join') }} />
        <Stack.Screen name="join/[payload]" options={{ ...modal, title: tr('m.envs.join') }} />
        <Stack.Screen name="add-server" options={{ ...modal, title: tr('envs.common.addServer') }} />
        <Stack.Screen name="changes" options={{ title: tr('shell.tools.changes') }} />
        <Stack.Screen name="releases" options={{ title: tr('shell.tools.releases') }} />
        <Stack.Screen name="team" options={{ title: tr('orchestrator.name') }} />
        <Stack.Screen name="settings/index" options={{ title: tr('settings.title') }} />
      </Stack>
      <UndoHost />
    </NavigationThemeProvider>
  )
}
