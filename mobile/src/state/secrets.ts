/** Where the phone keeps a short secret that is no SSH key. */
export interface Secrets {
  get(name: string): Promise<string | null>
  set(name: string, value: string): Promise<void>
  remove(name: string): Promise<void>
}

/** The web preview and tests have no safe place, so nothing outlives the page. The app's is `secrets.native.ts`. */
export function memorySecrets(): Secrets {
  const kept = new Map<string, string>()
  return {
    async get(name) { return kept.get(name) ?? null },
    async set(name, value) { kept.set(name, value) },
    async remove(name) { kept.delete(name) },
  }
}

export const secrets: Secrets = memorySecrets()
