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
  ]) assert.equal(redactCredentials(sample), sample)
})

test('unterminated quoted input and incomplete command lines stay bounded', () => {
  const long = 'a'.repeat(25000)
  assert.equal(redactCredentials(long).length, 20000)
  assert.doesNotMatch(redactCredentials('curl -u "account":"two words CANARY\n' + long), /CANARY|two words/)
})
