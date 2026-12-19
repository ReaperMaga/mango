/**
 * Whether background work an agent left running looks like something that never ends by itself: a dev or preview
 * server, a file watcher, a log follower. An Orchestrator job stops such work right after its reply instead of waiting
 * on it (`watchBackground` in `orchestrationEngine.ts`); anything else may be a build or a test run worth waiting for.
 *
 * Read from what the CLI says about the task: its command line and its description (Claude Code's tasks carry the Bash
 * call's description, "Start the Vite dev server"). Conservative on purpose: a build, a test run or an install is never
 * endless unless it watches. Plain TypeScript, no Node APIs: runnable in tests.
 */

/** Commands that serve or follow until stopped. */
const SERVES = new RegExp([
  String.raw`\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve|preview|storybook)\b`,
  String.raw`\b(?:npx|pnpx|bunx|pnpm\s+exec|pnpm\s+dlx)\s+(?:vite(?!\s+(?:build|optimize)\b)|serve|http-server|live-server|next\s+dev|nuxt\s+dev|astro\s+dev)\b`,
  String.raw`(?:^|[\s/&;|(])vite(?:\s+(?:dev|serve|preview))?(?:\s+--?\w[\w-]*(?:[ =]\S+)?)*\s*$`,
  String.raw`\b(?:next|nuxi?|astro|remix|vinxi)\s+(?:dev|start|preview)\b`,
  String.raw`\bng\s+serve\b`, String.raw`\bwebpack(?:-dev-server|\s+serve)\b`, String.raw`\b(?:hugo|jekyll)\s+serve`,
  String.raw`\b(?:http-server|live-server|nodemon|browser-sync)\b`,
  String.raw`\bpython[\d.]*\s+-m\s+http\.server\b`, String.raw`\bphp\s+-S\b`, String.raw`\bmanage\.py\s+runserver\b`,
  String.raw`\brails\s+s(?:erver)?\b`, String.raw`\bflask\s+run\b`, String.raw`\b(?:uvicorn|gunicorn|hypercorn)\b`,
  String.raw`\b(?:cargo|dotnet)\s+watch\b`,
  String.raw`\bdocker[\s-]compose\s+up\b(?!.*\s(?:-d|--detach)\b)`,
  String.raw`\btail\s+-[a-zA-Z]*[fF]\b`, String.raw`\bjournalctl\b.*\s-f\b`,
].join('|'), 'i')

/** Watch mode, whatever the tool. */
const WATCHES = /(?:^|\s)--watch(?:All)?(?:[\s=]|$)|\bwatch\s+mode\b/i

/** A description of a server or watcher ("Start dev server", "Run the preview server", "Watch for changes"). */
const DESCRIBED = /\b(?:dev(?:elopment)?|preview|local|static|web|http|file)\s+server\b|\bserve(?:s|ing)?\s+(?:the\s+)?(?:[\w-]+\s+)?(?:app|site|page|build|files|dist|project)\b|\bwatch(?:er|ing)?\b(?!\s*(?:the\s+)?(?:output|result|log))/i

/** Work that ends by itself, even with "server" in it ("build the server", "test the dev server"). */
const FINITE = /\b(?:build|test|tests|lint|typecheck|type-check|check|install|compile|migrate|deploy|bundle|e2e)\b/i

/** Whether one task (its command line and description, any of which may be empty) looks like it never ends. */
export function looksEndless(...texts: Array<string | undefined>): boolean {
  const all = texts.filter((t): t is string => !!t && !!t.trim())
  if (!all.length) return false
  // The command line decides when it says; a description only when nothing in it names finite work.
  if (all.some(t => WATCHES.test(t) || SERVES.test(t))) return true
  return all.some(t => DESCRIBED.test(t)) && !all.some(t => FINITE.test(t))
}

/** Whether there is work left and every piece of it looks endless. */
export function allEndless(tasks: Array<Array<string | undefined>>): boolean {
  return tasks.length > 0 && tasks.every(t => looksEndless(...t))
}
