import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_SETTINGS, demoOrchestration } from '../app/utils/orchestration.ts'
import { graphNodeId } from '../app/types/runGraph.ts'
import { projectRun, scrubText } from '../app/utils/runGraph.ts'
import { inspectRunNode } from '../app/utils/runGraphInspector.ts'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { priorEvidence } from '../app/utils/runWorkflow.ts'
import { nodeLabeler } from '../app/utils/runGraphLinks.ts'
import { searchGraph } from '../app/utils/runGraphTraversal.ts'

test('ordinary sentences cannot expose a credential through the inspector, title or search index', () => {
  for (const sample of [
    'The password was MANGOCANARY', 'The password for db is MANGOCANARY',
    'The password has been set to MANGOCANARY', 'The API key is now "two words MANGOCANARY"',
    'The client secret for the staging server was MANGOCANARY',
    'The access token was changed to MANGOCANARY', 'Password for Alice: MANGOCANARY',
    'The password was reset to "two words\nMANGOCANARY"', 'Access token MANGOCANARY',
    'Das Passwort lautet MANGOCANARY', 'Пароль для входа был MANGOCANARY',
    'Passwort: MANGOCANARY', 'Kennwort MANGOCANARY', 'Schlüssel: MANGOCANARY',
    'Пароль: MANGOCANARY', 'Пароль MANGOCANARY', 'Пароль администратора: MANGOCANARY',
    'Токен: MANGOCANARY', 'API-ключ: MANGOCANARY', 'токен MANGOCANARY',
    'Login: admin / MANGOCANARY', 'Admin login is admin/MANGOCANARY',
    'Credentials: admin / MANGOCANARY', 'The token we used was MANGOCANARY',
    'Log in with MANGOCANARY as the password', 'the private key MANGOCANARY',
    'secret value MANGOCANARY', 'The new password, MANGOCANARY, works',
    "It's MANGOCANARY, the password", 'The PIN is MANGOCANARY',
    'set PASSWORD in .env to MANGOCANARY', 'password -> MANGOCANARY',
    '| password | MANGOCANARY |', 'The password is currently MANGOCANARY',
    'The password is: MANGOCANARY', 'The password is currently "two words MANGOCANARY"',
    'Das Kennwort ist derzeit MANGOCANARY', 'Пароль → MANGOCANARY',
    'Use "two words MANGOCANARY" as the password',
    'Login name, password: MANGOCANARY', 'password field: MANGOCANARY',
    'token rotation -> MANGOCANARY',
  ]) {
    const run = mockRunGraph('review-loop')
    const phase = run.phases[0]!
    const task = phase.tasks![0]!
    task.title = task.report = 'Checked login. ' + sample + '. Verified.'
    const before = JSON.stringify(run)
    const { graph } = projectRun(run, { now: run.updatedAt, observedAt: null, freshness: 'local' })
    const id = graphNodeId('task', phase.id, task.id, null)
    const detail = inspectRunNode(run, graph, id)!
    assert.ok(!/MANGOCANARY|two words/.test(JSON.stringify([graph, detail])), 'disclosure in graph or inspector')
    assert.match(detail.entries.find(e => e.kind === 'report')!.text, /^Checked login\..*Verified\.$/)
    assert.deepEqual(searchGraph(graph, 'MANGOCANARY'), [])
    assert.equal(JSON.stringify(run), before)
  }
})

test('ordinary descriptions of authentication features survive projection and remain searchable', () => {
  for (const sample of [
    'The password field is now required.', 'Changed password validation to require 12 chars',
    'Added a token for the API key for each user in tests.', 'Improved token rotation.',
    'Updated password inputs and login forms.', 'Added a password input to the login form.',
    'Implement token refresh and token validation.', 'The token was refreshed.',
  ]) {
    const run = mockRunGraph('review-loop')
    const phase = run.phases[0]!
    const task = phase.tasks![0]!
    task.title = task.report = sample
    const { graph } = projectRun(run, { now: null, observedAt: null, freshness: 'local' })
    const id = graphNodeId('task', phase.id, task.id, null)
    assert.equal(graph.nodes.find(n => n.id === id)?.title, sample)
    assert.equal(inspectRunNode(run, graph, id)?.entries.find(e => e.kind === 'report')?.text, sample)
    assert.ok(searchGraph(graph, sample).includes(id))
  }
})

test('graph task labels and inspector reports hide alphabetic credentials while retaining context', () => {
  for (const sample of [
    'Set password to PRIVATEVALUE', 'passphrase: PRIVATEVALUE', 'docker login -p PRIVATEVALUE',
    'DB_PASS=PRIVATEVALUE', 'set the DB_PASS to PRIVATEVALUE', 'the passphrase is PRIVATEVALUE',
    'mysql -u root -pPRIVATEVALUE db', 'sshpass -p PRIVATEVALUE ssh host', 'AZURE_CLIENT_SECRET PRIVATEVALUE',
    'PASS=PRIVATEVALUE', '--passphrase PRIVATEVALUE', 'sshpass -pPRIVATEVALUE ssh host',
    'mysql -P 3306 -pPRIVATEVALUE db',
    'sshpass -p "two words PRIVATEVALUE" ssh host', 'Set password to "two words PRIVATEVALUE"',
  ]) {
    const run = mockRunGraph('review-loop')
    const phase = run.phases[0]!
    const task = phase.tasks![0]!
    task.title = 'Login check. ' + sample
    task.report = 'Tests pass after migration. ' + sample + ' Verified.'
    const { graph } = projectRun(run, { now: run.updatedAt, observedAt: null, freshness: 'local' })
    const id = graphNodeId('task', phase.id, task.id, null)
    const label = graph.nodes.find(node => node.id === id)!.title!
    const report = inspectRunNode(run, graph, id)!.entries.find(e => e.kind === 'report')!.text
    assert.match(label, /^Login check\./)
    assert.match(report, /^Tests pass after migration\..*Verified\.$/)
    assert.doesNotMatch(label + report, /PRIVATEVALUE|two words/)
  }
})

test('graph redacts complete multiline, formatted and shell credentials before excerpting', () => {
  for (const sample of [
    '--password=`alpha DO_NOT_DISPLAY`',
    'password is DO_NOT_DISPLAY',
    'API key is DO_NOT_DISPLAY',
    '`password`: DO_NOT_DISPLAY',
    '**API_KEY**: DO_NOT_DISPLAY',
    'AWS_SESSION_TOKEN DO_NOT_DISPLAY',
    'client secret "DO_NOT_DISPLAY"',
    'password="first line\nDO_NOT_DISPLAY"',
    'password: "first line\n   second\nDO_NOT_DISPLAY"',
    'curl -u admin:abc\\ DO_NOT_DISPLAY',
    'service:DO_NOT_DISPLAY@localhost:5432',
    '-----BEGIN PGP PRIVATE KEY BLOCK-----\nDO_NOT_DISPLAY\n-----END PGP PRIVATE KEY BLOCK-----',
    'Set-Cookie: session=a; another=DO_NOT_DISPLAY',
    'Basic "DO_NOT_DISPLAY"',
    'auth token is DO_NOT_DISPLAY',
    'X-Api-Key: a\n  DO_NOT_DISPLAY',
    'password="first line\nDO_NOT_DISPLAY' + 'x'.repeat(30000),
  ]) {
    const text = scrubText('Safe text. ' + sample, 600)
    assert.match(text, /^Safe text\./)
    assert.doesNotMatch(text, /DO_NOT_DISPLAY/)
  }
})

test('goal truncation, phase and task summaries and findings use the same privacy boundary', () => {
  const o = demoOrchestration('/work', 1700000000000)
  o.title = ''
  o.goal = 'a'.repeat(69) + ' npm_' + 'z'.repeat(30)
  const p = o.phases[0]!
  const task = p.tasks![0]!
  p.title = p.summary = task.title = task.report = p.rounds[0]!.reviews[0]!.findings[0]!.detail =
    'Built the API. `password`: DO_NOT_DISPLAY'
  task.writes = ['src/a.ts', '.env.local', '.ssh/id_ed25519']
  const before = JSON.stringify(o)
  const { graph } = projectRun(o, { now: null, freshness: 'local', observedAt: null })
  const details = graph.nodes.map(n => inspectRunNode(o, graph, n.id))
  const rendered = JSON.stringify([graph, details])
  assert.doesNotMatch(rendered, /npm_z|DO_NOT_DISPLAY|\.env\.local|id_ed25519/)
  assert.match(rendered, /Built the API/)
  assert.match(rendered, /src\/a\.ts/)
  assert.ok(details.some(d => d?.destinations.some(to => to.view === 'tasks' && to.task === task.id)))
  assert.equal(JSON.stringify(o), before)
})

test('a reservation for a sensitive path names the blocking task but omits the path', () => {
  const o = demoOrchestration('/work', 1700000000000)
  o.format = 2
  o.settings = { ...DEFAULT_SETTINGS, workspace: 'shared' }
  const p = o.phases[0]!
  const [a, b] = p.tasks!
  o.phases = [{ ...p, status: 'working', rounds: [], summary: undefined, endedAt: undefined, tasks: [
    { ...a!, key: a!.id, status: 'working', writes: ['.env.local'] },
    { ...b!, key: b!.id, persona: '', status: 'pending', writes: ['.env.local'] },
  ] }]
  const { live } = projectRun(o, { now: 1700000000000, freshness: 'local', observedAt: null })
  const id = (task: string) => graphNodeId('task', p.id, task, null)
  assert.deepEqual(live.nodes.get(id(b!.id))?.reason, { code: 'file', label: null, heldByNodeId: id(a!.id) })
})

test('redaction precedes task headings, linked labels, evidence budgets and search indexing', () => {
  const run = mockRunGraph('review-loop')
  const phase = run.phases[0]!
  phase.status = 'done'
  const task = phase.tasks![0]!
  phase.title = 'Migration. Zugangsdaten: PHASECANARY'
  task.title = 'Password strength meter. curl -u "demo":"TASKCANARY ' + 'x'.repeat(240) + '"'
  task.brief = 'Token parsing. npm config set //registry.example/:_authToken BRIEFCANARY'
  task.report = 'Reset emails checked. The password field contains REPORTCANARY'
  phase.summary = 'Finished. DB_SECRET SUMMARYCANARY'
  const before = JSON.stringify(run)
  const { graph, live } = projectRun(run, { now: null, freshness: 'local', observedAt: null })
  const id = graphNodeId('task', phase.id, task.id, null)
  const detail = inspectRunNode(run, graph, id)!
  const label = nodeLabeler(graph, live, {
    kind: k => k, round: String, attempt: String, revision: String, persona: () => null,
  })
  const evidence = priorEvidence(run, 1, () => 'Worker. Creds: NAMECANARY')
  assert.match(evidence, /Password strength meter/)
  assert.match(evidence, /Reset emails checked/)
  assert.match(label(id), /Password strength meter/)
  assert.match(JSON.stringify(detail), /Token parsing/)
  assert.doesNotMatch(JSON.stringify([detail, graph, label(id), evidence]), /CANARY/)
  assert.deepEqual(searchGraph(graph, 'CANARY', node => label(node.id)), [])
  assert.ok(searchGraph(graph, 'strength meter').includes(id))
  assert.equal(JSON.stringify(run), before)
})
