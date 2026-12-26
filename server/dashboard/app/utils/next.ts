/** A place on this dashboard to go on to, from the address bar: a path here, or the overview. Never another site. */
export function localPath(value: unknown): string {
  if (typeof value !== 'string' || !/^\/(?![/\\])/.test(value) || /[\u0000-\u001f\\]/.test(value)) return '/'
  try {
    const url = new URL(value, 'http://here.invalid')
    return url.host === 'here.invalid' && url.pathname !== '/login' ? url.pathname + url.search + url.hash : '/'
  } catch {
    return '/'
  }
}
