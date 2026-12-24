import type { LinkedItem } from '~/types/chat'
import type { ForgeProvider, GhListItem, GhOpenItems } from '~/types/ipc'
import { itemNumber, itemSigil, providerOf } from '~/utils/forge'
import { itemKey } from '~/utils/githubLinks'
import { highlight, numberMatch, pickerRows, type Segment } from '~/utils/linkPicker'
import { t } from '@/i18n'
import { validRef } from '@/remote/forge'
import type { GhDetail, GhState } from '@/remote/github'
import type { TextTone } from '@/ui'
import { linkState, type LinkLook } from './linkState'
import { checkSummary, reviewWord, tidyReference } from './pulls'

/**
 * The rows of the chat's pull requests sheet, as the desktop's `LinksPicker.vue` puts them together: what the typed text
 * names itself, then what is linked to the chat, then the project's open ones, all under one search. Tested in
 * `linkRows.test.ts`.
 */

export interface LinkRow {
  key: string
  /** Cut where the search matches. */
  title: Segment[]
  /** `#12` or `!12`; empty on the row of a typed reference. */
  number: string
  /** How many digits of the number the search matched. */
  hit: number
  /** Null on the row of a typed reference. */
  look: LinkLook | null
  /** What follows the number on the second line. */
  meta: Array<{ text: string; tone?: TextTone }>
  /** The chat's link, on a linked row. */
  link?: LinkedItem
  /** What links it, on every other row. */
  reference?: string
}

export interface LinkRows {
  reference: LinkRow | null
  linked: LinkRow[]
  open: LinkRow[]
}

export interface LinkRowsInput {
  links: readonly LinkedItem[]
  /** The project's open ones, once listed. */
  list: GhOpenItems | null
  /** The project's own repository, `owner/repo`, once known; an item from another one names its own. */
  repo: string | null
  provider: ForgeProvider
  query: string
  /** What GitHub or GitLab said just now, by link key. */
  live?: Readonly<Record<string, GhState>>
  /** What was read whole (branch, checks, review), by link key. */
  details?: Readonly<Record<string, { item: GhDetail | null } | undefined>>
}

const CHECK_TONE = { failure: 'error', pending: 'running' } as const

export function linkRows({ links, list, repo, provider, query, live = {}, details = {} }: LinkRowsInput): LinkRows {
  // A link without `https://`, or with more after the number, is still that link.
  const tidy = tidyReference(query)
  const q = tidy?.startsWith('http') ? tidy : query.trim()

  const linked = links.map((link) => {
    const read = details[link.key]?.item ?? null
    const now = live[link.key]
    const title = now?.title || read?.title || link.title || `${link.owner}/${link.repo}`
    const item: GhListItem = { kind: link.kind, url: link.url, number: link.number, title, state: 'open', headRef: read?.headRef ?? null, author: null, updatedAt: '' }
    return { link, item, read, now }
  })
  const taken = new Set(links.map(l => l.key))
  const open = list?.items.filter(i => !taken.has(itemKey(list.host, list.owner, list.repo, i.number, i.kind, list.provider))) ?? []
  const found = pickerRows([...linked.map(l => l.item), ...open], q, provider)
  const hits = new Set(found.items)

  const linkedRow = ({ link, item, read, now }: (typeof linked)[number]): LinkRow => {
    const look = linkState(now?.kind ?? link.kind, now?.state ?? link.state, now?.stateReason ?? read?.stateReason, providerOf(link))
    const live = read?.kind === 'pr' && (read.state === 'open' || read.state === 'draft') ? read : null
    const checks = live && checkSummary(live)
    const review = live?.reviewDecision && live.reviewDecision !== 'review_required' ? reviewWord(live.reviewDecision) : null
    const where = `${link.owner}/${link.repo}`
    return {
      key: link.key,
      title: highlight(item.title, q),
      number: itemNumber(link),
      hit: numberMatch(link.number, q),
      look,
      meta: [
        // Checks are named while they want a look; all passed is what one expects.
        ...(checks && checks.tone !== 'success' ? [{ text: checks.text, tone: CHECK_TONE[checks.tone] }] : []),
        ...(review ? [{ text: review.word, tone: review.tone }] : []),
        ...(repo && where.toLowerCase() !== repo.toLowerCase() ? [{ text: where }] : []),
        ...(read?.headRef ? [{ text: read.headRef }] : []),
      ],
      link,
    }
  }

  const openRow = (item: GhListItem): LinkRow => {
    const look = linkState(item.kind, item.state, null, provider)
    const number = `${itemSigil(item.kind, provider)}${item.number}`
    return {
      key: item.url,
      title: highlight(item.title || number, q),
      number,
      hit: numberMatch(item.number, q),
      look,
      meta: [{ text: item.kind === 'issue' ? look.noun : look.word }, ...(item.headRef ? [{ text: item.headRef }] : [])],
      reference: item.url,
    }
  }

  // The best match first within each group, as `pickerRows` orders them.
  const byItem = new Map(linked.map(l => [l.item, l]))
  return {
    reference: found.reference ? referenceRow(found.reference, repo) : null,
    linked: [...hits].flatMap((i) => { const l = byItem.get(i); return l ? [linkedRow(l)] : [] }),
    open: [...hits].filter(i => !byItem.has(i)).map(openRow),
  }
}

/** `#12`, `!12` or `12` is looked up in the project's own repository; anything longer names its own. */
function referenceRow(reference: string, repo: string | null): LinkRow {
  const number = /^[#!]?\d+$/.test(reference)
  return {
    key: `ref:${reference}`,
    title: [{ text: number ? t('m.github.linkNumber', { number: reference }) : t('m.github.linkThis'), hit: false }],
    number: '',
    hit: 0,
    look: null,
    meta: [{ text: !number ? reference : repo ? t('links.picker.lookedUp', { repo }) : t('links.picker.lookedUpProject') }],
    reference,
  }
}

/** A linked item whose screen can be opened: one on github.com or a GitLab server. */
export const opens = (row: LinkRow): boolean => !!row.link && validRef(row.link)

/** The whole row in words, for a screen reader: what it is and how it stands, before where it comes from. */
export const rowLabel = (row: LinkRow): string =>
  [row.title.map(s => s.text).join(''), row.number, row.link?.state ? row.look?.word : null, ...row.meta.map(m => m.text)].filter(Boolean).join(', ')
