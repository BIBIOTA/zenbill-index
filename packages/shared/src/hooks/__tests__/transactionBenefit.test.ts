import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { benefitSetKeys, rewardInvalidators, rewardPlanKeys, rewardProgressKeys } from '../useRewardPlans'
import { transactionInvalidators } from '../useTransactions'
import { monthBenefitPath } from '../useBenefitSets'
import * as shared from '../../index'

let qc: QueryClient
let spy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  qc = new QueryClient()
  spy = vi.spyOn(qc, 'invalidateQueries')
})

const seed = (keys: readonly (readonly unknown[])[]) => {
  for (const k of keys) qc.setQueryData(k, { seeded: true })
}
const settle = () => Promise.all(spy.mock.results.map((r) => r.value))
const expectInvalidated = (own: readonly (readonly unknown[])[], untouched: readonly (readonly unknown[])[]) => {
  for (const k of own) expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(true)
  for (const k of untouched) expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(false)
}

const progress = [
  rewardProgressKeys.overview,
  rewardProgressKeys.plan('p1', 0),
  rewardProgressKeys.account('a1', -1),
  rewardProgressKeys.summary('a1', { period: 'current' }),
]

describe('month benefit keys and path', () => {
  it('lives under the benefit set prefix so switch writes refresh it', () => {
    expect(benefitSetKeys.monthBenefit('s1', '2026-12')).toEqual([
      'reward-benefit-sets',
      'month-benefit',
      's1',
      '2026-12',
    ])
    expect(benefitSetKeys.monthBenefitAll).toEqual(['reward-benefit-sets', 'month-benefit'])
  })
  it('builds the GET/PUT path', () => {
    expect(monthBenefitPath('s1')).toBe('/reward-benefit-sets/s1/month-benefit')
    expect(monthBenefitPath('s1', '2026-12')).toBe('/reward-benefit-sets/s1/month-benefit?month=2026-12')
  })
})

describe('rewardInvalidators.monthBenefit', () => {
  it('month benefit change recalculates progress, summary, benefit sets, month benefit and transaction detail', async () => {
    const own = [
      ...progress,
      rewardPlanKeys.list,
      benefitSetKeys.list,
      benefitSetKeys.switches('s1'),
      benefitSetKeys.account('a1'),
      benefitSetKeys.monthBenefit('s1', '2026-12'),
      ['transactions', 'tx1'],
    ]
    const untouched = [['merchants'], ['invoices']]
    seed([...own, ...untouched])
    rewardInvalidators.monthBenefit(qc)
    await settle()
    expectInvalidated(own, untouched)
  })
})

describe('rewardInvalidators.benefitSetUpdated', () => {
  it('also refreshes transactions and merchants whose benefits were cleared', async () => {
    const own = [benefitSetKeys.list, ...progress, ['transactions', 'tx1'], ['merchants']]
    seed(own)
    rewardInvalidators.benefitSetUpdated(qc)
    await settle()
    expectInvalidated(own, [])
  })
})

describe('transactionInvalidators', () => {
  it('any write refreshes transactions, accounts (progress, summary) and month benefit counts', async () => {
    const own = [
      ['transactions', 'tx1'],
      ['transactions', 'infinite', {}],
      ['accounts'],
      ...progress,
      benefitSetKeys.monthBenefit('s1', '2026-12'),
    ]
    const untouched = [benefitSetKeys.list, benefitSetKeys.switches('s1'), ['merchants']]
    seed([...own, ...untouched])
    transactionInvalidators.written(qc, { note: 'x' })
    await settle()
    expectInvalidated(own, untouched)
  })

  it('a write carrying benefit_id (including null) also refreshes benefit sets', async () => {
    for (const benefit_id of ['b1', null]) {
      qc = new QueryClient()
      spy = vi.spyOn(qc, 'invalidateQueries')
      const own = [['transactions', 'tx1'], ...progress, benefitSetKeys.list, benefitSetKeys.switches('s1')]
      seed(own)
      transactionInvalidators.written(qc, { benefit_id })
      await settle()
      expectInvalidated(own, [])
    }
  })
})

describe('package exports', () => {
  it('exposes the transaction benefit hooks and helpers', () => {
    for (const name of [
      'useMonthBenefit',
      'useSetMonthBenefit',
      'monthBenefitPath',
      'transactionInvalidators',
      'benefitFieldFor',
      'isBenefitAllowedFor',
      'merchantDefaultsFor',
      'benefitDraftReducer',
      'initialBenefitDraft',
      'resolveTransactionBenefit',
      'resolveMerchantDefaultBenefit',
      'benefitMonthOf',
      'formatSwitchBenefitPlaceholder',
      'formatTransactionBenefit',
      'formatMonthBenefitConfirm',
      'formatBenefitClearPreview',
      'formatBenefitInUseByTransactions',
      'getConflictTransactionCount',
      'MONTH_BENEFIT_SAVE_FAILED',
      'TRANSACTION_BENEFIT_SOURCE_LABELS',
    ]) {
      expect(shared, name).toHaveProperty(name)
    }
  })
})
