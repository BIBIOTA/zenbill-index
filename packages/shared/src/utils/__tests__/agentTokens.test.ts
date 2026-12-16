import { describe, expect, it } from 'vitest'
import { agentTokenView, sortAgentTokens } from '../agentTokens'
import type { AgentToken } from '../../types/index'

function token(over: Partial<AgentToken> = {}): AgentToken {
  return {
    id: 't1',
    name: 'Claude Code',
    kind: 'oauth',
    scopes: ['shared_ledger:read', 'transaction:write'],
    client_name: 'Claude Code',
    redirect_host: '127.0.0.1',
    created_at: '2026-12-01T02:00:00Z',
    last_used_at: '2026-12-15T04:30:00Z',
    expires_at: null,
    revoked_at: null,
    ...over,
  }
}

describe('agentTokenView', () => {
  it('an oauth token shows kind, scope labels, client and redirect host', () => {
    const v = agentTokenView(token())
    expect(v.kindLabel).toBe('OAuth 授權')
    expect(v.scopeLabels).toEqual(['查看共同帳本', '新增支出'])
    expect(v.origin).toBe('Claude Code · 127.0.0.1')
    expect(v.createdLabel).toBe('2026-12-01 10:00')
    expect(v.lastUsedLabel).toBe('2026-12-15 12:30')
    expect(v.expiresLabel).toBeNull()
    expect(v.revoked).toBe(false)
  })

  it('a static token has no origin; never-used and unknown scopes read plainly', () => {
    const v = agentTokenView(token({ kind: 'static', client_name: null, redirect_host: null, last_used_at: null, scopes: ['mystery:do'], expires_at: '2027-01-01T00:00:00Z' }))
    expect(v.kindLabel).toBe('手動簽發')
    expect(v.origin).toBeNull()
    expect(v.lastUsedLabel).toBe('從未使用')
    expect(v.scopeLabels).toEqual(['mystery:do'])
    expect(v.expiresLabel).toBe('2027-01-01 08:00')
  })
})

describe('sortAgentTokens', () => {
  it('revoked tokens are marked and sorted after active ones', () => {
    const list = sortAgentTokens([
      token({ id: 'old-revoked', revoked_at: '2026-12-10T00:00:00Z', created_at: '2026-12-09T00:00:00Z' }),
      token({ id: 'older', created_at: '2026-11-01T00:00:00Z' }),
      token({ id: 'newer', created_at: '2026-12-10T00:00:00Z' }),
    ])
    expect(list.map((t) => t.id)).toEqual(['newer', 'older', 'old-revoked'])
    expect(agentTokenView(list[2]).revoked).toBe(true)
    expect(agentTokenView(list[2]).revokedLabel).toBe('2026-12-10 08:00')
  })
})
