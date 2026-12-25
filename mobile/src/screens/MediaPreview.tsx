import { useT } from '@/i18n'

export function MediaPreview({ data, extension, name }: { data: string; extension: string; name: string }) {
  const tr = useT()
  const audio = /^(mp3|wav|m4a)$/.test(extension)
  const src = 'data:' + (audio ? 'audio/' : 'video/') + extension + ';base64,' + data
  const label = tr('files.media.player', { name })
  return audio ? <audio controls src={src} aria-label={label} /> : <video controls src={src} aria-label={label} style={{ maxWidth: '100%' }} />
}
