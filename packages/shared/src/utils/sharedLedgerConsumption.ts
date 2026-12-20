import type { SharedLedgerConsumption } from '../types/index.ts'
import { currentMonthKey } from './transactionListFilters.ts'

/** A month as `YYYY-MM`, the format `/shared-ledgers/:id/consumption?month=` takes. */
export type MonthKey = string

function toMonthKey(year: number, monthIndex: number): MonthKey {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`
}

function parseMonthKey(key: MonthKey): { year: number; monthIndex: number } {
  const [y, m] = key.split('-')
  return { year: Number(y), monthIndex: Number(m) - 1 }
}

/** `shiftMonthKey('2026-01', -1)` → `'2025-12'`. */
export function shiftMonthKey(key: MonthKey, delta: number): MonthKey {
  const { year, monthIndex } = parseMonthKey(key)
  const total = year * 12 + monthIndex + delta
  return toMonthKey(Math.floor(total / 12), ((total % 12) + 12) % 12)
}

/** `'2026-03'` → `'2026 年 3 月'`. */
export function formatMonthKeyLabel(key: MonthKey): string {
  const { year, monthIndex } = parseMonthKey(key)
  return `${year} 年 ${monthIndex + 1} 月`
}

/**
 * Months the consumption card can page through: from the ledger's first
 * expense month up to the current month. With no expenses, or only
 * future-dated ones, both ends are the current month.
 */
export function consumptionMonthRange(firstMonth: MonthKey | null, today: Date): { min: MonthKey; max: MonthKey } {
  const max = currentMonthKey(today)
  // Zero-padded YYYY-MM compares correctly as a string.
  const min = firstMonth && firstMonth < max ? firstMonth : max
  return { min, max }
}

export interface ConsumptionShares {
  mine: number
  theirs: number
  total: number
  /** round(mine / total × 100); null when total is 0. */
  minePct: number | null
  /** 100 − minePct, so the two always add up to 100; null when total is 0. */
  theirsPct: number | null
}

/** Owner/partner amounts from the API, seen from the viewer as mine/theirs. */
export function consumptionShares(
  data: Pick<SharedLedgerConsumption, 'owner_amount' | 'partner_amount' | 'total_amount'>,
  viewerIsOwner: boolean,
): ConsumptionShares {
  const mine = viewerIsOwner ? data.owner_amount : data.partner_amount
  const theirs = viewerIsOwner ? data.partner_amount : data.owner_amount
  const total = data.total_amount
  if (total === 0) return { mine, theirs, total, minePct: null, theirsPct: null }
  const minePct = Math.round((mine / total) * 100)
  return { mine, theirs, total, minePct, theirsPct: 100 - minePct }
}
