import { describe, expect, it } from 'vitest'
import { isTransactableAccount, transactableAccounts } from '../useAccounts'
import type { AccountType } from '../../types/index'
import * as shared from '../../index'

const ALL_TYPES: AccountType[] = ['BANK', 'CREDIT', 'CASH', 'CRYPTO', 'STOCK']
const acc = (id: string, type: AccountType, archived_at?: string | null) => ({ id, type, archived_at })

describe('isTransactableAccount', () => {
  it.each(ALL_TYPES.map((t) => [t, t !== 'STOCK'] as const))('%s → %s', (type, expected) => {
    expect(isTransactableAccount({ type })).toBe(expected)
  })
})

describe('transactableAccounts', () => {
  it('drops stock and archived accounts, keeping order', () => {
    const list = [
      acc('bank', 'BANK'),
      acc('stock', 'STOCK'),
      acc('old', 'CASH', '2026-10-01T00:00:00Z'),
      acc('card', 'CREDIT', null),
    ]
    expect(transactableAccounts(list).map((a) => a.id)).toEqual(['bank', 'card'])
  })

  it('keepIds keeps an archived account but never a stock account', () => {
    const list = [acc('old', 'BANK', '2026-10-01T00:00:00Z'), acc('stock', 'STOCK')]
    expect(transactableAccounts(list, ['old', 'stock', null, undefined]).map((a) => a.id)).toEqual(['old'])
  })

  it('returns an empty array for empty input', () => {
    expect(transactableAccounts([])).toEqual([])
  })

  it('is exported from the package entry', () => {
    expect(shared).toHaveProperty('isTransactableAccount')
    expect(shared).toHaveProperty('transactableAccounts')
  })
})
