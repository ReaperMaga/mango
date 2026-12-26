import { defineStore } from 'pinia'
import type { Thread } from '~/types/chat'

/** No chats here. */
export const useThreads = defineStore('threads', {
  actions: {
    byId(_id: string): Thread | null { return null },
    moveEnvInstance(_hostId: string, _from: string, _to: string) {},
  },
})
