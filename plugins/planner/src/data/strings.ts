/** What the places that keep collections say: this computer, a planner server, the connection to it. */

import { data as de } from '../i18n/de/data.ts'
import { spoken } from '../i18n/language.ts'
import { data as ru } from '../i18n/ru/data.ts'

export const en = {
  thisComputer: 'This computer',
  tooManyDocs: (n: number, most: number) => `That is ${n} documents at once. The most is ${most}, so nothing was changed.`,
  idTaken: (id: string) => `A document with the id ${id} exists already.`,

  connecting: 'Connecting to the planner server…',
  notConnected: 'Its planner server is not connected.',
  lost: 'The connection to the planner server was lost.',
  unreachable: 'The planner server cannot be reached.',
  noAnswer: 'The planner server did not answer in time.',
  webPage: 'The planner server cannot be reached: a web page answered instead.',
  otherAnswered: (status: number) => `The planner server cannot be reached: something else answered (${status}).`,
  answered: (status: number) => `The planner server answered ${status}.`,
  tooLarge: 'That is more than the planner server takes at once.',
  unreadable: 'The planner server answered something this version of the planner does not read.',
  notAServer: 'That address does not answer like a planner server.',
  otherVersion: (theirs: number, ours: number) => `The planner server speaks version ${theirs} of the protocol, this planner ${ours}. Update the older one.`,
  tokenEnded: 'The planner server does not accept the access token any more.',
  tokenReads: 'The planner server only lets this token read.',
  readOnlyIn: (space: string) => `Your access to ${space} is read only.`,

  badAddress: 'That is not a web address. It looks like https://planner.example.com.',
  noToken: 'Paste the access token the server gave you.',
  tokenRefused: 'The server did not accept that access token.',
  newToken: 'Paste a new access token in Settings > Planner server.',
  cloudFirst: 'Connect this computer in Settings > Mango Cloud first.',
  otherCloud: 'This computer is signed in to another Mango Cloud now. Connect the Planner to it in Settings > Mango Cloud.',
  serverFirst: 'Connect to a planner server first.',
  noName: 'Type the name everyone in the space should see.',
  nameWithAt: 'A name does not start with @.',
}

export type Strings = typeof en
export const strings = spoken<Strings>({ en, de, ru })
