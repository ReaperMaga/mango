/** Small attachments live with their item so revision checks, sync and undo cover the bytes too. */
const prefix = 'attachment:'
export function attachment(name: string, bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return prefix + encodeURIComponent(name) + ',' + btoa(binary)
}

export function fileInfo(value: string) {
  if (!value.startsWith(prefix)) return null
  const comma = value.indexOf(',')
  if (comma < prefix.length || comma > 4096) return null
  try {
    const name = decodeURIComponent(value.slice(prefix.length, comma)).replace(/[<>:"/\\|?*\p{C}]/gu, '_')
    const data = value.slice(comma + 1)
    if (!name || /^\.+$/.test(name) || data.length % 4 || data.length > 1048576 || !/^[a-zA-Z0-9+/]*={0,2}$/.test(data)) return null
    const image = data.startsWith('iVBORw0KGgo') ? 'png' : data.startsWith('/9j/') ? 'jpeg' : data.startsWith('R0lGOD') ? 'gif' : null
    return { name, data, preview: image ? 'data:image/' + image + ';base64,' + data : null }
  } catch { return null }
}

/** Downloads are explicit clicks. Never treat a server-provided name as a writable project path. */
export function downloadFile(file: NonNullable<ReturnType<typeof fileInfo>>) {
  const bytes = Uint8Array.from(atob(file.data), c => c.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
