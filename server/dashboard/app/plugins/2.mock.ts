/** Without a server (`MANGO_SERVER`), one simulated in the browser: `mock/server.ts`. Never in a build. */
export default defineNuxtPlugin(async () => {
  if (import.meta.dev && useRuntimeConfig().public.mock) (await import('@/mock/server')).start()
})
