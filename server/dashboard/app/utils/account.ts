import type { Role } from '@/api/types'

/** As the server checks them: said before asking it. */
export const validHandle = (v: string) => /^[a-z\d][a-z\d._-]{0,31}$/i.test(v)
export const validName = (v: string) => { const n = v.trim(); return !!n && [...n].length <= 64 && !n.startsWith('@') }
export const validPassword = (v: string) => [...v].length >= 10
/** A handle from a name typed first: "Ada Lovelace" -> "ada-lovelace". */
export const handleFrom = (name: string) =>
  name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 32).replace(/-+$/, '')
export const cap = <T extends string>(s: T) => (s[0]!.toUpperCase() + s.slice(1)) as Capitalize<T>
export const isAdmin = (role: Role | undefined) => role === 'owner' || role === 'admin'
