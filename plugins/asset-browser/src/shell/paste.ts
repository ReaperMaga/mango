/** Files from the clipboard: copied in a file manager, or a picture copied in another program. */

import type { UploadFile } from '../data/source.ts'
import { strings } from '../strings.ts'

/** What browsers call a picture that is no file anywhere. */
const NAMELESS = /^image\.(\w+)$/i
const two = (n: number) => String(n).padStart(2, '0')

/** `2026-12-27 14.03.21`: sorts by time, and is a name on every system. */
export const stamp = (d: Date) =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`

/** `folders`: there was one among them, which a page cannot look into. */
export function pastedFiles(data: DataTransfer, now = new Date()): { files: UploadFile[]; folders: boolean } {
  const items = [...data.items].filter(i => i.kind === 'file')
  const files: UploadFile[] = []
  let folders = false
  for (const item of items) {
    if (item.webkitGetAsEntry?.()?.isDirectory) {
      folders = true
      continue
    }
    const file = item.getAsFile()
    if (!file) continue
    const nameless = items.length === 1 ? NAMELESS.exec(file.name) : null
    files.push({
      name: nameless ? `${strings.pasted(stamp(now))}.${nameless[1]}` : file.name,
      folder: '',
      size: file.size,
      slice: async (at, length) => file.slice(at, at + length),
    })
  }
  return { files, folders }
}
