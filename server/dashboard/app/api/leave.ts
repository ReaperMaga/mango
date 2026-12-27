/** Going to another site and coming back (GitHub). The preview's simulated server answers for it instead. */
let go = (url: string) => { location.assign(url) }
export const setLeave = (f: (url: string) => void) => { go = f }
export const leaveTo = (url: string) => go(url)
