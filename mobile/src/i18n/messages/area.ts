/** One message of the phone's own: English, German, Russian. Plural forms are parted by ` | `: two, in Russian three. */
export type Row = readonly [en: string, de: string, ru: string]

/** One file of messages, by their names. `satisfies Area` makes a missing language a type error. */
export type Area = Readonly<Record<string, Row>>
