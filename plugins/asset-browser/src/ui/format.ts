/** Numbers as people read them. No words here: those are in `strings.ts`. */

import { formatTag } from '../i18n/language.ts'

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`
}

/** 940, 12.4k, 3.1M */
export function shortCount(n: number): string {
  const cut = (v: number) => (v < 99.95 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v)))
  if (n < 1000) return String(n)
  return n < 999_500 ? `${cut(n / 1000)}k` : `${cut(n / 1_000_000)}M`
}

/** Three digits that matter: 0.042, 1.85, 240. */
export function measure(n: number): string {
  return n === 0 ? '0' : Number(n.toPrecision(3)).toLocaleString(formatTag(), { maximumSignificantDigits: 3 })
}

/** 0:03, 12:40, 1:02:03. `fine`: with tenths, for what lasts only a moment. */
export function formatTime(seconds: number, fine = false): string {
  const s = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  // Whole tenths first: 59.96 must not read 0:60.0.
  const tenths = Math.floor(s * 10 + 1e-6)
  const whole = Math.floor(tenths / 10)
  const two = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const text = h ? `${h}:${two(m)}:${two(whole % 60)}` : `${m}:${two(whole % 60)}`
  return fine ? `${text}.${tenths % 10}` : text
}

/** Without the dot, lower case; empty when there is none. */
export function extension(name: string): string {
  const at = name.lastIndexOf('.')
  return at > 0 ? name.slice(at + 1).toLowerCase() : ''
}
