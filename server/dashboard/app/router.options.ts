import type { RouterConfig } from '@nuxt/schema'

/** The page scrolls inside the sheet (`layouts/default.vue`), and an invite's `#token` is no place on the page. */
export default <RouterConfig>{ scrollBehavior: () => false }
