import type * as Monaco from 'monaco-editor'

/**
 * Vue single-file components as a language of their own, so a language server can answer for them
 * (Monaco has none; read as HTML, the script was only coloured). The tokenizer is HTML's, with the
 * script in TypeScript or JavaScript by its `lang`, the style in CSS, SCSS or Less, and template
 * expressions (`{{ }}`, `:prop`, `@event`, `v-…`, `#slot`) in TypeScript.
 */

export const VUE = 'vue'

const EMPTY_ELEMENTS = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']

const conf: Monaco.languages.LanguageConfiguration = {
  wordPattern: /(-?\d*\.\d\w*)|([^`~!@$^&*()=+[{\]}\\|;:'",.<>/\s]+)/g,
  comments: { blockComment: ['<!--', '-->'] },
  brackets: [['<!--', '-->'], ['<', '>'], ['{', '}'], ['(', ')'], ['[', ']']],
  autoClosingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
    { open: '\'', close: '\'' },
    { open: '`', close: '`', notIn: ['string', 'comment'] },
  ],
  surroundingPairs: [
    { open: '"', close: '"' },
    { open: '\'', close: '\'' },
    { open: '`', close: '`' },
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '<', close: '>' },
  ],
  folding: {
    markers: { start: /^\s*<!--\s*#region\b.*-->/, end: /^\s*<!--\s*#endregion\b.*-->/ },
  },
}

/** Enter between `<tag>` and `</tag>` opens an indented line; the rules need Monaco's enum. */
function onEnterRules(monaco: typeof Monaco): Monaco.languages.OnEnterRule[] {
  const notEmpty = `(?!(?:${EMPTY_ELEMENTS.join('|')})\\b)`
  return [
    {
      beforeText: new RegExp(`<${notEmpty}([_:\\w][_:\\w\\-.\\d]*)([^/>]*(?!/)>)[^<]*$`, 'i'),
      afterText: /^<\/([_:\w][_:\w\-.\d]*)\s*>$/i,
      action: { indentAction: monaco.languages.IndentAction.IndentOutdent },
    },
    {
      beforeText: new RegExp(`<${notEmpty}(\\w[\\w\\d\\-]*)([^/>]*(?!/)>)[^<]*$`, 'i'),
      action: { indentAction: monaco.languages.IndentAction.Indent },
    },
  ]
}

/** Which embedded language a `lang` value means; the default when it names none Monaco has. */
const SCRIPT_LANGS: Record<string, string> = { ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript' }
const STYLE_LANGS: Record<string, string> = { css: 'css', scss: 'scss', sass: 'scss', less: 'less', postcss: 'css' }

/** A tag's attributes, up to `>`, where `lang` picks what is inside. `kind`: script or style. */
function blockStates(kind: 'script' | 'style', langs: Record<string, string>, fallback: string) {
  const end = new RegExp(`(<\\/)(${kind}\\s*)(>)`)
  const states: Record<string, Monaco.languages.IMonarchLanguageRule[]> = {
    [kind]: [
      [/lang/, 'attribute.name', `@${kind}Lang`],
      [/"([^"]*)"/, 'attribute.value'],
      [/'([^']*)'/, 'attribute.value'],
      [/[\w-]+/, 'attribute.name'],
      [/=/, 'delimiter'],
      [/>/, { token: 'delimiter', next: `@${kind}Embedded.${fallback}`, nextEmbedded: fallback }],
      [/[ \t\r\n]+/, ''],
      [end, ['delimiter', 'tag', { token: 'delimiter', next: '@pop' }]],
    ],
    [`${kind}Lang`]: [
      [/=/, 'delimiter'],
      ...Object.entries(langs).flatMap(([lang, id]): Monaco.languages.IMonarchLanguageRule[] => [
        [new RegExp(`"${lang}"|'${lang}'`), { token: 'attribute.value', switchTo: `@${kind}With.${id}` }],
      ]),
      [/"[^"]*"|'[^']*'/, { token: 'attribute.value', switchTo: `@${kind}With.${fallback}` }],
      [/>/, { token: 'delimiter', next: `@${kind}Embedded.${fallback}`, nextEmbedded: fallback }],
      [/[ \t\r\n]+/, ''],
      [new RegExp(`<\\/${kind}\\s*>`), { token: '@rematch', next: '@pop' }],
    ],
    // $S2: the embedded language, from the state's name.
    [`${kind}With`]: [
      [/>/, { token: 'delimiter', next: `@${kind}Embedded.$S2`, nextEmbedded: '$S2' }],
      [/"([^"]*)"/, 'attribute.value'],
      [/'([^']*)'/, 'attribute.value'],
      [/[\w-]+/, 'attribute.name'],
      [/=/, 'delimiter'],
      [/[ \t\r\n]+/, ''],
      [new RegExp(`<\\/${kind}\\s*>`), { token: '@rematch', next: '@pop' }],
    ],
    [`${kind}Embedded`]: [
      [new RegExp(`<\\/${kind}`), { token: '@rematch', next: '@pop', nextEmbedded: '@pop' }],
      [/[^<]+/, ''],
    ],
  }
  return states
}

const language: Monaco.languages.IMonarchLanguage = {
  defaultToken: '',
  tokenPostfix: '.vue',
  tokenizer: {
    root: [
      [/<!--/, 'comment', '@comment'],
      [/(<)(script)\b/, ['delimiter', { token: 'tag', next: '@script' }]],
      [/(<)(style)\b/, ['delimiter', { token: 'tag', next: '@style' }]],
      [/(<)((?:[\w-]+:)?[\w-]+)(\s*)(\/>)/, ['delimiter', 'tag', '', 'delimiter']],
      [/(<)((?:[\w-]+:)?[\w.-]+)/, ['delimiter', { token: 'tag', next: '@otherTag' }]],
      [/(<\/)((?:[\w-]+:)?[\w.-]+)/, ['delimiter', { token: 'tag', next: '@otherTag' }]],
      [/\{\{/, { token: 'delimiter.bracket', next: '@interpolation', nextEmbedded: 'typescript' }],
      [/\}\}/, 'delimiter.bracket'],
      [/</, 'delimiter'],
      [/[^<{}]+/, ''],
      [/[{}]/, ''],
    ],
    interpolation: [
      [/\}\}/, { token: '@rematch', next: '@pop', nextEmbedded: '@pop' }],
      [/[^}]+/, ''],
      [/\}/, ''],
    ],
    comment: [
      [/-->/, 'comment', '@pop'],
      [/[^-]+/, 'comment.content'],
      [/./, 'comment.content'],
    ],
    otherTag: [
      [/\/?>/, 'delimiter', '@pop'],
      // A directive's value is an expression: `:prop`, `@event`, `#slot`, `v-if`, `v-on:click.stop`.
      [/(?:[:@#]|v-)[\w\-.:[\]]*/, 'attribute.name', '@directive'],
      [/"([^"]*)"/, 'attribute.value'],
      [/'([^']*)'/, 'attribute.value'],
      [/[\w-]+/, 'attribute.name'],
      [/=/, 'delimiter'],
      [/[ \t\r\n]+/, ''],
    ],
    // After a directive's name: its `=`, then the quoted expression in TypeScript.
    directive: [
      [/[ \t\r\n]*=[ \t\r\n]*/, 'delimiter'],
      [/"/, { token: 'attribute.value', switchTo: '@directiveDouble', nextEmbedded: 'typescript' }],
      [/'/, { token: 'attribute.value', switchTo: '@directiveSingle', nextEmbedded: 'typescript' }],
      // A directive without a value (`v-else`), or the tag ending.
      [/(?=[\s/>])|$/, { token: '', next: '@pop' }],
      [/[^\s/>]+/, 'attribute.name', '@pop'],
    ],
    // One state per quote: the other one is a string inside the expression.
    directiveDouble: [
      [/"/, { token: '@rematch', switchTo: '@directiveEnd', nextEmbedded: '@pop' }],
      [/[^"]+/, ''],
    ],
    directiveSingle: [
      [/'/, { token: '@rematch', switchTo: '@directiveEnd', nextEmbedded: '@pop' }],
      [/[^']+/, ''],
    ],
    directiveEnd: [
      [/["']/, 'attribute.value', '@pop'],
    ],
    ...blockStates('script', SCRIPT_LANGS, 'javascript'),
    ...blockStates('style', STYLE_LANGS, 'css'),
  },
}

/** Once, before the first model: `.vue` files open as this language from then on. */
export function registerVue(monaco: typeof Monaco) {
  monaco.languages.register({ id: VUE, extensions: ['.vue'], aliases: ['Vue', 'vue'] })
  monaco.languages.setLanguageConfiguration(VUE, { ...conf, onEnterRules: onEnterRules(monaco) })
  monaco.languages.setMonarchTokensProvider(VUE, language)
}
