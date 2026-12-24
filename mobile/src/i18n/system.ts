/** The browser's languages, in the order the person prefers them (the web preview; the phone uses `system.native.ts`). */
export function systemLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return []
  return navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : []
}
