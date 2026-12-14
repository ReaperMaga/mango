/**
 * `.env` files by their name, as the editor and Settings > Projects > Environment variables see
 * them: `.env`, `.env.*` (`.env.local`, `.env.production`) and `*.env` (`dev.env`). Example and
 * template files are dotenv too; only that settings page leaves them out until they are asked for.
 * `.envrc` is a shell script, not dotenv.
 *
 * Plain TypeScript with no imports, so it runs in Node as well as the app.
 */

/** Monaco's language id for dotenv files; `envLanguage.ts` registers it. */
export const ENV_LANGUAGE = 'dotenv'

/** Whether a file name (not a path) is a dotenv file. */
export function isEnvFile(name: string): boolean {
  const lower = name.toLowerCase()
  return lower === '.env' || lower.startsWith('.env.') || lower.endsWith('.env')
}
