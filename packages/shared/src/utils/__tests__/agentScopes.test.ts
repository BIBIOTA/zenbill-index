import { describe, expect, it } from 'vitest'
import {
  AGENT_SCOPE_CATALOGUE,
  AGENT_TOKEN_KIND_LABELS,
  defaultAgentScopes,
  describeAgentScope,
  formatAgentBadge,
  formatAgentTokenKind,
  formatStatementSourceBadge,
  isAgentScopePreselected,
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
const RECONCILE: KnownAgentScope[] = ['transaction:read', 'statement:read', 'transaction:reconcile', 'statement:write']
const STOCK: KnownAgentScope[] = ['stock:write', 'stock:delete']
const PHASE2: KnownAgentScope[] = ['invoice:read', 'tpass:read', 'stock:read']

describe('AGENT_SCOPE_CATALOGUE', () => {
  it('covers phase-1 and reconcile scopes as issued and the remaining phase-2 read scopes as not yet issued', () => {
    for (const s of [...PHASE1, ...RECONCILE, ...STOCK]) expect(AGENT_SCOPE_CATALOGUE[s].issued, s).toBe(true)
    for (const s of PHASE2) {
      expect(AGENT_SCOPE_CATALOGUE[s].issued, s).toBe(false)
      expect(AGENT_SCOPE_CATALOGUE[s].isWrite, s).toBe(false)
    }
    expect(Object.keys(AGENT_SCOPE_CATALOGUE).sort()).toEqual([...PHASE1, ...RECONCILE, ...STOCK, ...PHASE2].sort())
  })

  it('marks only transaction:reconcile, statement:write, stock:write and stock:delete as elevated (ADR 0007)', () => {
    const elevated = Object.entries(AGENT_SCOPE_CATALOGUE)
      .filter(([, e]) => e.elevated)
      .map(([s]) => s)
      .sort()
    expect(elevated).toEqual(['statement:write', 'stock:delete', 'stock:write', 'transaction:reconcile'])
  })

  it('stock:write reads as 買賣股票 and explains it moves holdings and cash balances', () => {
    const e = AGENT_SCOPE_CATALOGUE['stock:write']
    expect(e).toEqual({
      label: '買賣股票',
      description: '從你的銀行或現金帳戶扣款買股、賣股入帳，會改變持股和帳戶餘額。',
      isWrite: true,
      affectsBalance: true,
      issued: true,
      elevated: true,
    })
  })

  it('stock:delete reads as 刪除股票買賣紀錄 and explains holdings, average cost and cash are recalculated', () => {
    const e = AGENT_SCOPE_CATALOGUE['stock:delete']
    expect(e).toEqual({
      label: '刪除股票買賣紀錄',
      description: '刪除買賣紀錄時，會一併重算持股、均價，並把錢退回或扣回銀行帳戶。',
      isWrite: true,
      affectsBalance: true,
      issued: true,
      elevated: true,
    })
  })

  it('transaction:reconcile explains what it can touch and that cascading deletes are confirmed first', () => {
    const e = AGENT_SCOPE_CATALOGUE['transaction:reconcile']
    expect(e.label).toBe('改刪你記的交易')
    expect(e.isWrite).toBe(true)
    expect(e.affectsBalance).toBe(true)
    for (const word of ['手動', '發票', '回饋', '共同支出', '先問你']) expect(e.description, word).toContain(word)
  })

  it('statement:write explains it overrides the amount due and asks before replacing manual statements', () => {
    const e = AGENT_SCOPE_CATALOGUE['statement:write']
    expect(e.label).toBe('存／刪信用卡帳單')
    expect(e.isWrite).toBe(true)
    expect(e.affectsBalance).toBe(false)
    for (const word of ['應繳金額', '手動', '先問你']) expect(e.description, word).toContain(word)
  })

  it('statement:read keeps PDFs and passwords out of reach', () => {
    const e = AGENT_SCOPE_CATALOGUE['statement:read']
    expect(e.description).toContain('PDF')
    expect(e.description).toContain('密碼')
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
    expect(writes).toEqual([
      'merchant:write',
      'reward:mark',
      'reward:write',
      'shared_expense:write',
      'statement:write',
      'stock:delete',
      'stock:write',
      'transaction:reconcile',
      'transaction:write',
    ])
  })

  it('only transaction:write, transaction:reconcile, stock:write and stock:delete affect account balances', () => {
    const balance = Object.entries(AGENT_SCOPE_CATALOGUE)
      .filter(([, e]) => e.affectsBalance)
      .map(([s]) => s)
      .sort()
    expect(balance).toEqual(['stock:delete', 'stock:write', 'transaction:reconcile', 'transaction:write'])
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
    expect(info.elevated).toBe(false)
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
    expect(defaultAgentScopes()).toEqual(['shared_ledger:read', 'account:read', 'reward:read', 'transaction:read', 'statement:read'])
  })

  it('never includes elevated scopes', () => {
    for (const s of defaultAgentScopes()) expect(AGENT_SCOPE_CATALOGUE[s].elevated, s).toBe(false)
  })

  it('returns a fresh array each call', () => {
    const a = defaultAgentScopes()
    a.push('transaction:write')
    expect(defaultAgentScopes()).not.toContain('transaction:write')
  })
})

describe('isAgentScopePreselected', () => {
  it('pre-selects scopes the client asked for', () => {
    const requested = ['account:read', 'transaction:write']
    expect(isAgentScopePreselected('account:read', requested)).toBe(true)
    expect(isAgentScopePreselected('transaction:write', requested)).toBe(true)
    expect(isAgentScopePreselected('reward:read', requested)).toBe(false)
  })

  it('never pre-selects elevated scopes, even when the client asked for them', () => {
    const requested = ['transaction:reconcile', 'statement:write', 'stock:write', 'stock:delete', 'transaction:read']
    expect(isAgentScopePreselected('transaction:reconcile', requested)).toBe(false)
    expect(isAgentScopePreselected('stock:write', requested)).toBe(false)
    expect(isAgentScopePreselected('stock:delete', requested)).toBe(false)
    expect(isAgentScopePreselected('statement:write', requested)).toBe(false)
    expect(isAgentScopePreselected('transaction:read', requested)).toBe(true)
  })

  it('falls back to defaultAgentScopes when the client asked for nothing', () => {
    for (const requested of [undefined, null, [], ['', '  ']]) {
      expect(isAgentScopePreselected('account:read', requested)).toBe(true)
      expect(isAgentScopePreselected('statement:read', requested)).toBe(true)
      expect(isAgentScopePreselected('transaction:write', requested)).toBe(false)
      expect(isAgentScopePreselected('transaction:reconcile', requested)).toBe(false)
    }
  })

  it('does not pre-select unknown or not-yet-issued scopes', () => {
    const requested = ['mystery:thing', 'invoice:read', 'toString']
    expect(isAgentScopePreselected('mystery:thing', requested)).toBe(false)
    expect(isAgentScopePreselected('invoice:read', requested)).toBe(false)
    expect(isAgentScopePreselected('toString', requested)).toBe(false)
  })

  it('trims whitespace on both sides', () => {
    expect(isAgentScopePreselected(' account:read ', ['account:read  '])).toBe(true)
  })
})

describe('formatStatementSourceBadge', () => {
  it('shows the agent badge for agent-saved statements', () => {
    expect(formatStatementSourceBadge('agent')).toBe(formatAgentBadge(null))
    expect(formatStatementSourceBadge({ source: 'agent' })).toBe('agent')
  })

  it('shows nothing for manual or skill statements, or none at all', () => {
    expect(formatStatementSourceBadge('manual')).toBeNull()
    expect(formatStatementSourceBadge('skill')).toBeNull()
    expect(formatStatementSourceBadge({ source: 'manual' })).toBeNull()
    expect(formatStatementSourceBadge(null)).toBeNull()
    expect(formatStatementSourceBadge(undefined)).toBeNull()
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
      'isAgentScopePreselected',
      'formatStatementSourceBadge',
      'AGENT_MODIFIED_LABEL',
      'isAgentModifiedUserRecord',
    ]) {
      expect(shared, name).toHaveProperty(name)
    }
  })
})
