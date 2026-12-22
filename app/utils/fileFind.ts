/**
 * Finding a file by typing part of its name: every word typed must be in its path. Files whose name starts with the
 * text come first, then those with it in the name, then the rest; shorter paths before longer ones.
 * Plain functions, testable in Node.
 */
export function findFiles(paths: readonly string[], query: string, limit = 200): string[] {
  const text = query.trim().replaceAll('\\', '/').toLowerCase()
  if (!text) return []
  const words = text.split(/\s+/)
  const hits: Array<{ path: string; rank: number }> = []
  for (const path of paths) {
    const low = path.toLowerCase()
    if (!words.every(w => low.includes(w))) continue
    const name = low.slice(low.lastIndexOf('/') + 1)
    hits.push({ path, rank: name === text ? 0 : name.startsWith(text) ? 1 : name.includes(text) ? 2 : words.every(w => name.includes(w)) ? 3 : 4 })
  }
  hits.sort((a, b) => a.rank - b.rank || a.path.length - b.path.length || (a.path < b.path ? -1 : 1))
  return hits.slice(0, limit).map(h => h.path)
}
