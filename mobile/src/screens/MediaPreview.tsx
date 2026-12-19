export function MediaPreview({ data, extension }: { data: string; extension: string }) {
  const audio = /^(mp3|wav|m4a)$/.test(extension)
  const src = 'data:' + (audio ? 'audio/' : 'video/') + extension + ';base64,' + data
  return audio ? <audio controls src={src} /> : <video controls src={src} style={{ maxWidth: '100%' }} />
}
