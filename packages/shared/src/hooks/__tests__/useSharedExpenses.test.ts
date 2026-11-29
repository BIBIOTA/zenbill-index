import { describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { sharedExpenseKeys, sharedExpensesPath } from '../useSharedLedgers'
import * as shared from '../../index'

describe('sharedExpenseKeys', () => {
  it('nests list and infinite keys under ["shared-ledgers", id, "expenses"]', () => {
    expect(sharedExpenseKeys.list('L1', 1, 20).slice(0, 3)).toEqual(['shared-ledgers', 'L1', 'expenses'])
    expect(sharedExpenseKeys.infinite('L1', { q: 'x' }, 20).slice(0, 3)).toEqual([
      'shared-ledgers', 'L1', 'expenses',
    ])
    expect(sharedExpenseKeys.filterOptions('L1')).toEqual(['shared-ledgers', 'L1', 'expense-filters'])
  })

  it('differs by filters, and normalizes empty filters to the unfiltered key', () => {
    const base = sharedExpenseKeys.list('L1', 1, 20)
    expect(sharedExpenseKeys.list('L1', 1, 20, {})).toEqual(base)
    expect(sharedExpenseKeys.list('L1', 1, 20, { q: '  ' })).toEqual(base)
    expect(sharedExpenseKeys.list('L1', 1, 20, { category: 'food' })).not.toEqual(base)
    expect(sharedExpenseKeys.infinite('L1', { payer: 'owner' }, 20)).not.toEqual(
      sharedExpenseKeys.infinite('L1', { payer: 'partner' }, 20),
    )
  })

  it('is refreshed by the existing ["shared-ledgers", id, "expenses"] invalidation', async () => {
    const qc = new QueryClient()
    const keys = [
      sharedExpenseKeys.list('L1', 1, 10),
      sharedExpenseKeys.list('L1', 2, 20, { category: 'food' }),
      sharedExpenseKeys.infinite('L1', { q: '拉麵' }, 20),
    ]
    const other = sharedExpenseKeys.list('L2', 1, 10)
    for (const k of [...keys, other]) qc.setQueryData(k, { data: [] })
    await qc.invalidateQueries({ queryKey: ['shared-ledgers', 'L1', 'expenses'] })
    for (const k of keys) expect(qc.getQueryState(k)?.isInvalidated).toBe(true)
    expect(qc.getQueryState(other)?.isInvalidated).toBe(false)
  })
})

describe('sharedExpensesPath', () => {
  it('keeps the unfiltered URL unchanged', () => {
    expect(sharedExpensesPath('L1', 1, 20)).toBe('/shared-ledgers/L1/expenses?page=1&page_size=20')
  })

  it('appends encoded filter params and drops empty ones', () => {
    expect(
      sharedExpensesPath('L1', 2, 20, { q: 'a&b', category: 'food', payer: 'partner', partner_payment_method: '' }),
    ).toBe('/shared-ledgers/L1/expenses?page=2&page_size=20&q=a%26b&category=food&payer=partner')
  })
})

describe('package index', () => {
  it('exports the new hooks and helpers', () => {
    for (const name of [
      'useSharedExpenses',
      'useInfiniteSharedExpenses',
      'useSharedExpenseFilterOptions',
      'sharedExpenseKeys',
      'SHARED_EXPENSE_CATEGORY_LABELS',
      'SHARED_EXPENSE_CATEGORY_OPTIONS',
      'hasActiveSharedExpenseFilters',
      'sharedExpenseFiltersToQuery',
      'parseSharedExpenseFilters',
    ]) {
      expect(shared).toHaveProperty(name)
    }
  })
})

describe('updateSharedExpense', () => {
  it('PUTs the payload to /shared-ledgers/:id/expenses/:eid', async () => {
    const calls: Array<[string, unknown]> = []
    shared.setApiClient({
      put: async (path: string, body: unknown) => {
        calls.push([path, body])
        return { code: 200, message: 'success', data: {} }
      },
    } as unknown as shared.ApiClient)
    const input: shared.UpdateSharedExpenseInput = {
      date: '2026-10-26', category: 'food', description: '拉麵', payer_name: 'A',
      paid_by_owner: true, total_amount: 1350, split_method: 'EQUAL', note: '',
    }
    await shared.updateSharedExpense('L1', 'E1', input)
    expect(calls).toEqual([['/shared-ledgers/L1/expenses/E1', input]])
  })
})

describe('invalidateAfterSharedExpenseUpdate', () => {
  it('refreshes this ledger\'s expenses, filters, summary, receivables, plus accounts and transactions', async () => {
    const qc = new QueryClient()
    const hit = [
      sharedExpenseKeys.list('L1', 1, 20),
      sharedExpenseKeys.infinite('L1', { q: 'x' }, 20),
      sharedExpenseKeys.filterOptions('L1'),
      ['shared-ledgers', 'L1', 'summary'],
      ['shared-ledgers', 'L1', 'receivables'],
      ['accounts'],
      ['accounts', 'A1'],
      ['transactions', {}],
      ['transactions', 'infinite', {}],
    ]
    const miss = [sharedExpenseKeys.list('L2', 1, 20), ['shared-ledgers', 'L2', 'summary'], ['invoices']]
    for (const k of [...hit, ...miss]) qc.setQueryData(k, {})
    await shared.invalidateAfterSharedExpenseUpdate(qc, 'L1')
    for (const k of hit) expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(true)
    for (const k of miss) expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(false)
  })

  it('is exported with the lock helpers from the package index', () => {
    for (const name of [
      'useUpdateSharedExpense',
      'updateSharedExpense',
      'getSharedExpenseLockedFields',
      'getLockedFieldsFromError',
      'SHARED_EXPENSE_EDITABLE_FIELDS',
      'SHARED_EXPENSE_LOCK_REASONS',
    ]) {
      expect(shared).toHaveProperty(name)
    }
  })
})

describe('getSharedExpense / useSharedExpense', () => {
  it('GETs /shared-ledgers/:id/expenses/:eid and unwraps data', async () => {
    const calls: string[] = []
    const expense = { id: 'E1', paid_by_owner: false } as shared.SharedExpense
    shared.setApiClient({
      get: async (path: string) => {
        calls.push(path)
        return { code: 200, message: 'success', data: expense }
      },
    } as unknown as shared.ApiClient)
    await expect(shared.getSharedExpense('L1', 'E1')).resolves.toBe(expense)
    expect(calls).toEqual(['/shared-ledgers/L1/expenses/E1'])
  })

  it('keys the detail under sharedExpenseKeys.all, so an update invalidates it', async () => {
    expect(sharedExpenseKeys.detail('L1', 'E1')).toEqual([...sharedExpenseKeys.all('L1'), 'detail', 'E1'])
    const qc = new QueryClient()
    const key = sharedExpenseKeys.detail('L1', 'E1')
    const other = sharedExpenseKeys.detail('L2', 'E1')
    qc.setQueryData(key, {})
    qc.setQueryData(other, {})
    await shared.invalidateAfterSharedExpenseUpdate(qc, 'L1')
    expect(qc.getQueryState(key)?.isInvalidated).toBe(true)
    expect(qc.getQueryState(other)?.isInvalidated).toBe(false)
  })

  it('is exported from the package index', () => {
    expect(shared).toHaveProperty('useSharedExpense')
    expect(shared).toHaveProperty('getSharedExpense')
  })
})
