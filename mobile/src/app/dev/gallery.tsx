import { Redirect, Stack, useLocalSearchParams } from 'expo-router'
import { ThemeProvider } from '@/theme'
import { Gallery, isPart, type GallerySheet } from '@/dev/Gallery'

/** Every component with sample data, for design work in development builds only. */
export default function GalleryRoute() {
  // `?scheme=dark|light` pins a theme, `?part=` opens a tab and `?sheet=sheet|select|form|confirm` a sheet in Controls, for screenshots.
  const { scheme, part, sheet } = useLocalSearchParams<{ scheme?: string; part?: string; sheet?: string }>()
  if (!__DEV__) return <Redirect href="/" />
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ThemeProvider scheme={scheme === 'dark' || scheme === 'light' ? scheme : undefined}>
        <Gallery part={isPart(part) ? part : undefined} sheet={sheet as GallerySheet | undefined} />
      </ThemeProvider>
    </>
  )
}
