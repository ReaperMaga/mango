import test from 'node:test'
import assert from 'node:assert/strict'
import { autoApproveMcp, codexPolicy, policyArgs } from '../app/agents/codex.ts'

test('codex policy: passed to the process as -c flags', () => {
  assert.deepEqual(policyArgs({ approvalPolicy: 'untrusted', sandbox: 'workspace-write' }), [
    '-c', 'approval_policy="on-request"',
    '-c', 'sandbox_mode="read-only"',
  ])
  assert.deepEqual(policyArgs({ approvalPolicy: 'on-request', sandbox: 'workspace-write' }), [
    '-c', 'approval_policy="on-request"',
    '-c', 'sandbox_mode="workspace-write"',
  ])
})

test('codex policy: full auto is unsandboxed like Claude Code', () => {
  assert.deepEqual(codexPolicy('auto'), { approvalPolicy: 'never', sandbox: 'danger-full-access' })
  assert.deepEqual(policyArgs(codexPolicy('auto')), [
    '-c', 'approval_policy="never"',
    '-c', 'sandbox_mode="danger-full-access"',
  ])
})

test('codex policy: full auto approves each MCP server\'s tools, odd names left out', () => {
  assert.deepEqual(autoApproveMcp(['UnityMCP', 'mango-browser', 'bad.name', 'a b']), {
    'mcp_servers.UnityMCP.default_tools_approval_mode': 'approve',
    'mcp_servers.mango-browser.default_tools_approval_mode': 'approve',
  })
})
