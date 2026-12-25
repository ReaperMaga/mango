import type { AgentCommand, AgentId, CliAgentId } from '~/types/chat'
import { cliOf } from '~/types/chat'
import { t, type Key } from '@/i18n'

/**
 * The composer's slash command list: the desktop's `stores/commands.ts` (which
 * commands there are) and the matching in `ChatComposer.vue` (which of them a typed `/que` shows).
 * Keep both in step with the desktop.
 */

/** Handled by Mango for every agent (`threads.send`), in the desktop's order. `commandsFor` adds the words. */
export const MANGO_COMMANDS: readonly AgentCommand[] = [
  { name: 'clear', mango: true },
  { name: 'create-pr', mango: true },
  { name: 'create-release', mango: true },
  { name: 'handoff', mango: true },
  { name: 'ask', mango: true },
]

/** Mango's commands as the list shows them, in the language shown now. */
function mangoCommands(): AgentCommand[] {
  const shown: Record<string, Partial<AgentCommand>> = {
    'clear': { description: t('chat.commands.clear') },
    'create-pr': { description: t('chat.commands.createPr'), argumentHint: t('chat.commands.createPrArgs') },
    'create-release': { description: t('chat.commands.createRelease'), argumentHint: t('chat.commands.createReleaseArgs') },
    'handoff': { description: t('chat.commands.handoff'), argumentHint: t('chat.commands.handoffArgs') },
    'ask': { description: t('chat.commands.ask'), argumentHint: t('chat.commands.askArgs') },
  }
  return MANGO_COMMANDS.map(c => ({ ...c, ...shown[c.name] }))
}

/** A command Mango describes itself. `argumentHint` is for one that reads the same in every language. */
interface StandIn extends Pick<AgentCommand, 'name' | 'aliases' | 'argumentHint'> { about: Key; args?: Key }

/** Stand-ins until the agent's CLI has listed its own (the desktop's fallback list), in Mango's words; what the CLI reports stays as it is. */
export const FALLBACK_COMMANDS: Record<CliAgentId, readonly StandIn[]> = {
  claude: [
    { name: 'compact', about: 'm.composer.cmdCompact', args: 'm.composer.cmdCompactArgs' },
    { name: 'context', about: 'm.composer.cmdContext' },
    { name: 'code-review', about: 'm.composer.cmdCodeReview', argumentHint: '[low|medium|high] [<pr#>|<branch>|<path>]', aliases: ['review'] },
    { name: 'security-review', about: 'm.composer.cmdSecurityReview' },
    { name: 'init', about: 'm.composer.cmdInit' },
    { name: 'usage', about: 'm.composer.cmdUsage', aliases: ['cost'] },
  ],
  codex: [
    { name: 'review', about: 'm.composer.cmdReview', args: 'm.composer.cmdReviewArgs' },
    { name: 'compact', about: 'm.composer.cmdCompactCodex' },
    { name: 'init', about: 'm.composer.cmdInitCodex' },
  ],
  opencode: [],
}

/** The stand-ins as the list shows them, in the language shown now. */
const standIns = (cli: CliAgentId): AgentCommand[] =>
  (FALLBACK_COMMANDS[cli] ?? []).map(({ about, args, ...c }) => ({ ...c, description: t(about), ...(args && { argumentHint: t(args) }) }))

/**
 * The commands offered for `agent`: Mango's first, then what its CLI reported (`live`), or the
 * fallback list while there is none. A CLI command with a Mango command's name is Mango's.
 */
export function commandsFor(agent: AgentId, live?: readonly AgentCommand[] | null): AgentCommand[] {
  const own = (live?.length ? live : standIns(cliOf(agent))).filter(c => !MANGO_COMMANDS.some(m => m.name === c.name))
  return [...mangoCommands(), ...own]
}

/** What follows the slash while only a command name is typed (lower case); null otherwise. */
export function slashQuery(text: string): string | null {
  const m = /^\/([\w.:-]*)$/.exec(text)
  return m ? m[1]!.toLowerCase() : null
}

export interface CommandMatch {
  command: AgentCommand
  /** Where the query sits in the name, for highlighting; null when it matched an alias (or the query is empty). */
  at: number | null
}

/**
 * The commands that match `query` (from `slashQuery`), best first: a prefix of the name, then a
 * prefix of an alias or of the part after a plugin's "plugin:", then anywhere in the name. Ties
 * keep the list's order. An empty query matches everything.
 */
export function matchCommands(all: readonly AgentCommand[], query: string): CommandMatch[] {
  const q = query.toLowerCase()
  if (!q) return all.map(command => ({ command, at: null }))
  const ranked: Array<CommandMatch & { rank: number; order: number }> = []
  all.forEach((command, order) => {
    const name = command.name.toLowerCase()
    const at = name.indexOf(q)
    const tail = name.lastIndexOf(':') + 1
    let rank = -1
    if (at === 0) rank = 0
    else if (tail > 0 && name.startsWith(q, tail)) rank = 1
    else if (command.aliases?.some(a => a.toLowerCase().startsWith(q))) rank = 1
    else if (at > 0) rank = 2
    if (rank >= 0) ranked.push({ command, at: at >= 0 ? at : null, rank, order })
  })
  return ranked.sort((a, b) => a.rank - b.rank || a.order - b.order).map(({ command, at }) => ({ command, at }))
}

/** The name split around the matched characters, for drawing the hit in Mango Ink. */
export function nameParts(m: CommandMatch, query: string): Array<{ text: string; hit: boolean }> {
  const name = m.command.name
  if (m.at === null || !query) return [{ text: name, hit: false }]
  const end = m.at + query.length
  return [
    { text: name.slice(0, m.at), hit: false },
    { text: name.slice(m.at, end), hit: true },
    { text: name.slice(end), hit: false },
  ].filter(p => p.text)
}

/** The draft after picking `command`: its name and a space, ready for arguments (which also closes the list). */
export const pickedText = (command: AgentCommand) => `/${command.name} `
