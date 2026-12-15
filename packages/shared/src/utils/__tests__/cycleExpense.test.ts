import { describe, expect, it } from 'vitest'
import { computeCycleNetAmountDue } from '../cycleExpense'

describe('computeCycleNetAmountDue', () => {
  it('EXPENSE increases the net amount due', () => {
    const total = computeCycleNetAmountDue([{ type: 'EXPENSE', amount: 300 }])
    expect(total).toBe(300)
  })

  it('INCOME decreases the net amount due', () => {
    const total = computeCycleNetAmountDue([{ type: 'INCOME', amount: 100 }])
    expect(total).toBe(-100)
  })

  it('TRANSFER contributes nothing, whether a payment out or a payment received', () => {
    const total = computeCycleNetAmountDue([
      { type: 'TRANSFER', amount: 200 },
      { type: 'TRANSFER', amount: 5886 },
    ])
    expect(total).toBeCloseTo(0)
  })

  it('mixes EXPENSE and an incoming payment, matching the production reconciliation case', () => {
    // Credit card A, 6/16-7/15 bill: 27933 in EXPENSE; the 5886 mid-cycle
    // payment settles a previous cycle's balance and must not reduce this.
    const transactions = [
      { type: 'EXPENSE', amount: 786 },
      { type: 'EXPENSE', amount: 27147 },
      { type: 'TRANSFER', amount: 5886 },
    ]
    expect(computeCycleNetAmountDue(transactions)).toBe(27933)
  })

  it('credit card cashback (recorded as INCOME) reduces the net amount due, aligning with the bill', () => {
    const transactions = [
      { type: 'EXPENSE', amount: 27933 },
      { type: 'INCOME', amount: 264 },
      { type: 'TRANSFER', amount: 5886 },
    ]
    // 27933 (spend) - 264 (cashback) = 27669; the payment received is excluded.
    expect(computeCycleNetAmountDue(transactions)).toBe(27669)
  })
})
