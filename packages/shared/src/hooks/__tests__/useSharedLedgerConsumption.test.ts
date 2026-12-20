import { describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import {
  invalidateAfterSharedExpenseUpdate,
  sharedLedgerConsumptionKey,
  sharedLedgerConsumptionPath,
} from '../useSharedLedgers'
import * as shared from '../../index'

describe('sharedLedgerConsumptionKey', () => {
  it('nests under ["shared-ledgers", id, "summary", "consumption"]', () => {
    expect(sharedLedgerConsumptionKey('L1', '2026-12')).toEqual([
      'shared-ledgers', 'L1', 'summary', 'consumption', '2026-12',
    ])
    expect(sharedLedgerConsumptionKey('L1', null)).toEqual([
      'shared-ledgers', 'L1', 'summary', 'consumption', 'all',
    ])
  })

  it('is refreshed by the existing ["shared-ledgers", id, "summary"] invalidation', async () => {
    const qc = new QueryClient()
    const keys = [sharedLedgerConsumptionKey('L1', '2026-12'), sharedLedgerConsumptionKey('L1', null)]
    const other = sharedLedgerConsumptionKey('L2', '2026-12')
    for (const k of [...keys, other]) qc.setQueryData(k, { data: null })
    await qc.invalidateQueries({ queryKey: ['shared-ledgers', 'L1', 'summary'] })
    for (const k of keys) expect(qc.getQueryState(k)?.isInvalidated).toBe(true)
    expect(qc.getQueryState(other)?.isInvalidated).toBe(false)
  })

  it('is refreshed by invalidateAfterSharedExpenseUpdate', async () => {
    const qc = new QueryClient()
    const key = sharedLedgerConsumptionKey('L1', '2026-11')
    qc.setQueryData(key, { data: null })
    await invalidateAfterSharedExpenseUpdate(qc, 'L1')
    expect(qc.getQueryState(key)?.isInvalidated).toBe(true)
  })
})

describe('sharedLedgerConsumptionPath', () => {
  it('omits month for the cumulative view', () => {
    expect(sharedLedgerConsumptionPath('L1', null)).toBe('/shared-ledgers/L1/consumption')
  })

  it('passes the month as a query param', () => {
    expect(sharedLedgerConsumptionPath('L1', '2026-12')).toBe('/shared-ledgers/L1/consumption?month=2026-12')
  })
})

describe('package index', () => {
  it('exports the consumption hook and helpers', () => {
    for (const name of [
      'useSharedLedgerConsumption',
      'sharedLedgerConsumptionKey',
      'sharedLedgerConsumptionPath',
      'currentMonthKey',
      'shiftMonthKey',
      'formatMonthKeyLabel',
      'consumptionMonthRange',
      'consumptionShares',
    ]) {
      expect(shared).toHaveProperty(name)
    }
  })
})
