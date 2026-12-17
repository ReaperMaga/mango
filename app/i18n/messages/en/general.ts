export const general = {
  description: 'Language, windows, and the questions Mango asks before it changes your chats.',
  language: {
    title: 'Language',
    hint: 'Agent replies and terminal output are not translated.',
    label: 'Interface language',
    system: 'System',
  },
  modes: {
    plan: {
      label: 'Plan',
      hint: 'Read-only. The agent explores and proposes a plan; it changes nothing.',
    },
    ask: {
      label: 'Ask first',
      hint: 'The agent asks before every edit and every command.',
    },
    edits: {
      label: 'Accept edits',
      hint: 'The agent edits files without asking, and still asks before commands.',
    },
    auto: {
      label: 'Full auto',
      hint: 'The agent never asks. It edits files and runs commands on its own.',
    },
  },
  confirm: {
    title: 'Confirmations',
    archive: 'Before archiving a chat',
    delete: 'Before deleting a chat',
    deleteHint: 'Deleting removes the chat and its messages for good.',
  },
  windows: {
    sidebar: 'Sidebar view',
    project: 'Single project',
    default: 'Default',
    workspace: 'Workspace',
    projectHint: 'Show chats for the active project.',
    workspaceHint: 'Group chats by project in this window.',
    newWindowHint: 'To group projects here, set “Open a project in” to “This window”.',
    title: 'Windows',
    openIn: 'Open a project in',
    openInHint: 'When this window already has other projects open.',
    ask: 'Ask each time',
    this: 'This window',
    new: 'New window',
  },
}
