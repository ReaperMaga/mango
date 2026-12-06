/**
 * The Unity Editor an environment installs: values checked as the backend does, and the version a
 * project or a pasted link gives. Plain Node, no dependencies:
 *
 *   node --test tests/unity.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseUnityBuild, projectUnityBuild, UNITY_MODULES, validUnityChangeset, validUnityModule, validUnityVersion } from '../app/utils/unity.ts'

test('versions and changesets are what the backend takes', () => {
  for (const ok of ['6000.0.23f1', '2022.3.50f1', '6000.3.0b4', '2021.3.45p2', '6000.1.0a10', '2019.4.40f1']) {
    assert.ok(validUnityVersion(ok), ok)
  }
  for (const bad of ['', '6000', '6000.0.23', '6000.0.23x1', 'v6000.0.23f1', '600.0.23f1', '6000.0.23f1;id', '6000.0.23f1 ', '6000.0.23f1234', '6000.0.23ff1']) {
    assert.ok(!validUnityVersion(bad), bad)
  }
  assert.ok(validUnityChangeset('1c4764c07fb4'))
  for (const bad of ['', '1c4764c07fb', '1c4764c07fb4a', '1C4764C07FB4', '1c4764c07fbg', '$(id)abcdefg']) {
    assert.ok(!validUnityChangeset(bad), bad)
  }
  for (const m of UNITY_MODULES) assert.ok(validUnityModule(m), m)
  for (const bad of ['', 'android;id', '--cm', 'Android', 'linux']) assert.ok(!validUnityModule(bad), bad)
})

test('a pasted version, with its revision or as a Hub link', () => {
  assert.deepEqual(parseUnityBuild('6000.0.23f1'), { version: '6000.0.23f1', changeset: null })
  assert.deepEqual(parseUnityBuild(' 6000.0.23f1 (1c4764c07fb4) '), { version: '6000.0.23f1', changeset: '1c4764c07fb4' })
  assert.deepEqual(parseUnityBuild('6000.0.23f1 (1C4764C07FB4)'), { version: '6000.0.23f1', changeset: '1c4764c07fb4' })
  assert.deepEqual(parseUnityBuild('unityhub://2022.3.50f1/c3db7f8bf9b1'), { version: '2022.3.50f1', changeset: 'c3db7f8bf9b1' })
  for (const bad of ['', 'latest', 'unityhub://6000.0.23f1/xyz', 'unityhub://6000.0.23f1; reboot/1c4764c07fb4', '6000.0.23f1 (1c4764c07fb)']) {
    assert.equal(parseUnityBuild(bad), null, bad)
  }
})

test('the version a project was saved with', () => {
  const text = 'm_EditorVersion: 6000.0.77f1\nm_EditorVersionWithRevision: 6000.0.77f1 (88f89d0d8b31)\n'
  assert.deepEqual(projectUnityBuild(text), { version: '6000.0.77f1', changeset: '88f89d0d8b31' })
  assert.deepEqual(projectUnityBuild(text.replace(/\n/g, '\r\n')), { version: '6000.0.77f1', changeset: '88f89d0d8b31' })
  // Older files have the version alone.
  assert.deepEqual(projectUnityBuild('m_EditorVersion: 2019.4.40f1\n'), { version: '2019.4.40f1', changeset: null })
  assert.equal(projectUnityBuild('m_EditorVersion: something else\n'), null)
  assert.equal(projectUnityBuild(''), null)
})
