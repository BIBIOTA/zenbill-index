import { describe, expect, it } from 'vitest'
import {
  consumptionMonthRange,
  consumptionShares,
  formatMonthKeyLabel,
  shiftMonthKey,
} from '../sharedLedgerConsumption'
// Reused from transactionListFilters (already exported from the package index).
import { currentMonthKey } from '../../index'
import type { SharedLedgerConsumption } from '../../types'

function data(owner: number, partner: number): SharedLedgerConsumption {
  return {
    month: '2026-12',
    owner_amount: owner,
    partner_amount: partner,
    total_amount: owner + partner,
    expense_count: 3,
    first_month: '2025-03',
  }
}

describe('currentMonthKey', () => {
  it('uses the local year and month, zero-padded', () => {
    expect(currentMonthKey(new Date(2026, 11, 20))).toBe('2026-12')
    expect(currentMonthKey(new Date(2026, 0, 5))).toBe('2026-01')
  })

  it('does not shift to UTC near month boundaries', () => {
    // Local midnight on Jan 1 / late on Dec 31: toISOString would cross months in non-UTC zones.
    expect(currentMonthKey(new Date(2027, 0, 1, 0, 0, 0))).toBe('2027-01')
    expect(currentMonthKey(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12')
  })
})

describe('shiftMonthKey', () => {
  it('moves within a year', () => {
    expect(shiftMonthKey('2026-05', 1)).toBe('2026-06')
    expect(shiftMonthKey('2026-05', -1)).toBe('2026-04')
    expect(shiftMonthKey('2026-05', 0)).toBe('2026-05')
  })

  it('crosses year boundaries both ways', () => {
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12')
    expect(shiftMonthKey('2025-12', 1)).toBe('2026-01')
    expect(shiftMonthKey('2026-03', -15)).toBe('2024-12')
    expect(shiftMonthKey('2026-11', 14)).toBe('2028-01')
  })
})

describe('formatMonthKeyLabel', () => {
  it('formats as "YYYY 年 M 月" without zero padding', () => {
    expect(formatMonthKeyLabel('2026-12')).toBe('2026 年 12 月')
    expect(formatMonthKeyLabel('2025-03')).toBe('2025 年 3 月')
  })
})

describe('consumptionMonthRange', () => {
  const today = new Date(2026, 11, 20)

  it('spans first_month to the current month', () => {
    expect(consumptionMonthRange('2025-03', today)).toEqual({ min: '2025-03', max: '2026-12' })
  })

  it('falls back to the current month when first_month is null', () => {
    expect(consumptionMonthRange(null, today)).toEqual({ min: '2026-12', max: '2026-12' })
  })

  it('falls back to the current month when first_month is in the future', () => {
    expect(consumptionMonthRange('2027-02', today)).toEqual({ min: '2026-12', max: '2026-12' })
  })

  it('keeps first_month equal to the current month', () => {
    expect(consumptionMonthRange('2026-12', today)).toEqual({ min: '2026-12', max: '2026-12' })
  })
})

describe('consumptionShares', () => {
  it('maps owner/partner to mine/theirs for the owner', () => {
    expect(consumptionShares(data(300, 100), true)).toEqual({
      mine: 300, theirs: 100, total: 400, minePct: 75, theirsPct: 25,
    })
  })

  it('maps owner/partner to mine/theirs for the partner', () => {
    expect(consumptionShares(data(300, 100), false)).toEqual({
      mine: 100, theirs: 300, total: 400, minePct: 25, theirsPct: 75,
    })
  })

  it('makes the percentages add up to 100 for 1:2', () => {
    const owner = consumptionShares(data(100, 200), true)
    expect(owner.minePct).toBe(33)
    expect(owner.theirsPct).toBe(67)
    const partner = consumptionShares(data(100, 200), false)
    expect(partner.minePct).toBe(67)
    expect(partner.theirsPct).toBe(33)
    expect(owner.minePct + owner.theirsPct).toBe(100)
    expect(partner.minePct + partner.theirsPct).toBe(100)
  })

  it('uses total_amount from the API as the total', () => {
    const d = { ...data(0.1, 0.2), total_amount: 0.3 }
    expect(consumptionShares(d, true).total).toBe(0.3)
  })

  it('returns null percentages when the total is 0', () => {
    expect(consumptionShares(data(0, 0), true)).toEqual({
      mine: 0, theirs: 0, total: 0, minePct: null, theirsPct: null,
    })
  })
})
