// Credentials, before anything else reads the text: a quoted value is removed whole, never only its first word.
// Include line breaks inside quotes and escaped spaces inside a shell word. Stop at
// the bounded end of input if the report cuts off in the middle of a credential.
const QUOTED_OR_WORD = String.raw`(?:"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|'(?:\\[\s\S]|[^'\\])*(?:'|\\?$)|\x60[^\x60]*(?:\x60|$)|(?:\\[\s\S]|[^\s"'\x60\\])+\\?)`
const SECRET_NAME = String.raw`[\w.-]{0,40}(?:passw(?:or)?d|passphrase|(?:\b|[_-])pass\b|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|credentials?|cookie|session[_-]?(?:id|key)|authorization|auth)[\w.-]{0,40}`
// Mask a whole disclosure rather than mistaking a verb or account name
// for the value. Periods inside words and quoted line breaks are not ends.
const SECRET_NOUN = /(?:password|passwd|passphrase|passcode|pwd|pin|(?:api|access|private)[ _-]?key|(?:client[ _-]?)?secret|(?:access[ _-]?|auth[ _-]?|refresh[ _-]?)?token|credentials?|passwort|kennwort|schlüssel|пароль|токен|(?:api[ _-]?)?ключ)/.source
// Descriptions of controls and lifecycle events aren't values. A following
// separator still wins ("password field: ...", "token rotation -> ...").
const FEATURE = /(?:fields?|validation|rotation|inputs?|forms?|refresh|features?|settings?|reset (?:forms?|links?|pages?)|was (?:refreshed|revoked|rotated|renewed|invalidated)(?=[.!?]|$)|for (?:the )?api key(?= for )|for (?:each|every) (?:user|account)(?: in (?:tests|production|staging))?(?=[.!?]|$))(?!\s*(?:[:=|→]|->))/.source
const CLAUSE = /(?:"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|'(?:\\[\s\S]|[^'\\])*(?:'|\\?$)|\x60[^\x60]*(?:\x60|$)|[^\x60'".]|\.(?!\s|$))+/.source
const BOUNDARY = /(?<![\p{L}\d_])/u.source
const END = /(?![\p{L}\d_])/u.source
const CREDENTIALS: readonly [RegExp, string][] = [
  // Strip key blocks before a name or flag can remove the opening marker.
  [/-----BEGIN [\w -]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [\w -]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/gi, '[credential]'],
  // Authentication headers given to curl, wget, httpie: the whole header goes.
  [/(?:^|\s)(?:-H|--header)(?:\s+|=)(["'])[^"'\n]{0,400}?(?:auth|key|token|secret|cookie|session|passw)[^"'\n]{0,400}?\1/gi, ' [credential]'],
  // `curl -u name:secret`, `--user`, `--proxy-user`, `-U`: basic credentials, quoted or not.
  [new RegExp(String.raw`(?:^|\s)(?:-[uU](?:\s+|=)?|--(?:user|proxy-user|basic-auth)(?:\s+|=))(?:[^\s:"']*:${QUOTED_OR_WORD}|(?=["'])${QUOTED_OR_WORD})`, 'g'), ' [credential]'],
  // Flags that carry a secret as their argument.
  // Docker login and sshpass take a separate argument, mysql also accepts -pVALUE.
  [new RegExp(String.raw`(\b(?:docker\s+login|sshpass|mysql)\b[^;|&\n]{0,400}?\s)-p(?:\s+|=)?${QUOTED_OR_WORD}`, 'g'), '$1[credential]'],
  [new RegExp(String.raw`(?:^|\s)--(?:access-|auth-|api-|client-|oauth2-)?(?:token|password|passwd|passphrase|pass|secret|api-key|key|bearer|cookie|credentials?)(?:\s+|=)${QUOTED_OR_WORD}`, 'gi'), ' [credential]'],
  [new RegExp(String.raw`(?:^|\s)-b(?:\s+|=)${QUOTED_OR_WORD}`, 'g'), ' [credential]'],
  // Reversed appositives and "use ... as the password". Anchor the start of
  // a word so long unbroken input does not trigger a scan at every letter.
  [new RegExp(String.raw`(?<!\S)${QUOTED_OR_WORD}(?=(?:,\s*|\s+(?:as|is|was|als|ist|как|это)\s+)(?:the\s+|my\s+|das\s+|der\s+)?${SECRET_NOUN}${END})`, 'giu'), '[credential]'],
  // A login label can introduce a username / password pair. A bare "login"
  // is common in feature reports, so require a separator or verb.
  [new RegExp(String.raw`${BOUNDARY}login\s*(?:[:=|→]|->|(?:is|was|ist)${END})${CLAUSE}`, 'giu'), '[credential]'],
  // Keep a trailing status after a single assigned value, or prose after a quoted argument.
  [new RegExp(String.raw`${BOUNDARY}${SECRET_NOUN}(?:\s+(?:is|to)|\s*[:=])\s*${QUOTED_OR_WORD}(?=\s+(?:verified|tested|passed|failed)\.$)`, 'giu'), '[credential]'],
  [new RegExp(String.raw`${BOUNDARY}${SECRET_NOUN}\s+(?=["'\x60])${QUOTED_OR_WORD}(?!\s*[/|])`, 'giu'), '[credential]'],
  [new RegExp(String.raw`${BOUNDARY}${SECRET_NOUN}["'*\x60]{0,3}(?:\s+(?!\s|${FEATURE}${END})|(?=[:=,|→]|->))${CLAUSE}`, 'giu'), '[credential]'],
  // Environment names and shell assignments.
  [new RegExp(String.raw`(\b[\w.-]{1,40}[_-](?:pass|password|passwd|passphrase|passcode|pwd|(?:access|api)[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|session_token))\s+(?:(?:is|to)\s+)?(?![:=])${QUOTED_OR_WORD}`, 'gi'), '$1 [credential]'],
  [new RegExp(String.raw`(\b${SECRET_NAME})\s+(?:is|to)\s+${CLAUSE}`, 'gi'), '$1 [credential]'],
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

export function redactCredentials(input: string): string {
  let text = input.slice(0, 20000).replace(/\x1b\[[0-9;]*[a-z]/gi, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
  for (const [pattern, replacement] of CREDENTIALS) text = text.replace(pattern, replacement)
  return text
}
