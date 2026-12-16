import { describe, expect, it } from 'vitest'
import {
  AGENT_SCOPE_CATALOGUE,
  AGENT_TOKEN_KIND_LABELS,
  defaultAgentScopes,
  describeAgentScope,
  formatAgentBadge,
  formatAgentTokenKind,
  splitAgentScopes,
  type KnownAgentScope,
} from '../agentScopes'
import * as shared from '../../index'

const PHASE1: KnownAgentScope[] = [
  'shared_ledger:read',
  'shared_expense:write',
  'transaction:write',
  'account:read',
  'merchant:write',
  'reward:read',
  'reward:mark',
  'reward:write',
]
const PHASE2: KnownAgentScope[] = ['transaction:read', 'invoice:read', 'statement:read', 'tpass:read', 'stock:read']

describe('AGENT_SCOPE_CATALOGUE', () => {
  it('covers every phase-1 scope as issued and every phase-2 read scope as not yet issued', () => {
    for (const s of PHASE1) expect(AGENT_SCOPE_CATALOGUE[s].issued, s).toBe(true)
    for (const s of PHASE2) {
      expect(AGENT_SCOPE_CATALOGUE[s].issued, s).toBe(false)
      expect(AGENT_SCOPE_CATALOGUE[s].isWrite, s).toBe(false)
    }
    expect(Object.keys(AGENT_SCOPE_CATALOGUE).sort()).toEqual([...PHASE1, ...PHASE2].sort())
  })

  it('has a non-empty zh-TW label and description for every scope, all labels distinct', () => {
    const labels = new Set<string>()
    for (const [scope, entry] of Object.entries(AGENT_SCOPE_CATALOGUE)) {
      expect(entry.label.trim(), scope).not.toBe('')
      expect(entry.description.trim(), scope).not.toBe('')
      // Plain language: no raw scope identifier leaks into the copy.
      expect(entry.label, scope).not.toContain(':')
      labels.add(entry.label)
    }
    expect(labels.size).toBe(Object.keys(AGENT_SCOPE_CATALOGUE).length)
  })

  it('flags write scopes', () => {
    const writes = Object.entries(AGENT_SCOPE_CATALOGUE)
      .filter(([, e]) => e.isWrite)
      .map(([s]) => s)
      .sort()
    expect(writes).toEqual(['merchant:write', 'reward:mark', 'reward:write', 'shared_expense:write', 'transaction:write'])
  })

  it('only transaction:write affects account balances', () => {
    const balance = Object.entries(AGENT_SCOPE_CATALOGUE)
      .filter(([, e]) => e.affectsBalance)
      .map(([s]) => s)
    expect(balance).toEqual(['transaction:write'])
  })

  it('transaction:write reads as 新增支出 and explains balance + own-expense limits (ADR 0005)', () => {
    const e = AGENT_SCOPE_CATALOGUE['transaction:write']
    expect(e.label).toBe('新增支出')
    expect(e.description).toContain('餘額')
    expect(e.description).toContain('自己')
  })
})

describe('describeAgentScope', () => {
  it('returns the catalogue entry with the scope and known = true', () => {
    expect(describeAgentScope('account:read')).toEqual({
      scope: 'account:read',
      known: true,
      ...AGENT_SCOPE_CATALOGUE['account:read'],
    })
  })

  it('shows an unknown scope as its raw string and treats it as a write needing confirmation', () => {
    const info = describeAgentScope('admin:everything')
    expect(info.scope).toBe('admin:everything')
    expect(info.label).toBe('admin:everything')
    expect(info.known).toBe(false)
    expect(info.isWrite).toBe(true)
    expect(info.issued).toBe(false)
    expect(info.description).not.toBe('')
  })

  it('does not resolve inherited object keys as known scopes', () => {
    for (const s of ['toString', '__proto__', 'constructor']) {
      const info = describeAgentScope(s)
      expect(info.known, s).toBe(false)
      expect(info.label, s).toBe(s)
      expect(info.isWrite, s).toBe(true)
    }
  })
})

describe('splitAgentScopes', () => {
  it('splits into read and write groups, keeping request order', () => {
    const { read, write } = splitAgentScopes(['transaction:write', 'account:read', 'reward:mark', 'reward:read'])
    expect(read.map((s) => s.scope)).toEqual(['account:read', 'reward:read'])
    expect(write.map((s) => s.scope)).toEqual(['transaction:write', 'reward:mark'])
  })

  it('puts unknown scopes in the write group', () => {
    const { read, write } = splitAgentScopes(['shared_ledger:read', 'mystery:thing'])
    expect(read.map((s) => s.scope)).toEqual(['shared_ledger:read'])
    expect(write.map((s) => s.scope)).toEqual(['mystery:thing'])
    expect(write[0].label).toBe('mystery:thing')
  })

  it('drops duplicates and blank entries', () => {
    const { read, write } = splitAgentScopes(['account:read', '', '  ', 'account:read', 'merchant:write', 'merchant:write'])
    expect(read.map((s) => s.scope)).toEqual(['account:read'])
    expect(write.map((s) => s.scope)).toEqual(['merchant:write'])
  })

  it('returns empty groups for an empty list', () => {
    expect(splitAgentScopes([])).toEqual({ read: [], write: [] })
  })
})

describe('defaultAgentScopes', () => {
  it('pre-selects only issued read-only scopes', () => {
    expect(defaultAgentScopes()).toEqual(['shared_ledger:read', 'account:read', 'reward:read'])
  })

  it('returns a fresh array each call', () => {
    const a = defaultAgentScopes()
    a.push('transaction:write')
    expect(defaultAgentScopes()).not.toContain('transaction:write')
  })
})

describe('formatAgentBadge', () => {
  it('names the owner', () => {
    expect(formatAgentBadge('Momo')).toBe('Momo 的 agent')
    expect(formatAgentBadge('  Momo ')).toBe('Momo 的 agent')
  })

  it('falls back to agent without a nickname', () => {
    expect(formatAgentBadge(null)).toBe('agent')
    expect(formatAgentBadge(undefined)).toBe('agent')
    expect(formatAgentBadge('   ')).toBe('agent')
  })
})

describe('token kind labels', () => {
  it('labels static and oauth tokens', () => {
    expect(AGENT_TOKEN_KIND_LABELS).toEqual({ static: '手動簽發', oauth: 'OAuth 授權' })
    expect(formatAgentTokenKind('static')).toBe('手動簽發')
    expect(formatAgentTokenKind('oauth')).toBe('OAuth 授權')
  })

  it('shows an unknown kind as-is', () => {
    expect(formatAgentTokenKind('device')).toBe('device')
    expect(formatAgentTokenKind('toString')).toBe('toString')
  })
})

describe('package entry', () => {
  it('re-exports the agent scope module', () => {
    for (const name of [
      'AGENT_SCOPE_CATALOGUE',
      'AGENT_TOKEN_KIND_LABELS',
      'describeAgentScope',
      'splitAgentScopes',
      'defaultAgentScopes',
      'formatAgentBadge',
      'formatAgentTokenKind',
    ]) {
      expect(shared, name).toHaveProperty(name)
    }
  })
})
