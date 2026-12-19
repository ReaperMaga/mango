/**
 * Which background work never ends by itself (`app/utils/backgroundWork.ts`).
 *
 *   node --test tests/backgroundWork.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { allEndless, looksEndless } from '../app/utils/backgroundWork.ts'

test('servers, previews, watchers and log followers never end by themselves', () => {
  for (const cmd of [
    'npm run dev', 'pnpm dev', 'yarn start', 'bun run preview', 'npm run dev -- --port 5173', 'cd web && npm run dev',
    'npx vite', 'vite', 'vite --host 0.0.0.0 --port 5173', 'vite preview', 'npm run build && npm run preview',
    'next dev', 'npx next dev -p 3001', 'nuxi dev', 'astro dev', 'ng serve', 'webpack serve', 'webpack-dev-server',
    'npx serve dist', 'npx http-server -p 8080', 'python3 -m http.server 8000', 'php -S localhost:8000',
    'python manage.py runserver', 'rails s', 'flask run', 'uvicorn app.main:app --reload', 'nodemon server.js',
    'tsc --watch', 'npm test -- --watch', 'npx vitest --watch', 'cargo watch -x run', 'docker compose up',
    'tail -f /var/log/app.log', 'hugo server -D',
  ]) assert.ok(looksEndless(cmd), cmd)
  for (const description of ['Start the Vite dev server', 'Run development server', 'Serve the built site', 'Start preview server', 'Watch for changes'])
    assert.ok(looksEndless('', description), description)
})

test('builds, tests, installs and anything unknown may end, and are waited for', () => {
  for (const cmd of [
    'npm run build', 'pnpm build', 'vite build', 'npx vite build --mode production', 'npm test', 'pnpm test',
    'npx playwright test', 'npx vitest run', 'cargo build --release', 'cargo test', 'npm install', 'pnpm -w install',
    'npm install -w web', 'docker compose up -d', 'docker compose up --detach', 'tsc --noEmit', 'sleep 30',
    'grep -w server src', 'npm run lint', './scripts/e2e.sh', 'make',
  ]) assert.equal(looksEndless(cmd), false, cmd)
  for (const description of ['Build the server', 'Run the dev server tests', 'Install dependencies', 'Typecheck the project', 'Run Playwright screenshots', ''])
    assert.equal(looksEndless('', description), false, description)
  assert.equal(looksEndless(), false)
})

test('a description names what the command does not, and the command line wins when it says', () => {
  assert.ok(looksEndless('./run.sh', 'Start the dev server'))
  assert.ok(looksEndless('npm run dev', 'Build and run'))
  assert.equal(looksEndless('./run.sh', 'Build then watch output'), false)
  assert.ok(allEndless([['npm run dev'], ['', 'Watch for changes']]))
  assert.equal(allEndless([['npm run dev'], ['npm run build']]), false)
  assert.equal(allEndless([]), false)
})
