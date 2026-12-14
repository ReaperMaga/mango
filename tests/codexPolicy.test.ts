import test from 'node:test'
import assert from 'node:assert/strict'
import { policyArgs } from '../app/agents/codex.ts'

test('codex policy: passed to the process as -c flags', () => {
  assert.deepEqual(policyArgs({ approvalPolicy: 'on-request', sandbox: 'workspace-write' }), [
    '-c', 'approval_policy="on-request"',
    '-c', 'sandbox_mode="workspace-write"',
  ])
})
