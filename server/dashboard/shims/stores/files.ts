import { defineStore } from 'pinia'

/** No editor here: nothing is open that a renamed environment could take along. */
export const useFiles = defineStore('files', {
  actions: {
    async holdInstance(_hostId: string, _from: string, _to: string): Promise<() => void> { return () => {} },
    moveUnsaved(_hostId: string, _from: string, _to: string) {},
  },
})
