/** The words of the workspace: its tree, its pages, the databases in them. */

import { workspace as de } from '../i18n/de/workspace.ts'
import { spoken } from '../i18n/language.ts'
import { workspace as ru } from '../i18n/ru/workspace.ts'

export const en = {
  home: 'Home',
  workspace: 'Workspace',
  favorites: 'Favorites',
  settings: 'Planner settings',
  navigation: 'Planner navigation',
  closeNavigation: 'Close navigation',
  showTree: 'Show workspace',
  hideTree: 'Hide workspace',
  options: 'Workspace options',
  optionsFor: (name: string) => `Options for ${name}`,
  expand: (name: string) => `Expand ${name}`,
  collapse: (name: string) => `Collapse ${name}`,
  emptyTree: 'New pages will appear here.',
  emptyFolder: 'This folder is empty.',
  badDestination: 'Choose a destination in the same project and storage location.',
  /** What an entry of the tree is, beside its name. */
  kinds: { page: 'page', database: 'database', folder: 'folder' },

  search: 'Search',
  searchPlanner: 'Search Planner',
  searchHint: 'Search pages and rows',
  noMatches: 'No matches',
  firstMatches: (n: number) => `First ${n} matches`,

  new: 'New',
  newPage: 'New page',
  newDatabase: 'New database',
  newFolder: 'New folder',
  folderName: 'Folder name',
  moreNew: 'More creation options',

  ai: 'Planner AI',
  aiHint: 'Show writing, database and voice tools. Each request starts only when you ask.',
  aiRecording: 'Stop recording before turning this off.',
  askAi: 'Ask AI',
  createWithAi: 'Create with AI',
  transcribe: 'Transcribe audio',
  viewRecording: 'View recording',
  manageConnection: 'Manage connection',

  star: 'Add to favorites',
  unstar: 'Remove from favorites',
  rename: 'Rename…',
  renameTitle: { page: 'Rename page', database: 'Rename database', folder: 'Rename folder' },
  changeIcon: 'Change icon',
  move: 'Move to…',
  moveTitle: 'Move to',
  moveToPlace: (place: string) => `Move to ${place}…`,
  databaseSettings: 'Database settings',
  onlyThisProject: 'Show in this project only',
  everyProject: 'Show in every project',

  addCover: 'Add cover',
  changeCover: 'Change cover',
  removeCover: 'Remove cover',
  covers: { sunset: 'Sunset ridge', dusk: 'Blue hour' },
  chooseImage: 'Choose image…',
  badImage: 'Choose a smaller PNG, JPEG, GIF or WebP image.',
  landscape: 'Mountain landscape',

  trash: 'Trash',
  toTrash: 'Move to trash',
  trashEmpty: 'Deleted pages, folders and databases appear here.',
  restore: 'Restore',
  restoreFirst: 'Restore this parent to move or remove its contents first.',
  deleteForever: 'Delete permanently',
  deleteTitle: (name: string) => `Delete ${name}?`,
  deleteBody: 'Its contents will be removed from this workspace for everyone with access.',

  pageTitle: 'Page title',
  edited: (when: string) => `Edited ${when}`,
  noBody: 'This page has no body.',
  addBody: 'Add body',
  editRich: 'Edit as rich text',
  editMarkdown: 'Edit as Markdown',
  copiedMarkdown: 'Copied as Markdown',
  copyFailed: 'Could not copy this page',
  chat: 'Chat',
  orchestrator: 'Orchestrator',
  startChat: 'Start a chat',
  linkChat: 'Link a chat',
  unlinkChat: 'Unlink chat',
  missingChat: 'Missing chat',
}

export type Strings = typeof en
export const strings = spoken<Strings>({ en, de, ru })
