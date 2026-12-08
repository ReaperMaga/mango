import { describe, expect, it } from 'vitest'
import type { AgentUsage } from '~/agents/types'
import { PLAN_USAGE_TTL_MS, freshUsage, planUsageKey, planUsageTarget } from './planUsage'

const usage: AgentUsage = { plan: 'Max', windows: [] }

describe('planUsageTarget', () => {
  it('names the environment and instance a chat\'s project is in', () => {
    expect(planUsageTarget('claude', 'env://h1/dev/home/agent/work/mango')).toEqual({ hostId: 'h1', instance: 'dev' })
    expect(planUsageTarget('codex', 'env://h1/dev/home/agent/work/mango')).toEqual({ hostId: 'h1', instance: 'dev' })
  })

  it('has nothing to read for a provider or a path outside an environment', () => {
    expect(planUsageTarget('deepseek', 'env://h1/dev/home/agent/work/mango')).toBeNull()
    expect(planUsageTarget('claude', '/home/agent/work/mango')).toBeNull()
    expect(planUsageTarget('claude', '')).toBeNull()
    expect(planUsageTarget('opencode', 'env://h1/dev/home/agent/work/mango')).toBeNull()
  })

  it('keys a reading by agent and place', () => {
    expect(planUsageKey('claude', { hostId: 'h1', instance: 'dev' })).not.toBe(planUsageKey('codex', { hostId: 'h1', instance: 'dev' }))
    expect(planUsageKey('claude', { hostId: 'h1', instance: 'dev' })).not.toBe(planUsageKey('claude', { hostId: 'h2', instance: 'dev' }))
  })
})

describe('freshUsage', () => {
  it('reuses a reading under a minute old, and no other', () => {
    expect(freshUsage({ at: 1000, usage }, 1000 + PLAN_USAGE_TTL_MS - 1)).toBe(usage)
    expect(freshUsage({ at: 1000, usage }, 1000 + PLAN_USAGE_TTL_MS)).toBeNull()
    expect(freshUsage(undefined, 5)).toBeNull()
  })
})
