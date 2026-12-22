// Credentials, before anything else reads the text: a value is removed whole, never only its first word.
//
// The unit of every value is one shell word: unquoted characters and quoted fragments with nothing between them, so
// `"a"b'c'` is one argument, as a shell reads it. Quotes may hold line breaks, and one left open runs to the (bounded)
// end of input. An apostrophe in a contraction (it's, don't) is a letter, not a quote. Prose rules read a single
// quoted fragment or unquoted run instead (QUOTED_OR_WORD), so the words after a value stay.
const QUOTE = String.raw`"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|'(?:\\[\s\S]|[^'\\])*(?:'|\\?$)|\x60[^\x60]*(?:\x60|$)`
const WORD = String.raw`(?:\\[\s\S]|(?<=[A-Za-z])'(?=(?:s|t|re|ll|ve|d|m)(?![A-Za-z]))|[^\s"'\x60\\]|${QUOTE})+`
const QUOTED_OR_WORD = String.raw`(?:${QUOTE}|(?:\\[\s\S]|[^\s"'\x60\\])+\\?)`
// Model usage is everyday text here: token usage, counts, budgets and limits are not credentials.
const METRIC = String.raw`(?:usage|counts?|budgets?|limits?|totals?|spend|spent|used|consumption|costs?|window|estimates?)`
const SECRET_NAME = String.raw`[\w.-]{0,40}(?:passw(?:or)?d|passphrase|(?:\b|[_-])(?:pass|pw|auth)\b|pwd|secret|token(?!s\b|s?[_-]?${METRIC}\b)|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|credentials?|cookie|session[_-]?(?:id|key))[\w.-]{0,40}`
// Mask a whole disclosure rather than mistaking a verb or account name
// for the value. Periods inside words and quoted line breaks are not ends.
const SECRET_NOUN = /(?:passwords?|passwd|passphrases?|passcode|pwd|pw|pin|(?:api|access|private)[ _-]?key|(?:client[ _-]?)?secret|(?:access[ _-]?|auth[ _-]?|refresh[ _-]?)?token|credentials?|creds|zugangsdaten|[\p{L}-]{0,40}(?:passwort|kennwort|schlüssel)|пароль|токен|(?:api[ _-]?)?ключ)/u.source
const CLAUSE = /(?:"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|'(?:\\[\s\S]|[^'\\])*(?:'|\\?$)|\x60[^\x60]*(?:\x60|$)|[^\x60'".]|\.(?!\s|$))+/.source
const BOUNDARY = /(?<![\p{L}\d_])/u.source
const END = /(?![\p{L}\d_])/u.source
// Descriptive terms may follow a credential noun. An assignment, quotation,
// account pair or opaque value still wins, even after a feature name.
const FEATURE = /^(?:fields?|validation|rotation|inputs?|forms?|refresh|features?|settings?|reset|strength|meters?|parsing|parser|entry|storage|requirements?|policy|recovery|visibility|expiry|expiration|management|protection|prompts?|verification|generation|hashing|and|or|for (?:the )?api key|for (?:each|every) (?:user|account)|и|или|хранится|хранятся|теперь|сброшен|обновляется|отображается|проверяется|скрывается|защищает|требуется|сохраняется|изменяется|можно|обновл[её]н|измен[её]н|скрыт|вводится|защищ[её]н|сохран[её]н|не|должен|в|для сброса)(?![\p{L}\d_])/iu
const STATUS = /^(?:(?:is|was|has been|ist|wurde)\s+)?(?:(?:now|still|already)\s+)?(?:ready|sent|available|complete|completed|working|successful|improved|implemented|added|securely|safely|parsed|validated|refreshed|revoked|rotated|renewed|invalidated|updated|changed|hidden|required|optional|enabled|disabled|missing|expired|stored|saved|valid|invalid|verified|possible|necessary|unavailable|blocked|broken|fixed|failed|supported|visible|masked|encrypted|reset|in|to|from|via)(?![\p{L}\d_])/iu
// Match adjacent letter/digit pairs without rescanning a long word from every offset.
const OPAQUE = /[:=|→"'\x60\/]|->|\b[A-Z]{4,}\b|[\p{L}][\d_@!]|(?:^|\s)\d{4,}|[a-z][A-Z]/u
// A field or lifecycle term can itself be the label of an unquoted value.
const LABEL = /^(?:(?:fields?|inputs?|validation|rotation|refresh|reset|settings?|entry|parsing|strength|meter|forms?)\s+)+([\p{L}\d_-]+)/iu
const CONTINUATION = /^(?:and|or|for|in|of|on|to|from|is|was|are|has|with|by|via|at|as|when|now|requires?|checks?|rules?|emails?|pages?|links?|forms?|flow|dialog|buttons?|fields?|inputs?|meter|validation|logic|errors?|tests?|works?|fails?|supports?|changes?|state|handling|support|code|messages?|options?|policy|ux|ui)$/iu
const ASSIGNMENT = /\b(?:contains?|equals?|value|from|to|set|as|was|is|ist|lautet)\b/gi
const DESCRIPTIVE = /^(?:require|the|a|an|continue|empty|each|every|settings|keychain|work)\b/i
function prose(match: string, rest: string) {
  const words = rest.trim()
  if (FEATURE.test(words) || STATUS.test(words)) {
    const next = LABEL.exec(words)?.[1]
    if (OPAQUE.test(words) || (next && !CONTINUATION.test(next) && !STATUS.test(next))) return '[credential]'
    for (const verb of words.matchAll(ASSIGNMENT)) {
      const after = words.slice(verb.index + verb[0].length).trimStart()
      if (!STATUS.test(after) && !DESCRIPTIVE.test(after)) return '[credential]'
    }
    return match
  }
  return '[credential]'
}

const MODIFIERS = /(?:(?:the|my|a|an|our|your|its|new|old|current|previous|actual|temporary|admin|database|db|login|account|das|der|mein)\s+){0,4}/.source
const REVERSED = /(?:,\s*|\s+(?:as|is|was|als|ist|как|это|=|→|->)\s+|\s+\()/.source

// Authentication headers: name, scheme and value go together, with continuation lines. `Authorization:` is also a
// heading in prose, so it needs a scheme or an opaque value after it; cookies need a `name=`.
const SCHEME = String.raw`(?:[Bb]earer|[Bb]asic|[Tt]oken|[Dd]igest|[Nn]egotiate|NTLM|AWS4-HMAC-SHA256|[Aa]pi[Kk]ey|[Hh]awk)\b`
const OPAQUE_VALUE = String.raw`\S*\d|[A-Z0-9_]{6,}(?!\w)|\S{24,}`
const HEADER_NAME = String.raw`(?:[Pp]roxy-)?[Aa]uthorization["']?[ \t]*:[ \t]*(?=["']?(?:${SCHEME}|${OPAQUE_VALUE}))|(?:[Ss]et-)?[Cc]ookie["']?[ \t]*:[ \t]*(?=["']?[^\s=;:"']{1,100}=)|[Xx]-[\w-]{0,40}(?:[Aa]uth|[Kk]ey|KEY|[Tt]oken|TOKEN|[Ss]ecret|SECRET|[Ss]ession|[Ss]ignature)[\w-]{0,40}["']?[ \t]*:`
/** A header given to a command (`-H`, `--header`): any authentication header, whole, as one shell word. */
const SHELL_HEADER = /^["']?\s*(?:(?:proxy-)?authorization|(?:set-)?cookie|x-[\w-]{0,40}(?:auth|key|token|secret|session|signature)[\w-]{0,40})\s*:\s*\S/i

// Commands whose flag takes a secret: `-p VALUE`, `-p=VALUE`, and `-pVALUE` where the tool accepts it.
const COMMAND_FLAGS: readonly { commands: string, flags: string, attached?: boolean }[] = [
  { commands: 'mysql|mysqldump|mysqladmin|mariadb|mongo|mongosh|sshpass|(?:docker|podman|nerdctl|helm registry) login', flags: '-p', attached: true },
  { commands: 'az login', flags: '-p' },
  { commands: 'curl', flags: '-b' },
  { commands: 'redis-cli', flags: '-a' },
  { commands: 'sqlcmd|bcp', flags: '-P' },
  { commands: 'ldap(?:search|add|modify|delete|whoami|passwd|compare|modrdn|exop)', flags: '-w' },
  { commands: 'openssl', flags: '-[kK]' },
]
// Flags that carry a secret for any command: `--password`, `--api-key`, `-storepass`, `-passout`. Never `--bypass`.
const SECRET_FLAG = String.raw`--?(?:[a-z0-9]{1,20}[-_]){0,4}(?:(?:src|dest)?(?:store|key)?pass(?:word|wd|phrase|in|out)?|token|secret|api-?key|bearer|cookie|credentials?)|--(?:access-|auth-|api-|client-|secret-|private-)?key`

/** `htpasswd -b [-c] file user password`, `htpasswd -nb user password`. */
function htpasswd(match: string, flags: string, rest: string) {
  if (!/b/.test(flags)) return match
  const words = [...rest.matchAll(new RegExp(String.raw`(\s+)(${WORD})`, 'g'))]
  const at = /n/.test(flags) ? 1 : 2
  if (!words[at]) return match
  const command = match.slice(0, match.length - flags.length - rest.length)
  return command + flags + words.map((w, i) => w[1]! + (i === at ? '[credential]' : w[2]!)).join('')
}

const CREDENTIALS: readonly [RegExp, string | ((...args: string[]) => string)][] = [
  // Strip key blocks before a name or flag can remove the opening marker.
  [/-----BEGIN [\w -]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [\w -]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/gi, '[credential]'],
  // A header argument goes whole; one left unquoted (`-H Authorization: Bearer x`) is the next rule's.
  [new RegExp(String.raw`(^|\s)(-H|--header)(\s+|=)?(${WORD})`, 'g'), (match, lead, flag, gap, word) =>
    SHELL_HEADER.test(word!) ? `${lead}${flag} [credential]` : match],
  [new RegExp(String.raw`(?<![\w-])(?:${HEADER_NAME})[^\n]*(?:\n[ \t]+[^\n]*)*`, 'g'), '[credential]'],
  // `curl -u name:secret`, `--user`, `--proxy-user`, `-U`: basic credentials, quoted or not.
  [new RegExp(String.raw`(?:^|\s)(?:-[uU](?:\s+|=)?|--(?:user|proxy-user|basic-auth)(?:\s+|=))(?=["']|[^\s:]*:)${WORD}`, 'g'), ' [credential]'],
  [new RegExp(String.raw`(?:^|\s)["']?(?://[^\s"']{1,400}:)?_(?:authToken|auth|password)["']?(?:\s*=\s*|\s+)${WORD}`, 'gi'), ' [credential]'],
  ...COMMAND_FLAGS.map(({ commands, flags, attached }): [RegExp, string] => [new RegExp(
    String.raw`(\b(?:${commands})(?:\.exe)?(?=\s)[^;|&\n]{0,400}?\s)("(?:${flags})"|'(?:${flags})'|(?:${flags}))(?:\s+|=)${attached ? '?' : ''}(?=\S)${WORD}`, 'g',
  ), '$1$2 [credential]']),
  // `net user name password /add`, `net use \\host\share password`: the second argument, unless it prompts (`*`) or is a switch.
  [new RegExp(String.raw`(\bnet(?:\.exe)?[ \t]+use(?:r)?[ \t]+${WORD}[ \t]+)(?![*/])${WORD}`, 'gi'), '$1[credential]'],
  [new RegExp(String.raw`\bhtpasswd(?:\.exe)?((?:\s+-[A-Za-z]{1,8}){1,8})((?:\s+${WORD}){2,3})`, 'g'), htpasswd],
  [new RegExp(String.raw`(^|\s)(${SECRET_FLAG})(?:\s+|=)(?=\S)${WORD}`, 'gi'), '$1[credential]'],
  // An account pair: `user admin, pass VALUE`, `login: admin pw VALUE`.
  [new RegExp(String.raw`(\b(?:user(?:name)?|login|account)[ \t]*[:=]?[ \t]*[^\s,;]{1,100}[ \t]*[,;]?[ \t]+(?:pass|pw)\b[ \t]*[:=]?[ \t]*)(?=\S)${WORD}`, 'gi'), '$1[credential]'],
  // Reversed appositives and "use ... as the password". Anchor the start of
  // a word so long unbroken input does not trigger a scan at every letter.
  [new RegExp(String.raw`(?<!\S)(?<!\\\s)${QUOTED_OR_WORD}(?=${REVERSED}${MODIFIERS}${SECRET_NOUN}${END})`, 'giu'), '[credential]'],
  // "for" also introduces descriptions, such as support for password reset.
  [new RegExp(String.raw`(?<!\S)(?<!\\\s)${QUOTED_OR_WORD}(?=\s+for\s+${MODIFIERS}(?:password|passphrase|pin)\b(?!\s+(?:reset|field|strength|entry|validation|input)))`, 'giu'), '[credential]'],
  // Keep a trailing status after a single assigned value, or prose after a quoted argument.
  [new RegExp(String.raw`${BOUNDARY}${SECRET_NOUN}(?:\s+(?:is|to)|\s*[:=]|\s+(?=["']))\s*${QUOTED_OR_WORD}(?=\s+(?:verified|tested|passed|failed|done)\.?$)`, 'giu'), '[credential]'],
  // Environment names: `DB_PASS value`, `PGPASSWORD value psql`.
  [new RegExp(String.raw`(\b[\w.-]{1,40}[_-](?:pass|password|passwd|passphrase|passcode|pwd|token|secret|auth|(?:access|api|session|secret|private)[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|session_token))\s+(?:(?:is|was|to|equals|now|currently|set)\s+){0,4}(?![:=])${WORD}`, 'gi'), '$1 [credential]'],
  [new RegExp(String.raw`\b([A-Z][A-Z0-9]{0,30}(?:PASSWORD|PASSWD|TOKEN|SECRET))[ \t]+(?![:=])(?=\S)${WORD}`, 'g'), '$1 [credential]'],
  // Plural token names are usage counts only with a number after them (`max_tokens: 4096`), never `API_TOKENS=value`.
  [new RegExp(String.raw`(\b(?:[\w.-]{0,30}(?:api|auth|access|refresh|bearer|bot|deploy|session|secret|github|gh|npm)[ _-]?|[A-Z][A-Z0-9_]{0,30}_)tokens)["'\x60*]{0,3}\s*[:=]\s*(?!["']?\d[\d.,_]*[km]?\b["']?(?:\s|$|[,;)}]))${WORD}`, 'gi'), '$1=[credential]'],
  [new RegExp(String.raw`(\b[Tt]okens)["'\x60*]{0,3}\s*[:=]\s*(?=["']?(?:[A-Z0-9_]{6,}(?!\w)|(?=[\w+/.-]*[A-Za-z])(?=[\w+/.-]*\d)[\w+/.-]{10,}))${WORD}`, 'g'), '$1=[credential]'],
  // Labels with a value, shell assignments, header continuations and Markdown-wrapped names.
  [new RegExp(String.raw`(\b${SECRET_NAME})["'\x60*]{0,3}\s*[:=]\s*${WORD}`, 'gi'), '$1=[credential]'],
  [/=\[credential\][^\n]*(?:\n[ \t]+[^\n]*)+/g, '=[credential]'],
  [new RegExp(String.raw`(\b${SECRET_NAME})\s+(?=[\w/+=.~-]*\d)[\w/+=.~-]{12,}`, 'gi'), '$1 [credential]'],
  // Schemes and well-known token shapes.
  [new RegExp(String.raw`\b(?:bearer|basic|token|secret)\s+(?=["'\x60])${WORD}`, 'gi'), '[credential]'],
  [new RegExp(String.raw`\b(?:[Bb]earer|[Bb]asic|BEARER|BASIC)\s+(?=${OPAQUE_VALUE})${WORD}`, 'g'), '[credential]'],
  [/\b(?:AIza[\w-]{20,}|npm_[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|sk-(?:ant-|proj-)?[\w-]{16,}|[rs]k_(?:live|test)_\w{16,}|xox[abprs]-[\w-]{10,}|(?:AKIA|ASIA)[0-9A-Z]{16}|hf_[A-Za-z]{30,}|SG\.[\w-]{16,}\.[\w-]{16,}|eyJ[\w-]{10,}\.[\w-]{10,}(?:\.[\w-]*)?)/g, '[credential]'],
  // Credentials in a URL's authority, with or without a scheme.
  [/\b[\w.%+-]{1,100}:[^\s@/]{1,200}@(?=[\w-])/g, '[credential]@'],
]

// Restrict login to explicit assignments so "login form" cannot swallow a later disclosure.
// A hyphenated compound counts only as a label (`Passwort-Feld: value`), so `password-reset flow` stays prose.
const SENTENCE = new RegExp(String.raw`${BOUNDARY}(?:${SECRET_NOUN}(?:-[\p{L}-]{1,30}(?=["'*\x60]{0,3}\s*[:=]))?|login(?=\s*(?:[:=|→]|->|(?:is|was|ist)\b)))${END}(?!\s+${METRIC}${END})(["'*\x60]{0,3}(?:\s+|(?=[:=,|→]|->))${CLAUSE})`, 'giu')

export function redactCredentials(input: string): string {
  let text = input.slice(0, 20000).replace(/\x1b\[[0-9;]*[a-z]/gi, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
  for (const [pattern, replacement] of CREDENTIALS) text = text.replace(pattern, replacement as string)
  return text.replace(SENTENCE, prose)
}
