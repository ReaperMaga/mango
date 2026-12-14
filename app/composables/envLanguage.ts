import type * as Monaco from 'monaco-editor'
import { ENV_LANGUAGE } from '~/utils/envFiles'

/**
 * `.env` files as a language of their own: Monaco has none, and INI is not one (it knows
 * `[sections]` and `key: value`, and reads a value as a string regardless of dotenv's quoting).
 * Values follow dotenv's rules: an optional `export `, `#` comments, literal '…' and `…`, "…" with
 * escapes, and `${VAR}` references the loaders expand.
 */

export const ENV = ENV_LANGUAGE

const conf: Monaco.languages.LanguageConfiguration = {
  comments: { lineComment: '#' },
  brackets: [],
  autoClosingPairs: [
    { open: '"', close: '"' },
    { open: '\'', close: '\'' },
    { open: '`', close: '`' },
  ],
  surroundingPairs: [
    { open: '"', close: '"' },
    { open: '\'', close: '\'' },
    { open: '`', close: '`' },
  ],
  // `KEY` or `KEY.NAME`, as dotenv loaders accept them.
  wordPattern: /[A-Za-z_][\w.-]*/g,
}

const language: Monaco.languages.IMonarchLanguage = {
  defaultToken: '',
  tokenPostfix: '',
  brackets: [],
  // The line being tokenized carries its `\n`, so a value can end with the line (quoted values,
  // which dotenv lets span lines, keep it as part of their string and go on).
  includeLF: true,
  tokenizer: {
    // `KEY=value` a line, with an optional `export ` and spaces around `=`.
    root: [
      [/[ \t]+/, ''],
      [/\n/, ''],
      [/#[^\n]*/, 'comment'],
      [/export\b/, 'keyword'],
      [/[A-Za-z_][\w.-]*(?=\s*=)/, 'key'],
      [/=/, { token: 'delimiter', next: '@value' }],
      [/[^\s#=]+/, ''],
    ],
    // Right after `=`: `#` is part of the value here, as in `COLOR=#ffcc00`.
    value: [
      [/[ \t]+/, { token: '', switchTo: '@valueAfterSpace' }],
      { include: '@valueText' },
      [/\n/, { token: '', next: '@pop' }],
    ],
    // Past a space: `KEY=value # comment` is a comment, while `KEY=va#lue` stayed one value.
    valueAfterSpace: [
      [/[ \t]+/, ''],
      [/#[^\n]*/, { token: 'comment', next: '@pop' }],
      { include: '@valueText' },
      [/\n/, { token: '', next: '@pop' }],
    ],
    valueText: [
      // A reference is one token, so its name is coloured apart from the string around it.
      [/\$\{[^}]+\}/, 'variable.name'],
      [/"/, { token: 'string.quote', next: '@double' }],
      [/'/, { token: 'string.quote', next: '@single' }],
      [/`/, { token: 'string.quote', next: '@backtick' }],
      [/[^\s"'`$]+/, 'string'],
      [/\$/, 'string'],
    ],
    // Quoted values may span lines, as dotenv loaders allow.
    double: [
      [/\$\{[^}]+\}/, 'variable.name'],
      [/[^\\"$]+/, 'string'],
      [/\\./, 'string.escape'],
      [/\$/, 'string'],
      [/"/, { token: 'string.quote', next: '@pop' }],
    ],
    // Single quotes and backticks are literal: no escapes, no `${VAR}`.
    single: [
      [/[^']+/, 'string'],
      [/'/, { token: 'string.quote', next: '@pop' }],
    ],
    backtick: [
      [/[^`]+/, 'string'],
      [/`/, { token: 'string.quote', next: '@pop' }],
    ],
  },
}

/** Once, before the first model: `.env` files open as this language from then on. */
export function registerEnv(monaco: typeof Monaco) {
  monaco.languages.register({ id: ENV, filenames: ['.env'], extensions: ['.env'], aliases: ['Dotenv', 'dotenv', 'env'] })
  monaco.languages.setLanguageConfiguration(ENV, conf)
  monaco.languages.setMonarchTokensProvider(ENV, language)
}
