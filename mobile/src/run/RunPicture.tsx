import { useState, type ReactNode } from 'react'
import { Image, Pressable, View } from 'react-native'
import type { Attachment } from '~/types/chat'
import type { Capture } from '~/utils/runWorkspace'
import { PictureViewer } from '@/chat/ChatPicture'
import { pictures, usePicture } from '@/chat/usePicture'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { DRAWN, height, line, Text } from '@/ui'

/**
 * A picture a run took, always in the same frame (the desktop's `OrchestratorThumb.vue`), read from the environment like
 * every picture an agent names. A tap shows it full screen, or reads one again that could not be shown.
 */
export function RunPicture({ path, shot, small = false, wide = false }: {
  /** The run's project (`env://…`). */
  path: string
  shot: Capture
  /** A mark in a row, from the preview saved with it where there is one. */
  small?: boolean
  /** As a screen is, lower: several of them stand beside each other. */
  wide?: boolean
}) {
  const tr = useT()
  const s = useStyles()
  const [open, setOpen] = useState(false)
  const file = shot.file
  const thumb = thumbOf(file)
  const frame = (uri: string | null, failed: boolean) => (
    <Pressable
      onPress={() => { if (failed && file) pictures.retry(path, file.path); else setOpen(true) }}
      disabled={!file}
      hitSlop={small ? space[2] : undefined}
      accessibilityRole="imagebutton"
      accessibilityLabel={file ? tr('teamUI.openPicture', { name: shot.title }) : `${shot.title}, ${tr('orchestrator.overview.missingShot')}`}
      accessibilityHint={failed ? tr('m.chat.retryPicture') : undefined}
      style={({ pressed }) => [s.frame, small ? s.small : s.full, wide && s.wide, pressed && s.pressed]}
    >
      {uri
        ? <Image source={{ uri }} accessibilityIgnoresInvertColors resizeMode="cover" style={s.picture} />
        : small
          ? null
          : <View style={s.none} {...DRAWN}><Text variant="caption" tone="subtle" style={s.center}>{tr(!file || failed ? 'orchestrator.overview.missingShot' : 'orchestrator.overview.loadingShot')}</Text></View>}
    </Pressable>
  )
  if (!file) return frame(null, false)
  return (
    <>
      {small && thumb
        ? frame(thumb, false)
        : <Read path={path} file={file}>{(uri, failed) => frame(uri ?? thumb, failed && !thumb)}</Read>}
      {open
        ? <Read path={path} file={file}>{uri => (uri ?? thumb ? <PictureViewer uri={(uri ?? thumb)!} name={shot.title} onClose={() => setOpen(false)} /> : null)}</Read>
        : null}
    </>
  )
}

/** Its small copy, saved with the attachment. Data only: never an address to fetch. */
const thumbOf = (file: Attachment | undefined) => (file?.thumb?.startsWith('data:image/') ? file.thumb : null)

function Read({ path, file, children }: { path: string; file: Attachment; children: (uri: string | null, failed: boolean) => ReactNode }) {
  const state = usePicture(path, file.path)
  return children(state.status === 'ready' ? state.uri : null, state.status === 'error')
}

const useStyles = makeStyles(t => ({
  frame: { overflow: 'hidden', borderWidth: line.box, borderColor: t.colors.line, backgroundColor: t.colors.bgInset, borderCurve: 'continuous' },
  full: { alignSelf: 'stretch', aspectRatio: 1.6, minHeight: height.row, borderRadius: t.radius.sm },
  wide: { aspectRatio: 16 / 9 },
  small: { width: 44, height: 28, borderRadius: t.radius.xs },
  pressed: { borderColor: t.colors.lineStrong },
  picture: { width: '100%', height: '100%' },
  none: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[2] },
  center: { textAlign: 'center' },
}))
