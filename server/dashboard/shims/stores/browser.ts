import { defineStore } from 'pinia'

/** Only named by the types of the plugin API (`~/plugin-host/types.ts`): there is no browser tab here. */
export const useBrowser = defineStore('browser', {})
