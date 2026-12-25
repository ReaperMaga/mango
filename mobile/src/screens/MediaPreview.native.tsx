import { useState, useEffect } from 'react'
import { File, Paths } from 'expo-file-system'
import { randomUUID } from 'expo-crypto'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import { fromBase64 } from '@/remote/bytes'
import { Pause, Play } from 'lucide-react-native'
import { useT } from '@/i18n'
import { Banner, Button, Status } from '@/ui'
import { messageOf } from './names'

/** A recording from the project. It is played from a file in the app's cache that goes with the screen. */
export function MediaPreview({ data, extension, name }: { data: string; extension: string; name: string }) {
  const tr = useT()
  const [uri, setUri] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!/^(mp3|wav|m4a|mp4|mov|webm)$/.test(extension)) return
    const file = new File(Paths.cache, 'preview-' + randomUUID() + '.' + extension)
    try {
      const bytes = fromBase64(data)
      if (!bytes) { setError(''); return }
      file.write(bytes)
      setUri(file.uri)
    } catch (e) { setError(messageOf(e)) }
    return () => { try { if (file.exists) file.delete() } catch { /* OS cache */ } }
  }, [data, extension])
  if (error !== null) return <Banner tone="error" title={error ? tr('files.editor.couldNotOpen', { name }) : undefined} message={error || tr('m.tools.wrongKind')} />
  if (!uri) return <Status label={tr('common.actions.loading')} tone="busy" />
  return /^(mp3|wav|m4a)$/.test(extension) ? <Audio uri={uri} name={name} /> : <Video uri={uri} name={name} />
}

function Video({ uri, name }: { uri: string; name: string }) {
  const tr = useT()
  const player = useVideoPlayer(uri)
  return <VideoView style={{ width: '100%', aspectRatio: 16 / 9 }} player={player} nativeControls accessibilityLabel={tr('files.media.player', { name })} />
}

function Audio({ uri, name }: { uri: string; name: string }) {
  const player = useAudioPlayer(uri)
  const status = useAudioPlayerStatus(player)
  const tr = useT()
  return <Button icon={status.playing ? Pause : Play} label={tr(status.playing ? 'orchestrator.overview.pause' : 'm.tools.play')} accessibilityHint={tr('files.media.player', { name })} onPress={() => {
    if (status.playing) player.pause()
    else player.play()
  }} />
}
