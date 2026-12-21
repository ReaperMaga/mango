// Credentials, before anything else reads the text: a quoted value is removed whole, never only its first word.
// Include line breaks inside quotes and escaped spaces inside a shell word. Stop at
// the bounded end of input if the report cuts off in the middle of a credential.
const QUOTED_OR_WORD = String.raw`(?:"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|'(?:\\[\s\S]|[^'\\])*(?:'|\\?$)|\x60[^\x60]*(?:\x60|$)|(?:\\[\s\S]|[^\s"'\x60\\])+\\?)`
// A shell argument can concatenate any number of quoted and unquoted fragments.
const ARGUMENT = /(?:\\[\s\S]|[^\s"'\x60\\]|"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|'(?:\\[\s\S]|[^'\\])*(?:'|\\?$)|\x60[^\x60]*(?:\x60|$))+/.source
const SECRET_NAME = String.raw`[\w.-]{0,40}(?:passw(?:or)?d|passphrase|(?:\b|[_-])pass\b|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|credentials?|cookie|session[_-]?(?:id|key)|authorization|auth)[\w.-]{0,40}`
// Mask a whole disclosure rather than mistaking a verb or account name
// for the value. Periods inside words and quoted line breaks are not ends.
const SECRET_NOUN = /(?:passwords?|passwd|passphrases?|passcode|pwd|pin|(?:api|access|private)[ _-]?key|(?:client[ _-]?)?secret|(?:access[ _-]?|auth[ _-]?|refresh[ _-]?)?token|credentials?|creds|zugangsdaten|[\p{L}-]{0,40}(?:passwort|kennwort|schlüssel)|пароль|токен|(?:api[ _-]?)?ключ)/u.source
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
const CREDENTIALS: readonly [RegExp, string][] = [
  // Strip key blocks before a name or flag can remove the opening marker.
  [/-----BEGIN [\w -]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [\w -]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/gi, '[credential]'],
  // Authentication headers given to curl, wget, httpie: the whole header goes.
  [/(?:^|\s)(?:-H|--header)(?:\s+|=)(["'])[^"'\n]{0,400}?(?:auth|key|token|secret|cookie|session|passw)[^"'\n]{0,400}?\1/gi, ' [credential]'],
  // `curl -u name:secret`, `--user`, `--proxy-user`, `-U`: basic credentials, quoted or not.
  [new RegExp(String.raw`(?:^|\s)(?:-[uU](?:\s+|=)?|--(?:user|proxy-user|basic-auth)(?:\s+|=))(?=["']|[^\s:]*:)${ARGUMENT}`, 'g'), ' [credential]'],
  [new RegExp(String.raw`(?:^|\s)["']?(?://[^\s"']{1,400}:)?_(?:authToken|auth|password)["']?(?:\s*=\s*|\s+)${ARGUMENT}`, 'gi'), ' [credential]'],
  // Flags that carry a secret as their argument.
  // Docker login and sshpass take a separate argument, mysql also accepts -pVALUE.
  [new RegExp(String.raw`(\b(?:docker\s+login|sshpass|mysql(?:dump|admin)?)\b[^;|&\n]{0,400}?\s)-p(?:\s+|=)?${ARGUMENT}`, 'g'), '$1[credential]'],
  [new RegExp(String.raw`(?:^|\s)--(?:access-|auth-|api-|client-|oauth2-)?(?:token|password|passwd|passphrase|pass|secret|api-key|key|bearer|cookie|credentials?)(?:\s+|=)${ARGUMENT}`, 'gi'), ' [credential]'],
  [new RegExp(String.raw`(?:^|\s)-b(?:\s+|=)${ARGUMENT}`, 'g'), ' [credential]'],
  // Reversed appositives and "use ... as the password". Anchor the start of
  // a word so long unbroken input does not trigger a scan at every letter.
  [new RegExp(String.raw`(?<!\S)${QUOTED_OR_WORD}(?=${REVERSED}${MODIFIERS}${SECRET_NOUN}${END})`, 'giu'), '[credential]'],
  // "for" also introduces descriptions, such as support for password reset.
  [new RegExp(String.raw`(?<!\S)${QUOTED_OR_WORD}(?=\s+for\s+${MODIFIERS}(?:password|passphrase|pin)\b(?!\s+(?:reset|field|strength|entry|validation|input)))`, 'giu'), '[credential]'],
  // Keep a trailing status after a single assigned value, or prose after a quoted argument.
  [new RegExp(String.raw`${BOUNDARY}${SECRET_NOUN}(?:\s+(?:is|to)|\s*[:=]|\s+(?=["']))\s*${QUOTED_OR_WORD}(?=\s+(?:verified|tested|passed|failed|done)\.?$)`, 'giu'), '[credential]'],
  // Environment names and shell assignments.
  [new RegExp(String.raw`(\b[\w.-]{1,40}[_-](?:pass|password|passwd|passphrase|passcode|pwd|token|secret|auth|(?:access|api|session|secret|private)[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|session_token))\s+(?:(?:is|was|to|equals|now|currently|set)\s+){0,4}(?![:=])${ARGUMENT}`, 'gi'), '$1 [credential]'],
  // Header continuations and Markdown-wrapped names in agent reports.
  [new RegExp(String.raw`(\b${SECRET_NAME})["'\x60*]{0,3}\s*[:=]\s*${QUOTED_OR_WORD}`, 'gi'), '$1=[credential]'],
  [/=\[credential\][^\n]*(?:\n[ \t]+[^\n]*)+/g, '=[credential]'],
  [new RegExp(String.raw`(\b${SECRET_NAME})\s+(?=[\w/+=.~-]*\d)[\w/+=.~-]{12,}`, 'gi'), '$1 [credential]'],
  // Schemes and well-known token shapes.
  [new RegExp(String.raw`\b(?:bearer|basic|token|secret)\s+(?=["'\x60])${QUOTED_OR_WORD}`, 'gi'), '[credential]'],
  [/\b(?:bearer|basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '[credential]'],
  [/\b(?:AIza[\w-]{20,}|npm_[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|sk-(?:ant-|proj-)?[\w-]{16,}|[rs]k_(?:live|test)_\w{16,}|xox[abprs]-[\w-]{10,}|(?:AKIA|ASIA)[0-9A-Z]{16}|hf_[A-Za-z]{30,}|SG\.[\w-]{16,}\.[\w-]{16,}|eyJ[\w-]{10,}\.[\w-]{10,}(?:\.[\w-]*)?)/g, '[credential]'],
  // Credentials in a URL's authority, with or without a scheme.
  [/\b[\w.%+-]{1,100}:[^\s@/]{1,200}@(?=[\w-])/g, '[credential]@'],
]

// Restrict login to explicit assignments so "login form" cannot swallow a later disclosure.
const SENTENCE = new RegExp(String.raw`${BOUNDARY}(?:${SECRET_NOUN}|login(?=\s*(?:[:=|→]|->|(?:is|was|ist)\b)))${END}(["'*\x60]{0,3}(?:\s+|(?=[:=,|→]|->))${CLAUSE})`, 'giu')

export function redactCredentials(input: string): string {
  let text = input.slice(0, 20000).replace(/\x1b\[[0-9;]*[a-z]/gi, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
  for (const [pattern, replacement] of CREDENTIALS) text = text.replace(pattern, replacement)
  return text.replace(SENTENCE, prose)
}
