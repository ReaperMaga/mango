import { useState, useEffect } from 'react'
import { File, Paths } from 'expo-file-system'
import { randomUUID } from 'expo-crypto'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import { fromBase64 } from '@/remote/bytes'
import { Banner, Button, Spinner } from '@/ui'
import { messageOf } from './names'
import { useStrings } from '@/state/strings'

export function MediaPreview({ data, extension }: { data: string; extension: string }) {
  const [uri, setUri] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!/^(mp3|wav|m4a|mp4|mov|webm)$/.test(extension)) return
    const file = new File(Paths.cache, 'preview-' + randomUUID() + '.' + extension)
    try {
      const bytes = fromBase64(data)
      if (!bytes) throw new Error('Unreadable media.')
      file.write(bytes)
      setUri(file.uri)
    } catch (e) { setError(messageOf(e)) }
    return () => { try { if (file.exists) file.delete() } catch { /* OS cache */ } }
  }, [data, extension])
  if (error) return <Banner message={error} />
  if (!uri) return <Spinner label="Loading" />
  return /^(mp3|wav|m4a)$/.test(extension) ? <Audio uri={uri} /> : <Video uri={uri} />
}

function Video({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri)
  return <VideoView style={{ width: '100%', aspectRatio: 16 / 9 }} player={player} nativeControls />
}

function Audio({ uri }: { uri: string }) {
  const player = useAudioPlayer(uri)
  const status = useAudioPlayerStatus(player)
  const tr = useStrings()
  return <Button label={tr(status.playing ? 'Pause' : 'Play')} onPress={() => {
    if (status.playing) player.pause()
    else player.play()
  }} />
}
