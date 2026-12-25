/**
 * What a CLI signing in inside an environment prints, read for the interface: it can't open a browser there, so Mango
 * opens the sign-in page here, shows the one-time code a device sign-in asks for (GitHub, GitLab, Codex), takes the code
 * Claude Code wants pasted back, and answers GitHub's "Press Enter". Plain Node (tests/envSignIn.test.ts).
 */
export interface SignInState {
  /** The sign-in page the CLI printed. */
  link: string | null
  /** The one-time code to enter there. */
  code: string | null
  /** It waits for a code from the page to be pasted back. */
  wantsCode: boolean
  /** The pasted code went off. */
  sent: boolean
  /** Prompts already answered, and the end of what was read. */
  answered: string[]
  text: string
}

export const newSignIn = (): SignInState => ({ link: null, code: null, wantsCode: false, sent: false, answered: [], text: '' })

/**
 * The sign-in pages of the tools Mango signs in to. CLIs print other links too (GitHub's notices
 * link to its changelog), so only these are opened or offered as "the sign-in page"; Lore prints
 * `Login at:` with a page on the server's own domain, read below.
 */
export const SIGN_IN_PAGE = /^https:\/\/(github\.com\/login\/(device|oauth)|gitlab\.com\/oauth\/device\b|([a-z0-9-]+\.)?claude\.(ai|com)\/(.*\/)?oauth|([a-z0-9-]+\.)?anthropic\.com\/(.*\/)?oauth|auth\.openai\.com\/|login\.tailscale\.com\/)/i

/** Prompts Mango answers for the user, once each: [what the CLI asks, what to type]. */
const ANSWERS: Array<[RegExp, string]> = [
  [/press enter to open/i, '\r'],
  [/authenticate git with your github credentials\?/i, 'Y\r'],
  // glab, already signed in to that server: the user asked to sign in again.
  [/do you want to re-authenticate\?/i, 'y'],
]

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-_]/g
// eslint-disable-next-line no-control-regex
const LINK = /https?:\/\/[^\s\x07\x1b"'<>]+(?=[\s\x07\x1b"'<>])/g

/** Read a chunk of the CLI's output into `s`; returns what to type back. */
export function readSignIn(s: SignInState, chunk: string): string[] {
  s.text = (s.text + chunk.replace(ANSI, '')).slice(-8192)
  const replies: string[] = []
  for (const [ask, reply] of ANSWERS) {
    if (!s.answered.includes(ask.source) && ask.test(s.text)) {
      s.answered.push(ask.source)
      replies.push(reply)
    }
  }
  for (const m of s.text.matchAll(LINK)) {
    const url = m[0].replace(/[.,;:)\]]+$/, '')
    if (SIGN_IN_PAGE.test(url)) s.link = url
  }
  if (!s.code && /one-time code|device code|enter (this|the) code|user code/i.test(s.text)) {
    const codes = s.text.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,5}\b/g)
    // GitLab's codes may have no dash: then the word after "one-time code:".
    const said = [...s.text.matchAll(/one-time code:\s*([A-Za-z0-9][A-Za-z0-9-]{3,15})\b/gi)].pop()?.[1]
    s.code = (codes?.length ? codes[codes.length - 1]! : said) ?? null
  }
  // Lore serves its login page from the server's own domain (and a code to confirm there).
  const lore = /(?:^|\n)Login at:\s*(https?:\/\/\S+)/.exec(s.text)
  if (lore) s.link = lore[1]!.replace(/[.,;:)\]]+$/, '')
  const code = /(?:^|\n)\s*Code:\s*([A-Za-z0-9-]+)/.exec(s.text)
  if (code) s.code = code[1]!
  if (!s.wantsCode && /paste (the |your )?(authentication |authorization )?code/i.test(s.text)) s.wantsCode = true
  return replies
}

/** `auth.openai.com`: the page's name, for a sentence. */
export function pageName(link: string | null): string {
  try {
    return link ? new URL(link).hostname : ''
  } catch {
    return ''
  }
}
