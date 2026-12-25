import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

/**
 * Tests run in plain Node. The aliases match tsconfig `paths` and metro.config.js:
 * `~/…` is the desktop's shared code (`../app`), `@/…` this app's `src`.
 */
export default defineConfig({
  // Every file compiles with this app's tsconfig, the shared `../app` ones too: the nearest one to
  // those is the repository's, which points at `.nuxt/`, generated only for the desktop.
  tsconfig: fileURLToPath(new URL('./tsconfig.json', import.meta.url)),
  resolve: {
    alias: [
      { find: /^~\//, replacement: fileURLToPath(new URL('../app/', import.meta.url)) },
      { find: /^@\//, replacement: fileURLToPath(new URL('./src/', import.meta.url)) },
    ],
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Many tests run the ported scripts and git for real, several processes each: on a busy machine 5 s is not enough.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
})
