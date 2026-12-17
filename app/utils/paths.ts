/** Last segment of a path, for both / and \\ separators. */
export const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p

/** The separator a path uses: backslash for Windows paths, slash otherwise. */
export const sepOf = (p: string) => (p.includes('\\') && !p.includes('/') ? '\\' : '/')

/** `base` with exactly one trailing separator. */
export const withTrailingSep = (base: string) => (/[\\/]$/.test(base) ? base : base + sepOf(base))

/** Use the nearest distinguishing folder for equal display names, including renamed projects. */
export function projectLabel(name: string, path: string, peers: string[]) {
  if (peers.length < 2) return name
  const parts = (p: string) => p.split(/[\\/]+/).filter(Boolean).reverse()
  const others = peers.filter(p => p !== path).map(parts)
  const folder = parts(path).find((part, i) => part !== name && others.every(p => p[i] !== part))
  return name + ' · ' + (folder ?? path)
}
