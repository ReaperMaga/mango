import { defineStore } from 'pinia'
import type { AgentId } from '~/types/chat'

/** No chats here, so there is no list of models that a sign-in in an environment could make out of date. */
export const useModels = defineStore('models', {
  actions: {
    forget(_agent: AgentId) {},
  },
})
