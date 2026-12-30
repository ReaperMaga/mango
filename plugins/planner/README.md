# Planner

Keep documents, databases and transcripts together in the project workspace. Open **Planner** under **Plugins**
with <kbd>Ctrl/⌘</kbd> <kbd>Shift</kbd> <kbd>D</kbd> or from the command palette.

Planner speaks English, German and Russian and follows **Settings > General > Language**. Names a template puts into a
new database keep the language they were made in.

## Home

Choose **Home** in the sidebar to start a blank page, use the Tasks, Bug tracker or Notes template, create an
empty table or import a CSV file. **This project** and **Everywhere** control where the new page or database appears.

**Recently opened** keeps up to 20 pages and databases per project on this computer. Filter the list by type or
favorites. Click the star beside a page to add it to **Favorites** in the sidebar.

## Pages and folders

- Use **New page** to write, the arrow beside it to create a database, or the folder button beside **Workspace**.
  Folders and pages can hold other pages, folders and databases. Drag a row onto a parent to nest it, or to an
  edge to reorder it. **Move to…** in the row menu offers the same destinations.
- Search Planner to find titles, page text or database rows. Star a page for quick access. The menu also has
  custom icons, illustrated or uploaded page covers, duplication, project scope and **Move to trash**.
  Restoring a folder brings back its contents. A copy of a folder gets its own copies of the enclosed records.
- Press `/` in a paragraph to pick a block. Use **Toggle**, **Callout** or **Transcript** for a text section.
  The grip beside a block lets you reorder, change its type, duplicate, delete or make a linked task.
  Use the grip on a code block to set its language. Code highlighting is lexical.
- Type `@` to find pages, people or records. **Link to project file** stores the relative path. **Image or file**
  attaches a small file to the page. Local PNG, JPEG and GIF attachments display inline. Externally linked images
  are never fetched. Uploaded files and the rest of the item must fit within the 1 MiB document limit.
- Use **Save as Planner page** on an assistant reply to copy its text and link the chat.
  **Chat** and **Orchestrator** prepare drafts from an existing document. They do not start a run automatically.
- Existing collections remain databases with their records, views and links. Start a new database from Tasks,
  Bugs, Notes or an empty table. Its settings hold its name, icon, color, description, item labels and properties.

## Database basics

- Properties include text, numbers, select, multi-select, status, people, dates and date ranges, checkboxes, links,
  files, relations, formulas, rollups, created time and last edited time. A property's type can
  be changed later; its values come along where they can. Options have colors, an order, and one can be the default.
- Each view keeps its own filters, sorting, grouping and visible properties. Choose **Add a view** beside the tabs
  to see the same records in a different layout. In a shared database, filters, sorting, folded groups and column widths
  are yours alone until you choose **Save for everyone** (filters and sorting).
- Boards: columns can be added, renamed, colored, moved, folded and hidden; cards show the properties you choose and
  the start of the text.
- Tables: edit in the cells, paste from a spreadsheet, select several rows to change, duplicate or delete them.
- Notes are written as rich text and kept as Markdown: `#`, `-`, `1.`, `[ ]`, `>`, ```` ``` ````, `---`, `**bold**` and
  the like turn into what they mean as you type, `/` opens a menu of blocks (tables too), and pasted Markdown becomes
  formatting. Selected text gets a small bar, <kbd>Ctrl/⌘</kbd> <kbd>B</kbd>, <kbd>I</kbd>, <kbd>E</kbd> and
  <kbd>K</kbd> work, and <kbd>Ctrl/⌘</kbd> <kbd>Enter</kbd> checks a to-do. **Edit as Markdown** in the page's menu shows
  the text itself; text that rich text would change (raw HTML, footnotes) opens that way. What you do not edit stays as
  it was written, and external pictures are only named, never fetched.
- **Open in Orchestrator** previews an editable run draft with the item’s title, Markdown notes and checklist.
  Choose a destination project for shared collections. The saved goal still works if the item is removed or
  Planner is disabled. Preparing a draft leaves the item unchanged and uses no agent quota.
- **Add to planner** on a chat makes an item linked to that chat; **Start a chat** on an item opens one with its text in
  the composer. Nothing is sent by itself.
- CSV in and out, Markdown out.
- Undo and redo, deletions too.

Collections stay on this computer, in Mango's data folder, and are kept when the plugin is removed unless you ask for
them to go. Sharing through a Planner server and sending text to an AI model are separate, optional actions.

## Working with databases

Switch between **Board**, **Table**, **List**, **Calendar**, **Gallery** and **Timeline**. Right-click a tab to
rename or duplicate the view, or use **Show as…** to change its layout. Arrow keys move between tabs,
<kbd>Alt</kbd> and an arrow reorder them, and <kbd>F2</kbd> renames the current one.

**List** shows a compact row for each record. **Gallery** shows the start of the page and previews an uploaded
PNG, JPEG or GIF from a visible Files property. **Calendar** and **Timeline** use a date property that you
choose for that view. Select a day number to add a record on that date. A date range spans the days it covers.
Records without a date appear under **Unscheduled**. Select a record to open its page.

A linked database inside a page edits the same records. Choose **Create independent view** in the embedded
toolbar to duplicate the current view before changing filters or sorts. Changes to a saved view apply wherever
that same view appears; in a shared database your own filters and sorting do, for you. The database name opens the full database.

### Adding properties

- **Status** starts with To do, In progress and Done. Set the default for new records and change the
  names, colors and order in the property editor.
- **Person** on this computer accepts names you type. Reuse a name by picking it again. Server databases
  use the people in the server space.
- **Files** accepts web links and uploads up to 700 KiB at a time. Uploaded bytes count toward the 1 MiB
  document limit and sync along with the record. Use a link for larger files. CSV and Markdown exports
  include filenames and links.
- **Relation** links records in this database or another database available in the project at the same
  storage location. Select the property to pick records. Select a linked name to open its page.
- **Rollup** follows one relation. Count the linked records, or choose a numeric property or checkbox
  to calculate the sum, average, minimum or maximum. A checked box counts as one.
- **Formula** evaluates a numeric expression for each record. Refer to a property by name in brackets,
  for example `round([Hours] * [Rate])`. Use `+`, `-`, `*`, `/`, parentheses, `min`, `max`, `abs` and `round`.
  Unavailable values, circular references and division by zero leave a blank. Formulas and rollups can
  be sorted, filtered and exported.

## Sharing through a planner server

A [planner server](server/README.md) keeps collections for every computer and person connected to one of
its spaces. You run it yourself, and the server's own command line makes the spaces and their access tokens. A token
either edits or only reads.

- Connect in **Settings > Planner server** (or **Connect to a planner server…** in the command palette) with the
  server's address and an access token.
- With [Mango Cloud](https://github.com/ReaperMaga/mango/blob/main/docs/guide/mango-cloud.md) there is no token to paste:
  **Connect shared boards** at the foot of the workspace does it.
- The row at the foot of the workspace shows the server, whether your changes are saved or wait, your name, and who else is
  online. Select it to see which page each of them has open, and go there. The bar over a page, and over an item, shows
  who else has it open. This needs a server from Planner 1.5.0 on; an older one works as before and does not say.
- Each collection lives in one place. The choice on **Home**, also under the arrow beside **New page**, says where new
  pages, folders and databases go: this computer, until you choose the server. A new database's dialog can differ, and
  **Move to …** and the server's name, in the menu of anything at the top of the workspace, moves it with all its items.
  A folder or page takes everything inside it along, and links between those keep working; what is in the trash stays
  where it was. The move can be undone. It is taken away where it was only once all of it has arrived, and it cannot be
  moved off a server that is away. Moving something off the server takes it away from everyone else, so that is
  asked first. If the server is disconnected while something moves there, it shows on this computer until you connect
  again; then the move is finished. A cloud icon in the workspace marks what is on the server.
- In a shared database, **Person** properties assign people such as an assignee or reviewer. The people are who the
  space's tokens are for. You are listed first, and a filter can ask for **Me**: a "My tasks" view shows each person
  their own items, and a new item made in it is assigned to whoever made it. A new Tasks or Bugs collection on the
  server comes with an Assignee. Someone whose tokens were revoked still shows on what they were assigned, held back.
- Everyone sets their own name in **Settings > Planner server > Your name**. People are stored by id, so a new name
  shows on everything they were assigned, on every computer. The names are also written down in the collection, so
  they still read when it moves to this computer or the server cannot be reached.
- Everyone's changes show as they are made, text while it is typed. Two people who change different fields of an item both
  keep their change. When two people change the same field, the later change wins: the text of a page is one field, so do
  not write in the same page at the same time.
- Filters, sorting, folded groups and column widths of a shared database are your own, on this computer. **Save for
  everyone** beside the filters gives the view your filters and sorting, **Reset** goes back to what everyone has. The rest
  of a view (its layout, grouping, hidden groups and visible properties) is the same for everyone.
- When the server cannot be reached, what you opened before stays in view, also after a restart. Changes are kept on this
  computer and sent when the server is back, even if Mango was closed in between, and after disconnecting once the same
  person connects to the same space again. What a window that was closed could not send, another open window sends.
- When the server does not accept the access token any more, shared pages can only be read; what you were typing waits as
  well. Through Mango Cloud the Planner
  gets a new one by itself; otherwise paste a new one in **Settings > Planner server**.
- Chat links are never sent: an item's linked chats show only on the computer that linked them. A collection that
  belongs to a project is matched on other computers by the project's git remote.

## Building it

Unlike the other official plugins it is built: the source is in `src/` (Vue and TypeScript), `main.js` and `styles.css`
are made from it and committed, as plugins install straight from git.

```bash
pnpm plugins:build            # build (--watch: again on every change)
pnpm plugins:check            # typecheck
pnpm test                     # says so when the built files do not match src/
```

The notes' editor is [TipTap](https://tiptap.dev) (MIT, like the rest that is bundled: `THIRD-PARTY.txt`); Markdown in and
out of it is `src/item/notes/markdown.ts`.

Where documents live is behind `PlannerSource` (`src/data/source.ts`): `local.ts` on this computer, `remote.ts` on a
planner server (its protocol is `server/PROTOCOL.md`), and `routed.ts` puts each collection in one of them. `connection.ts`
is the connection as every window shares it, `outbox.ts` the changes that wait for the server (in `mango.data`), and `cache.ts`
what was last read from it (in the webview's IndexedDB). `src/personal.ts` lays a person's own filters over a shared view.
`src/store.ts` is all the interface uses.

## Ask AI and transcribe audio

Use **Create with AI** to start from a blank request, or **Ask AI** on a page, a folder, a database or one of its rows.
The context above the prompt expands to show the text that will be included. A selection limits the page text.
For a folder the model sees the names of its direct children. For a database it sees column definitions and
row titles and values. Select the rows you want first, up to 200 per request.

- Type a request, or choose **Dictate**, approve microphone access and speak. **Stop** finishes the transcription
  in the same prompt. Edit it before sending.
- **Project file** adds a text file from the project. **Chat or saved transcript** adds the text of a project's
  chat messages or a transcript saved on a page. Expand a source to review or edit the copy for this request.
  Removing a source leaves the original alone.
- Pick a model of Claude Code, Codex (0.158 or newer), OpenCode or a provider and choose **Preview**. Mango asks
  before sending the request and included text to the model.
  **Regenerate** also makes a new request. Both can use agent quota or incur provider charges.
- The preview is the page as it will be: headings, lists, to-dos, tables, callouts, toggles, quotes, code and new
  databases where they belong in the text. Write in it as on any page. `/` adds a block, and the grip beside a block
  moves or deletes it. A database that is deleted there, or whose check mark is cleared, is not created. What the
  model has to say about its draft, such as what it assumed, stands above the page and is not saved.
- Edit a new database's name, columns and cells in place. Updates to existing rows start unchecked and show the
  previous values. Choose where to create new pages and databases, append to the current page, or explicitly
  replace selected text. Applying a preview makes one change in Planner's undo history.
- Ask for a board grouped by development status. Review the proposed view name and grouping column,
  including any new status options, before applying it.
- To assign tasks from a transcript, open **Ask AI** on the destination database. Choose **Include available
  assignees** to share names from its person columns with the model. The assistant accepts an exact, unique
  name from the local column or an active member of the server. Review the person selected for each task.
  Add missing people yourself before requesting assignments.

### Longer recordings

Download a speech model under **Settings > Voice**. Choose **Transcribe audio**, select **Microphone**,
**Desktop audio** or both, and get permission from everyone before starting. Desktop capture can include other
apps. Mango transcribes on this computer and labels each segment by audio source. **Pause** temporarily stops
capture. **Hide recording** leaves it running while you work in Planner. Use **View recording** to return.

**Stop** finishes the remaining audio. Correct the transcript and choose **Save without AI** to keep it on a
page, or describe the result you want and preview it. For example, ask for a decision summary and a linked
table of follow-up tasks. Personal notes have separate controls for sending them to the model and saving them
on a page. Check the destination before saving to a shared workspace. Save before closing the Planner tab.
You can also paste an existing transcript without starting a recording.

**Planner settings > Planner AI** hides the AI and recording controls. The browser preview uses simulated
transcripts and model replies without accessing devices or spending quota.
