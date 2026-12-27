/**
 * A plugin's ES modules from their text: a blob URL imported as a module. The `sourceURL` names it in stack traces and the
 * devtools. Such a module can't import anything.
 */
export async function importModule(code: string, id: string, path: string): Promise<Record<string, unknown>> {
  const src = `${code}\n//# sourceURL=mango-plugin://${encodeURIComponent(id)}/${path.replace(/[^\w./-]/g, '_')}\n`
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))
  try {
    return await import(/* @vite-ignore */ url) as Record<string, unknown>
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Loads each module the first time it is asked for, and keeps it. One that failed is tried again. */
export function keptModules(load: (path: string) => Promise<unknown>): (path: string) => Promise<unknown> {
  const kept = new Map<string, Promise<unknown>>()
  return (path) => {
    const there = kept.get(path)
    if (there) return there
    const loading = load(path)
    kept.set(path, loading)
    loading.catch(() => { if (kept.get(path) === loading) kept.delete(path) })
    return loading
  }
}
