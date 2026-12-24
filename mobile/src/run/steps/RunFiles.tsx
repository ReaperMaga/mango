import { View } from 'react-native'
import { FileText } from 'lucide-react-native'
import type { Attachment } from '~/types/chat'
import { redactCredentials } from '~/utils/runRedaction'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { DRAWN, height, icon, line, Text } from '@/ui'
import { RunPicture } from '../RunPicture'

/** Files sent along with a goal or a message: pictures open full screen, the others are named. */
export function RunFiles({ path, files }: { path: string; files: readonly Attachment[] | undefined }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  if (!files?.length) return null
  return (
    <View style={s.files} accessibilityLabel={tr('chat.attachments')}>
      {files.map((file) => {
        const name = redactCredentials(file.name)
        const image = file.kind === 'image'
        return (
          <View key={file.id} style={s.file} accessible={!image} accessibilityLabel={image ? undefined : name}>
            {image
              ? <RunPicture path={path} shot={{ id: file.id, phase: '', group: file.id, title: name, file }} small />
              : <FileText size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
            <Text variant="bodySm" numberOfLines={1} style={s.name} {...(image ? DRAWN : null)}>{name}</Text>
          </View>
        )
      })}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  files: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: height.row,
    maxWidth: '100%',
    paddingHorizontal: space[2],
    borderWidth: line.box,
    borderColor: t.colors.line,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  name: { flexShrink: 1 },
}))
