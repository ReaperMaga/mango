export const behavior = {
  description: 'What new chats start with, how the composer sends, and what a chat shows while the agent works.',
  newChats: 'New chats',
  agent: {
    label: 'Agent',
    hint: 'You can still pick another agent in any chat.',
    each: 'You can still pick another in any chat. Each agent keeps its own model and effort.',
    missing: '{name} isn\'t installed yet, so new chats can\'t start with it. Install it in {agents}.',
    signedOut: '{name} isn\'t signed in yet. Sign in under {agents} before starting a chat with it.',
    noKey: '{name} has no key saved yet, so new chats can\'t run with it. Add one in {agents}.',
  },
  model: {
    hint: 'Used when a chat starts with {agent}. Each agent keeps its own.',
  },
  permissions: {
    label: 'Permissions',
    note: 'You can change these in any chat. A project can have its own in {projects}.',
  },
  composer: 'Composer',
  sendKey: {
    label: 'Send with',
    hint: 'The other one inserts a new line.',
  },
  activity: 'Activity',
  toolCalls: {
    label: 'Tool calls',
    hint: 'Hide successful keeps failures, Zen shows only final answers. Approvals, questions and errors always show.',
    all: 'Show all',
    'hide-ok': 'Hide successful',
    hide: 'Hide all',
    zen: 'Zen',
  },
  breaks: {
    title: 'Long breaks',
    label: 'Large Claude Code chats after a break',
    hint: 'After about an hour the whole chat is read again. Compacting first keeps a summary and spends less, but can lose details. Automatic uses some of your limit without asking.',
    ask: 'Ask when I return',
    auto: 'Compact automatically',
    off: 'Off',
    above: 'Above',
    aboveHint: 'A project can have its own size.',
    tokens: '{n} tokens',
  },
}
