/** What the dialogs, the switcher, the start and the details of a file say. One object per language. */

import { dialogs as de } from '../i18n/de.ts'
import { counted, spoken } from '../i18n/language.ts'
import { dialogs as ru } from '../i18n/ru.ts'
import type { Access, Kind } from '../model.ts'

const plural = counted.en
const files = (n: number) => plural(n, 'file', 'files')
const folders = (n: number) => plural(n, 'folder', 'folders')

export const en = {
  // Everywhere
  cancel: 'Cancel',
  done: 'Done',
  retry: 'Try again',
  loading: 'Loading…',
  name: 'Name',
  description: 'Description',
  sized: (count: number, size: string) => `${files(count)} (${size})`,

  // Where a collection is
  cloud: 'Mango Cloud',
  cloudOn: (host: string) => (host ? `Mango Cloud, ${host}` : 'Mango Cloud'),
  local: 'This computer',
  offline: 'Offline',

  // Who may do what
  access: { view: 'Can view', edit: 'Can edit', manage: 'Can manage' } satisfies Record<Access, string>,
  accessHint: {
    view: 'Look, preview and save files',
    edit: 'Also add, change and delete files',
    manage: 'Also decide who is in, and delete the collection',
  } satisfies Record<Access, string>,
  noAccess: 'No access',

  // Switcher
  switchTo: 'Collections',
  findCollection: 'Find a collection',
  nothingFound: 'No collection has that name',
  noneThere: 'No collections yet',
  viewOnly: 'View only',
  folderMissing: 'Folder not found',
  newCollection: 'New collection',
  connectRow: 'Connect to Mango Cloud',
  connectRowHint: 'To share collections with your team',

  // New collection
  create: 'Create',
  createAndAdd: 'Create and add people',
  namePlaceholder: 'Props, Characters, Sounds…',
  place: 'Where it is kept',
  who: 'Who can use it',
  whoChosen: 'Only the people I add',
  whoView: 'Everyone here can view',
  whoEdit: 'Everyone here can edit',
  whoHint: (host: string) => `Everyone who has an account on ${host || 'this Mango Cloud'}`,
  folder: 'Folder',
  folderMade: 'Mango makes a new one',
  useFolder: 'Use a folder…',
  notThisFolder: 'Make a new folder instead',

  // Sharing
  share: (name: string) => `Share ${name}`,
  peopleIn: (name: string) => `People in ${name}`,
  people: 'People',
  addPeople: 'Add people',
  addPlaceholder: 'Type a name',
  addAs: 'What new people can do',
  accessOf: (person: string) => `What ${person} can do`,
  remove: 'Remove',
  already: 'Already in',
  noSuchPerson: (typed: string) => `Nobody called “${typed}” has an account here`,
  morePeople: (n: number) => `${n.toLocaleString()} more. Type to narrow it down.`,
  you: 'you',
  nobodyIn: 'Nobody was added yet',
  everyoneOn: (host: string) => (host ? `Everyone on ${host}` : 'Everyone on this Mango Cloud'),
  everyoneCan: { view: 'Everyone can view', edit: 'Everyone can edit' },
  adminsCan: 'Admins of this Mango Cloud can always manage it.',
  everyoneIn: 'Everyone who has an account here is in.',
  nobodyElse: 'Nobody else has an account here yet. An admin can invite people on the dashboard, under People:',
  invite: 'Invite people',
  peopleFailed: 'Could not read who is in',
  notAdded: (person: string, why: string) => `${person} was not added: ${why}`,
  saving: 'Saving…',
  notSaved: (name: string) => `Could not save ${name}`,

  leave: 'Leave',
  leaveTitle: (name: string) => `Leave ${name}?`,
  leaveGone: 'You will not see it any more, until someone adds you again.',
  leaveEveryone: { view: 'You can still view it, like everyone here.', edit: 'You can still edit it, like everyone here.' },
  leaveAdmin: 'As an admin you can still see and manage it.',
  leaveLast: 'Nobody else manages it: after that, only an admin can.',
  left: (name: string) => `You left ${name}`,

  deleteCollection: 'Delete collection',
  deleteTitle: (name: string) => `Delete ${name}?`,
  deleteBody: (what: string) => `${what} will be deleted for everyone. This cannot be undone.`,
  deleteEmpty: 'It is empty. It will be gone for everyone.',

  reveal: 'Show folder',
  dirMissing: 'The folder is not there now. It may have been moved, or its drive is not connected.',
  unlist: 'Remove from the list',
  unlistTitle: (name: string) => `Remove ${name} from the list?`,
  unlistBody: 'The folder and its files stay where they are.',
  unlistTrash: 'Also move the folder to the trash',
  unlistTrashBody: (what: string) => `The folder goes to the trash with ${what}.`,
  unlistTrashAny: 'The folder goes to the trash with everything in it.',
  unlistDo: 'Remove',
  unlistTrashDo: 'Move to trash',

  // Deleted
  deleted: 'Deleted in the last 30 days',
  findDeleted: 'Find something deleted',
  nothingDeleted: 'Nothing was deleted in the last 30 days.',
  noneDeletedFound: 'Nothing deleted has that name',
  deletedLocal: 'What you delete here goes to the trash of this computer. Bring it back from there.',
  deletedFailed: 'Could not read what was deleted',
  deletedBy: (who: string, when: string) => `${who}, ${when}`,
  restore: 'Restore',
  restoreOf: (name: string) => `Restore ${name}`,
  restoreMany: (n: number) => (n ? `Restore ${n.toLocaleString()}` : 'Restore'),
  restored: (n: number, name: string) => (n === 1 ? `${name} is back` : `${n.toLocaleString()} items are back`),
  select: (name: string) => `Select ${name}`,
  selectAll: 'Select all',

  // Start
  start: 'Assets',
  startBody: 'Keep models, textures, sounds and other files in collections, and look at them without another program.',
  startWith: 'Start a collection',
  startCloud: 'On Mango Cloud',
  startCloudHint: (host: string) => (host ? `Shared with the people you add on ${host}` : 'Shared with the people you add'),
  startConnect: 'With your team',
  startConnectHint: 'Needs a Mango Cloud, a server of your own. Connect this computer to one in Settings.',
  startLocal: 'On this computer',
  startLocalHint: 'Only for you, in a new folder that Mango makes',
  startFolder: 'From a folder…',
  startFolderHint: 'Files you already have. They stay where they are.',

  // Details
  type: 'Type',
  kinds: {
    model: (format: string) => (format === 'PREFAB' ? 'Unity prefab' : `${format} model`),
    material: () => 'Unity material',
    image: (format: string) => `${format} picture`,
    audio: (format: string) => `${format} sound`,
    video: (format: string) => `${format} video`,
    text: (format: string) => `${format} text`,
    package: () => 'Unity package',
    other: (format: string) => (format ? `${format} file` : 'File'),
  } satisfies Record<Kind, (format: string) => string>,
  size: 'Size',
  dimensions: 'Dimensions',
  length: 'Length',
  sound: 'Sound',
  soundOf: (rate: string, channels: string) => [rate, channels].filter(Boolean).join(', '),
  channels: (n: number) => (n === 1 ? 'mono' : n === 2 ? 'stereo' : `${n} channels`),
  rate: (hz: number) => `${(hz / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} kHz`,
  triangles: 'Triangles',
  vertices: 'Vertices',
  meshes: 'Meshes',
  materials: 'Materials',
  textures: 'Textures',
  bones: 'Bones',
  clips: 'Animations',
  extent: 'Extent',
  inFolder: 'Folder',
  addedBy: 'Added by',
  changed: 'Changed',
  contains: 'Contains',
  empty: 'Nothing',
  tally: (f: number, d: number) => [f && files(f), d && folders(d)].filter(Boolean).join(', '),
  versions: 'Versions',
  current: 'Current',
  versionsFailed: 'Could not read the versions',
  restoreVersion: (when: string) => `Restore the version of ${when}`,
  saveVersion: (when: string) => `Save the version of ${when}`,
  versionBack: (name: string) => `${name} is as it was`,
  undo: 'Undo',
  saveFailed: 'Could not save it',
  savedTo: (where: string) => `Saved to ${where}`,
}

export type Strings = typeof en
export const strings = spoken<Strings>({ en, de, ru })
