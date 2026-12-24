import { phone } from './messages'
import type { Area } from './messages/area'
import type { Key } from './translate'

/** The phone's messages by their English text; the first of two alike wins. */
const own = new Map<string, Key>()
for (const [area, rows] of Object.entries(phone) as Array<[string, Area]>) {
  for (const [name, [english]] of Object.entries(rows)) if (!own.has(english)) own.set(english, `m.${area}.${name}` as Key)
}

/**
 * The message an English text stands for. Mango's own refusals come as English errors from where nobody knows the
 * language (`src/remote`); a screen shows them in the person's.
 */
export const keyOfText = (text: string): Key | undefined => own.get(text)
