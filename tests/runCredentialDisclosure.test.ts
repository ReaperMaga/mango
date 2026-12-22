import test from 'node:test'
import assert from 'node:assert/strict'
import { redactCredentials } from '../app/utils/runRedaction.ts'

test('shell arguments are complete units, including independently quoted fragments and abbreviated environment secrets', () => {
  for (const sample of [
    'curl -u "admin":"two words CANARY" host', "curl --proxy-user='user':CANARY host",
    'curl -U"admin":CANARY host', 'curl --user "admin:prefix"CANARY host',
    'GH_TOKEN CANARY', 'DB_TOKEN was CANARY', 'CI_SECRET is currently CANARY', 'DB_SECRET CANARY', 'CI_AUTH CANARY', 'TEST_API_KEY CANARY',
    'mysqldump -P 3306 -pCANARY db', "mysqladmin -u root -p'alpha CANARY' ping",
    'npm config set //registry.example/:_authToken CANARY', 'npm config set _auth CANARY',
    'npm config set "//registry.example/:_password" "alpha CANARY"',
  ]) {
    const masked = redactCredentials('Checked. ' + sample + ' Verified.')
    assert.doesNotMatch(masked, /CANARY|two words|alpha/, sample)
    assert.match(masked, /^Checked\..*Verified\.$/, sample)
  }
})

test('prose disclosures include both sides of rotations, reversed values and assignments after feature nouns', () => {
  for (const sample of [
    'Changed the password from OLDVALUE to CANARY', 'The passphrase was OLDVALUE and is now CANARY',
    'Password: "OLDVALUE" -> "CANARY"', 'password "OLDVALUE" changed to "CANARY"',
    'CANARY is our new password', 'Use CANARY for the admin password', 'My passphrase remains CANARY',
    'CANARY was the old passphrase', 'CANARY is the password for staging', 'CANARY (password)',
    'password field is set to CANARY', 'password field contains CANARY', 'password input value CANARY',
    'token refresh CANARY', 'token refresh opaqueCanary', 'password field alphabeticcanary', 'password reset CANARY', 'password validation AbC123CANARY',
    'Password strength meter: CANARY', 'The password field is now "two words CANARY"',
    'Datenbankpasswort lautet CANARY', 'Admin-Kennwort: CANARY', 'Zugangsdaten: admin / CANARY',
    'Creds are admin:CANARY', 'Login was admin / CANARY', 'Пароль для входа — CANARY',
    // f-mxxijl3c2sa8: a hyphenated compound used as a label.
    'Passwort-Feld: CANARY', 'Password-Field: CANARY', 'API-Key-Wert = CANARY',
  ]) {
    assert.doesNotMatch(redactCredentials(sample), /OLDVALUE|CANARY|two words/i, sample)
  }
})

test('ordinary descriptions retain their words, punctuation and localized feature names', () => {
  for (const sample of [
    'Added a password strength meter.', 'Test password reset emails in Settings.',
    'Improved token parsing and passphrase validation.', 'Password settings are in Settings.',
    'Store the password in the keychain.', 'Save the token to the keychain.',
    'The PIN entry is required.', 'Added a PIN entry field.', 'Password reset is available in Settings.',
    'Login is working again.', 'Login was successful.', 'Login is required to continue.',
    'Login is now enabled.', 'Login is now possible.', 'Added support for password reset emails.', 'Login is broken.', 'The password field is now required.',
    'Проверили поле пароля и вход.', 'Пароль хранится в связке ключей.', 'Токен обновлён.',
    'Пароль сброшен.', 'Пароль можно изменить в настройках.', 'Пароль и токен скрыты.', 'The password was updated.',
    'Changed password validation to require 12 chars', 'The token is stored in the keychain.',
    'The password-reset flow is ready.', 'Fixed the Passwort-Feld layout.',
  ]) assert.equal(redactCredentials(sample), sample)
})

test('unterminated quoted input and incomplete command lines stay bounded', () => {
  const long = 'a'.repeat(25000)
  assert.equal(redactCredentials(long).length, 20000)
  assert.doesNotMatch(redactCredentials('curl -u "account":"two words CANARY\n' + long), /CANARY|two words/)
})

test('secret flags of common command-line tools mask their argument (f-mxy0hhcvzqyd)', () => {
  for (const sample of [
    'redis-cli -a CANARY', 'sqlcmd -U sa -P CANARY', 'ldapsearch -x -D cn=admin -w CANARY', 'keytool -storepass CANARY',
    'openssl enc -k CANARY', 'az login -u a@b.c -p CANARY', 'htpasswd -b users admin CANARY', 'htpasswd -nb admin CANARY',
    'PGPASSWORD CANARY psql', 'mysql -u root "-p"CANARY db', 'openssl pkcs12 -passout pass:CANARY',
    'pw: CANARY', 'The admin pw is CANARY', 'user admin, pass CANARY',
  ]) {
    const masked = redactCredentials('Checked. ' + sample + ' Verified.')
    assert.doesNotMatch(masked, /CANARY/, sample)
    assert.match(masked, /^Checked\..*Verified\.$/, sample)
  }
  // htpasswd's batch flag is not a cookie: the file and account stay readable.
  assert.match(redactCredentials('htpasswd -b users admin CANARY'), /users admin/)
})

test('a concatenated quoted and unquoted argument is one unit (f-mxxsrn31ea8m)', () => {
  for (const sample of [
    'curl -H "Authorization: Bearer "CURLCANARY host', "curl --header 'X-Api-Key: '\"CURLCANARY\" host",
    'export DB_PASS=""REPORTCANARY', "export API_TOKEN='a'REPORTCANARY", 'deploy --token "a"REPORTCANARY now',
    'Authorization: "Bearer "REPORTCANARY',
  ]) assert.doesNotMatch(redactCredentials('Ran. ' + sample + ' Done.'), /CANARY/, sample)
})

test('an authentication header is removed whole, scheme and value (f-mxxsrn313mag)', () => {
  for (const sample of [
    'Authorization: Bearer EXAMPLECANARY', 'Authorization: Basic EXAMPLECANARY', 'Proxy-Authorization: Token EXAMPLECANARY',
    'authorization: bearer EXAMPLECANARY', 'Authorization: EXAMPLECANARY123', 'X-Api-Key: EXAMPLECANARY', 'Cookie: sid=EXAMPLECANARY',
    'headers: {"Authorization": "Bearer EXAMPLECANARY"}',
  ]) {
    const masked = redactCredentials(sample)
    assert.doesNotMatch(masked, /EXAMPLECANARY|Bearer|Basic|Token/i, sample)
  }
})

test('prose about passes, pass words and authorization stays readable', () => {
  for (const sample of [
    'pass the tests', 'Make the build pass the tests.', 'All tests pass now.', 'PASS src/a.test.ts', 'A second pass over the parser.',
    'Added a password strength meter.', 'Authorization: add role checks to the API.', 'Basic support for exports.',
    'The bearer token is stored in the keychain.', 'Bypass the cache with --bypass-cache now.', 'grep -H pattern file.txt',
    'docker run -p 8080:80 app', 'ssh -p 22 host', 'mysql -P 3306 -h db', 'sort -k 2 list.txt', 'Use the compass icon.',
  ]) assert.equal(redactCredentials(sample), sample)
})

test('redaction stays fast on long hostile command lines', () => {
  const hostile = ['curl ' + '-H "a'.repeat(4000), 'mysql ' + ' -x'.repeat(6000), 'user a, '.repeat(3000), '"'.repeat(20000),
    'ldapsearch ' + "'a'".repeat(6000), 'Authorization: ' + 'a '.repeat(9000), 'htpasswd' + ' -b'.repeat(6000),
    ',\\ '.repeat(7000), '\\ a'.repeat(7000)]
  for (const text of hostile) {
    const started = performance.now()
    redactCredentials(text)
    assert.ok(performance.now() - started < 500, text.slice(0, 20))
  }
})

test('model usage stays readable while token disclosures stay masked', () => {
  for (const sample of ['token usage: 1200 tokens', 'Token usage was reduced from 20 to 10', 'token count is 512', 'token budget: 40k',
    'input tokens: 1200', 'output tokens: 30', 'max_tokens: 4096', 'MAX_TOKENS=4096', 'MAX_TOKENS: 40k,', 'tokens: input and output', 'session tokens: 1200', 'The token limit was reached.', 'Token totals: 1200 in, 30 out.',
  ]) assert.equal(redactCredentials(sample), sample)
  for (const sample of ['token: CANARY', 'API token is CANARY', 'The token is CANARY', 'access token: CANARY', 'GH_TOKEN=CANARY', 'API_TOKENS: CANARY', 'api_tokens=CANARY', 'NPM_TOKENS="CANARY"', 'tokens: CANARY', 'access tokens: CANARY']) {
    assert.doesNotMatch(redactCredentials(sample), /CANARY/, sample)
  }
})

test('Windows account commands mask the password argument', () => {
  for (const sample of ['net user admin CANARY /add', 'net user admin "two CANARY" /add', 'net.exe user svc CANARY', 'net use \\\\host\\share CANARY /user:admin']) {
    const masked = redactCredentials('Ran. ' + sample + ' Done.')
    assert.doesNotMatch(masked, /CANARY/, sample)
    assert.match(masked, /^Ran\..*Done\.$/, sample)
  }
  for (const sample of ['net user admin /delete', 'net user admin * /add', 'net user']) assert.equal(redactCredentials(sample), sample)
})
