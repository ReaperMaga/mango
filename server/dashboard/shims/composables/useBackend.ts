import type { Commands, Events } from '~/types/ipc'
import { api } from '@/api/http'
import { on as listen } from '@/api/events'
import { reason } from '@/api/errors'

/**
 * The desktop's bridge to its backend, over the network: the same commands and events, run by Mango Server
 * (`POST /api/call/{command}`, `GET /api/events`).
 */
export const isTauri = () => false

/** What the desktop asks of the computer it runs on, which a server has nothing to say about. */
const LOCAL: { [K in keyof Commands]?: () => Commands[K][1] } = {
  lore_servers: () => [],
  gitlab_hosts: () => [],
}

export async function call<K extends keyof Commands>(command: K, args?: Commands[K][0]): Promise<Commands[K][1]> {
  const own = LOCAL[command]
  if (own) return own() as Commands[K][1]
  try {
    return await api<Commands[K][1]>('POST', `/api/call/${command}`, args ?? {})
  } catch (e) {
    throw new Error(reason(e))
  }
}

export const on = <E extends keyof Events>(event: E, handler: (payload: Events[E]) => void): Promise<() => void> => listen(event, handler)

/** Files are on the person's computer, not where the machines are reached from. */
export const pickFiles = async (_title?: string): Promise<string[]> => []

export async function openExternal(url: string) {
  window.open(url, '_blank', 'noopener')
}
