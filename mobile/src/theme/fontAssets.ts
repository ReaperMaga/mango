import type { FontSource } from 'expo-font'
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular'
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium'
import { Inter_400Regular_Italic } from '@expo-google-fonts/inter/400Regular_Italic'
import { Geist_400Regular } from '@expo-google-fonts/geist/400Regular'
import { Geist_500Medium } from '@expo-google-fonts/geist/500Medium'
import { Geist_400Regular_Italic } from '@expo-google-fonts/geist/400Regular_Italic'
import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular'
import { DMSans_500Medium } from '@expo-google-fonts/dm-sans/500Medium'
import { DMSans_400Regular_Italic } from '@expo-google-fonts/dm-sans/400Regular_Italic'
import { Manrope_400Regular } from '@expo-google-fonts/manrope/400Regular'
import { Manrope_500Medium } from '@expo-google-fonts/manrope/500Medium'
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono/400Regular'
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono/500Medium'
import { FiraCode_400Regular } from '@expo-google-fonts/fira-code/400Regular'
import { FiraCode_500Medium } from '@expo-google-fonts/fira-code/500Medium'
import { SourceCodePro_400Regular } from '@expo-google-fonts/source-code-pro/400Regular'
import { SourceCodePro_500Medium } from '@expo-google-fonts/source-code-pro/500Medium'
import { GeistMono_400Regular } from '@expo-google-fonts/geist-mono/400Regular'
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono/500Medium'

/** Every font file the app can use, by the family name `fonts.ts` gives it. Only the chosen ones are loaded. */
export const FONT_FILES: Record<string, FontSource> = {
  Inter_400Regular, Inter_500Medium, Inter_400Regular_Italic,
  Geist_400Regular, Geist_500Medium, Geist_400Regular_Italic,
  DMSans_400Regular, DMSans_500Medium, DMSans_400Regular_Italic,
  Manrope_400Regular, Manrope_500Medium,
  JetBrainsMono_400Regular, JetBrainsMono_500Medium,
  FiraCode_400Regular, FiraCode_500Medium,
  SourceCodePro_400Regular, SourceCodePro_500Medium,
  GeistMono_400Regular, GeistMono_500Medium,
}
