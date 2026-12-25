import Svg, { Path } from 'react-native-svg'
import type { ForgeProvider } from '~/types/ipc'
import { useTheme } from '@/theme'
import { icon } from '@/ui'

/** Lucide's `github` and `gitlab` icons: lucide-react-native leaves brand icons out. */
const GITHUB = [
  'M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4',
  'M9 18c-4.51 2-5-2-7-2',
]
const GITLAB = ['m22 13.29-3.33-10a.42.42 0 0 0-.14-.18.38.38 0 0 0-.22-.11.39.39 0 0 0-.23.07.42.42 0 0 0-.14.18l-2.26 6.67H8.32L6.1 3.26a.42.42 0 0 0-.1-.18.38.38 0 0 0-.26-.08.39.39 0 0 0-.23.07.42.42 0 0 0-.14.18L2 13.29a.74.74 0 0 0 .27.83L12 21l9.69-6.88a.71.71 0 0 0 .31-.83Z']

/** The mark of the forge a project lives on, gray like every icon. Its name is always written beside it. */
export function ForgeMark({ provider, size = icon.size, color }: { provider: ForgeProvider | null | undefined; size?: number; color?: string }) {
  const t = useTheme()
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? t.colors.fgSubtle} strokeWidth={icon.stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {(provider === 'gitlab' ? GITLAB : GITHUB).map(d => <Path key={d} d={d} />)}
    </Svg>
  )
}
