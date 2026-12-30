/** What asking AI says. */

import { ai as de } from '../i18n/de/ai.ts'
import { spoken } from '../i18n/language.ts'
import { ai as ru } from '../i18n/ru/ai.ts'
import type { PropertyType, ViewType } from '../model.ts'

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export const en = {
  titles: { transcript: 'Save transcript', preview: 'AI preview', audio: 'Transcribe audio', create: 'Create with AI', ask: 'Ask AI' },

  /** What is sent along, beside its name. */
  context: {
    rows: (name: string, n: number, selected: boolean) => `${name} · ${n}${selected ? ' selected' : ''} ${n === 1 ? 'row' : 'rows'} and schema`,
    folder: (name: string) => `${name} · titles only`,
    selection: (name: string) => `${name} · selection only`,
    page: (name: string) => `${name} · page text`,
  },
  assignees: 'Include available assignees',
  assigneesHint: 'Share names from this database with the model to assign tasks.',

  audio: {
    microphone: 'Microphone',
    desktop: 'Desktop audio',
    /** Who speaks, before each part of a transcript. */
    from: { mic: 'Microphone', desktop: 'Desktop' },
    start: 'Start recording',
    goOn: 'Continue recording',
    paused: 'Paused',
    dictating: 'Dictating',
    listening: 'Listening',
    resume: 'Resume',
    pause: 'Pause',
    stop: 'Stop',
    dictate: 'Dictate',
    hide: 'Hide audio',
    show: 'Show audio',
    transcribe: 'Transcribe audio',
    hideRecording: 'Hide recording',
    local: 'Transcription runs locally. Stop to review the text.',
  },
  transcript: 'Transcript',
  transcriptPlaceholder: 'Record or paste a transcript…',
  notes: 'Personal notes',
  sendNotes: 'Send personal notes to the model',
  keepTranscript: 'Keep source transcript on the page',
  keepNotes: 'Include personal notes on the page',
  included: (n: number, notes: boolean) => `Included with your request · ${n} transcript characters${notes ? ' and personal notes' : ''}`,
  /** The title of a page that holds only a transcript. */
  transcriptOf: (date: string) => `Transcript · ${date}`,

  request: 'Instructions for AI',
  requestPlaceholder: 'Describe a document, database or change…',
  simulated: 'This preview simulates recording and AI replies. It uses no devices or agent quota.',
  quota: 'Preview sends your request and included text to the selected model and uses agent quota.',
  examples: {
    decisions: 'Summarize decisions and open questions. Create a linked table of follow-up tasks.',
    design: 'Turn this recording into a design document with goals, constraints and next steps.',
    board: 'Create a board grouped by development status.',
    missing: 'Summarize these rows and flag missing information.',
    newRows: 'Suggest three new rows that fit the current columns.',
    rewrite: 'Rewrite this more clearly, preserving the facts.',
    checklist: 'Extract action items as a checklist.',
    brief: 'Draft a project brief and a linked milestone database.',
    reading: 'Create a reading list database with status, genre and rating.',
  },

  modes: {
    create: 'Create in…',
    append: 'Append to page',
    insertAfter: 'Insert after selection',
    insertHere: 'Insert at cursor',
    replace: 'Replace selection',
  },
  createIn: 'Create in',
  applyTo: 'Apply to',
  workspace: 'Workspace',
  toReplace: 'Text to replace',
  pagePreview: 'Page preview',
  pageTitle: 'Page title',

  discardAsk: 'Discard your request, draft and any unsaved transcript or notes?',
  keepEditing: 'Keep editing',
  discard: 'Discard',
  editPrompt: 'Edit prompt',
  cancel: 'Cancel generation',
  back: 'Back',
  regenerate: 'Regenerate',
  apply: { selected: 'Apply selected', create: 'Create', replace: 'Replace selection', insert: 'Insert' },
  saveWithoutAi: 'Save without AI',
  viewDraft: 'View draft',
  preview: 'Preview',
  /** What an undo entry is called ("Undo apply AI draft"). */
  steps: { transcript: 'save transcript', draft: 'apply AI draft' },

  sources: {
    untitled: 'Untitled',
    chat: 'Chat',
    page: 'Page transcript',
    file: 'Project file',
    pick: 'Choose project text files',
    add: 'Add source',
    placeholder: 'Chat or saved transcript…',
    size: (name: string, n: number) => `${name} · ${n} characters`,
    remove: 'Remove source',
    /** Who wrote it, before each message of a chat. */
    roles: { user: 'user', agent: 'agent' },
  },

  table: {
    size: (rows: number, columns: number, views: number) =>
      [count(rows, 'row'), count(columns, 'new column'), ...(views ? [count(views, 'view')] : [])].join(' · '),
    create: (name: string) => `Create ${name}`,
    name: 'Database name',
    addColumn: (name: string) => `Add ${name}`,
    columnName: 'Column name',
    createView: (name: string) => `Create view ${name}`,
    viewName: 'View name',
    groupBy: 'Group by',
    updates: 'Select the updates you want. Previous values appear above each change.',
    title: 'Title',
    includeRow: (n: number) => `Include row ${n}`,
    rowTitle: 'Row title',
    empty: 'Empty',
    yes: 'Yes',
    no: 'No',
  },
  /** Kinds of columns and views, within a line. */
  types: {
    text: 'text', number: 'number', status: 'status', select: 'select', multiSelect: 'multiSelect', person: 'person', date: 'date',
    checkbox: 'checkbox', url: 'url', files: 'files', relation: 'relation', formula: 'formula', rollup: 'rollup',
    createdTime: 'createdTime', updatedTime: 'updatedTime', unsupported: 'unsupported',
  } satisfies Record<PropertyType, string>,
  views: { table: 'table', board: 'board', list: 'list', calendar: 'calendar', gallery: 'gallery', timeline: 'timeline' } satisfies Record<ViewType, string>,
  /** Titles of callouts a model left without one, by the kind it named. */
  callouts: { note: 'Note', tip: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution' },

  errors: {
    stale: 'The source changed. Reopen Ask AI to use the latest version.',
    tooLarge: 'Too much text. Select a smaller section or fewer rows.',
    notLoaded: 'Could not load the source.',
    inAttachment: 'Select text outside the attachment.',
    tooManyRows: 'Select up to 200 rows before asking AI about this database.',
    notSaved: 'Could not save this draft. Check that the destination is writable.',
    noText: 'No text to attach.',
    pageNotRead: 'Could not read the page.',
    noTranscript: 'This page has no saved transcript. Choose another page.',
    markdown: 'Use plain Markdown without HTML, images or Planner links.',
    notAPage: 'The reply could not be read as a page. Edit the request or generate again.',
    format: 'Unexpected format. Edit the request or generate again.',
    json: 'The reply was not valid JSON. Edit the request or generate again.',
    name: 'Use a short, non-empty name.',
    value: (name: string, type: string) => `Check the value for “${name}” (${type}).`,
    person: 'Include available assignees and use an exact name from the list.',
    sameColumns: 'Column names must be distinct.',
    boardColumn: 'Choose an included status, select or checkbox column for this board.',
    unknownColumn: (name: string) => `Unknown or ambiguous column “${name}”.`,
    noField: 'Choose at least one field to update.',
    noPlace: 'Could not place the new entries. Move the last entry and try again.',
    noChange: 'Select at least one change.',
    noBlock: 'Select at least one block or database.',
    noTitle: 'Enter a title.',
  },
}

export type Strings = typeof en
export const strings = spoken<Strings>({ en, de, ru })
