/** Every word the planner shows, in one place. Sentence case, plain words. */

import { main as de } from './i18n/de/main.ts'
import { spoken } from './i18n/language.ts'
import { main as ru } from './i18n/ru/main.ts'
import type { Operator, PropertyType } from './model.ts'

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export const en = {
  planner: 'Planner',
  noProject: 'Open a project first',
  untitled: 'Untitled',
  due: (n: number) => `${n} due`,
  undo: 'Undo',
  redo: 'Redo',

  commands: {
    open: 'Open planner',
    newItem: 'New item…',
    newCollection: 'New collection…',
    newPage: 'New Planner page',
    addThread: 'Add to planner',
    server: 'Connect to a planner server…',
  },
  savePage: 'Save as Planner page',
  /** The name offered for a page made from a chat without a title. */
  savedPage: 'Notes',

  server: {
    title: 'Planner server',
    intro: 'A planner server keeps collections for every computer and person connected to its space. Collections on this computer stay here: you choose where a new one goes, and can move one later. Chat links are never sent.',
    address: 'Server address',
    token: 'Access token',
    tokenHint: 'Made on the server with planner-server token add. It is sent only to this server.',
    connect: 'Connect',
    disconnect: 'Disconnect',
    mango: (host: string) => `Your Mango Cloud, ${host}, has shared boards for this computer.`,
    connectMango: 'Connect with Mango Cloud',
    orToken: 'Or a planner server of its own:',
    boards: 'Boards shared with everyone on the server, live.',
    elsewhere: (url: string) => `The Planner is connected to ${url}.`,
    switchTitle: 'Connect the Planner to Mango Cloud?',
    switchBody: (url: string) => `It is connected to ${url} now and leaves it. The collections there stay on that server.`,
    disconnectTitle: 'Disconnect from the planner server?',
    disconnectBody: 'Its pages stay on the server and show again when you connect. Changes not sent yet are kept on this computer and sent when you connect again.',
    space: 'Space',
    connection: 'Connection',
    connected: 'Connected',
    connecting: 'Connecting…',
    newToken: 'New access token',
    newTokenHint: 'Whoever runs the server can make one with planner-server token add.',
    /** Below Mango Cloud's row in the settings, in a word or two. */
    away: 'Cannot be reached',
    refused: 'Signed out',
    update: 'Update needed',
    access: 'Access',
    canEdit: 'Can edit',
    readOnly: 'Read only',
    yourName: 'Your name',
    yourNameHint: (space: string) => `Everyone in ${space} sees it on what you are assigned. Changing it changes it everywhere.`,
    rename: 'Rename',
    renamed: 'Renamed',
    noName: 'This server does not know people yet. Update it to name yourself and assign people.',
    collections: (n: number) => (n === 1 ? '1 collection' : `${n} collections`),
  },

  collection: 'Collection',
  newCollection: 'New collection',
  chooseCollection: 'Add to which collection?',
  noCollections: 'No collections yet',
  noCollectionsBody: 'Make one from a template to get started.',
  noCollectionsForItem: 'There is no collection to add to yet. Make one in the planner first.',
  itemAdded: (name: string) => `Added to ${name}`,
  show: 'Show',
  item: 'item',
  items: 'items',
  noGroup: (property: string) => `No ${property.toLowerCase()}`,
  checked: 'Checked',
  unchecked: 'Not checked',
  /** A checkbox as text, also in an exported file: `convert.ts` reads every language's back. */
  yes: 'Yes',
  no: 'No',
  /** Heads of the first and the last column of an exported file: `csv.ts` knows every language's. */
  title: 'Title',
  body: 'Body',
  /** A column of an imported file that has no name. */
  column: (n: number) => `Column ${n}`,
  /** A person nobody here knows the name of. */
  unknownPerson: 'Unknown person',

  loading: 'Loading…',
  loadFailed: 'The planner could not be read',
  saveFailed: 'The change was not saved',
  /** Of what is on a server that cannot be reached. */
  notKept: 'It has not been opened on this computer yet, so there is no copy to show offline. It opens when the server is back.',
  readonly: 'This can only be read right now',
  gone: 'It was deleted somewhere else, so the change was left out.',
  retry: 'Try again',
  offline: 'You are offline. The change is kept and saved when you are back.',
  waits: 'Changes wait on this computer',
  waitsBody: 'The planner server cannot be reached. They are sent when it is back, also after a restart.',
  notOnDisk: 'Changes for the planner server cannot be kept',
  notOnDiskBody: 'They could not be saved on this computer. Leave Mango open until the server has them.',
  moveFailed: (place: string) => `Cannot move it to ${place} now`,
  textKept: 'It stays here until you leave, so copy it if you need it.',
  copyText: 'Copy text',
  undoKept: 'Some of it was changed since',
  undoKeptBody: 'Those newer changes were kept.',
  valuesLost: (n: number) => `${n === 1 ? '1 value' : `${n} values`} could not be carried over`,
  importEmpty: 'There is nothing to import in that file.',
  movedToTrash: 'Moved to trash',
  folderChanged: 'This folder changed. Try duplicating it again.',
  duplicateTooMany: 'Duplicate fewer than 20,000 pages and records at once.',
  moveChanged: 'This changed while it was read. Try moving it again.',
  moveTooMany: 'Move fewer than 20,000 pages and records at once.',

  /** What an undo entry is called ("Undo delete item"). */
  did: {
    createItem: (word: string) => `new ${word}`,
    editItem: 'edit',
    moveItem: 'move',
    deleteItems: (n: number, word: string) => (n === 1 ? `delete ${word}` : `delete ${n} ${word}`),
    duplicate: 'duplicate',
    createCollection: 'new collection',
    createPage: 'create page',
    createFolder: 'create folder',
    moveInWorkspace: 'move in workspace',
    trash: 'move to trash',
    restore: 'restore',
    changeCover: 'change cover',
    editCollection: 'edit collection',
    deleteCollection: 'delete collection',
    moveCollection: 'move collection',
    editProperty: 'edit property',
    deleteProperty: 'delete property',
    editOption: 'edit option',
    deleteOption: 'delete option',
    editView: 'edit view',
    deleteView: 'delete view',
    import: 'import',
    linkChat: 'link chat',
  },
  deletedItems: (n: number, word: string) => (n === 1 ? `${capital(word)} deleted` : `${n} ${word} deleted`),
  deletedCollection: (name: string) => `${name || 'Collection'} deleted`,
  deletedProperty: (name: string) => `${name || 'Property'} deleted`,
  deletedOption: (name: string) => `${name || 'Option'} deleted`,
  deletedView: (name: string) => `${name || 'View'} deleted`,
  copyOf: (name: string) => `${name || 'Untitled'} (copy)`,

  propertyTypes: {
    text: 'Text',
    number: 'Number',
    status: 'Status', files: 'Files', relation: 'Relation', formula: 'Formula', rollup: 'Rollup',
    select: 'Select',
    multiSelect: 'Multi-select',
    person: 'Person',
    date: 'Date',
    checkbox: 'Checkbox',
    url: 'Link',
    createdTime: 'Created',
    updatedTime: 'Last edited',
    unsupported: 'Unsupported',
  } satisfies Record<PropertyType, string>,

  operators: {
    contains: 'contains',
    notContains: 'does not contain',
    is: 'is',
    isNot: 'is not',
    startsWith: 'starts with',
    endsWith: 'ends with',
    eq: '=',
    neq: '≠',
    gt: '>',
    gte: '≥',
    lt: '<',
    lte: '≤',
    before: 'is before',
    after: 'is after',
    onOrBefore: 'is on or before',
    onOrAfter: 'is on or after',
    today: 'is today',
    overdue: 'is in the past',
    nextDays: 'is in the next (days)',
    pastDays: 'is in the past (days)',
    isEmpty: 'is empty',
    isNotEmpty: 'is not empty',
  } satisfies Record<Operator, string>,
  /** Of a text, where a language says it another way than of an option, a date or a check mark. */
  textOperators: { is: 'is', isNot: 'is not' },

  itemNames: {
    tasks: { one: 'task', many: 'tasks' },
    bugs: { one: 'bug', many: 'bugs' },
    notes: { one: 'note', many: 'notes' },
    empty: { one: 'item', many: 'items' },
  },
  templates: {
    tasks: { name: 'Tasks', description: 'Work on a board, with a status, a priority and a due date.' },
    bugs: { name: 'Bugs', description: 'Reports with a severity and a status, from new to fixed.' },
    notes: { name: 'Notes', description: 'Pages with a status and tags, on a board.' },
    empty: { name: 'Empty', description: 'A table with nothing in it yet.' },
  },
  template: {
    board: 'Board', table: 'Table',
    status: 'Status', assignee: 'Assignee', priority: 'Priority', due: 'Due', severity: 'Severity', tags: 'Tags', link: 'Link',
    backlog: 'Backlog', review: 'Review',
    toDo: 'To do', inProgress: 'In progress', done: 'Done',
    high: 'High', medium: 'Medium', low: 'Low', critical: 'Critical', major: 'Major', minor: 'Minor',
    new: 'New', confirmed: 'Confirmed', fixing: 'Fixing', fixed: 'Fixed', edited: 'Edited',
  },
}

export type Strings = typeof en
export const strings = spoken<Strings>({ en, de, ru })

/** What Mango itself called items, in any language: a collection keeps the words it was made with. */
const GIVEN = new Map([en, de, ru].flatMap(said => (Object.keys(en.itemNames) as (keyof Strings['itemNames'])[])
  .map(id => [`${said.itemNames[id].one}\n${said.itemNames[id].many}`, id] as const)))

/** Mango's own words for items in the language that shows; words somebody typed stay as they are. */
export function itemNameNow(name: { one: string; many: string }): { one: string; many: string } {
  const id = GIVEN.get(`${name.one}\n${name.many}`)
  return id ? strings.itemNames[id] : name
}
