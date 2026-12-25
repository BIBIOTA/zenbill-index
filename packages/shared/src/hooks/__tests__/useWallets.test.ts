import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { walletInvalidators, walletKeys } from '../useWallets'
import { merchantGroupKeys, rewardPlanKeys, rewardProgressKeys } from '../useRewardPlans'
import * as shared from '../../index'

describe('walletInvalidators', () => {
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

  it('create refreshes only the wallet list', async () => {
    const untouched = [['transactions'], ['accounts'], rewardPlanKeys.list, rewardProgressKeys.overview]
    seed([walletKeys.all, ...untouched])
    walletInvalidators.created(qc)
    await settle()
    expect(qc.getQueryState(walletKeys.all)?.isInvalidated).toBe(true)
    for (const k of untouched) expect(qc.getQueryState(k)?.isInvalidated).toBe(false)
  })

  it('rename/kind change/delete refreshes wallets, transactions, accounts, merchants, groups, plans, progress and recommendations', async () => {
    const own = [
      walletKeys.all,
      ['transactions', { page: 1 }],
      ['transactions', 'infinite', {}],
      ['accounts'],
      ['accounts', 'a1'],
      rewardPlanKeys.list,
      rewardPlanKeys.detail('p1'),
      rewardProgressKeys.overview,
      rewardProgressKeys.plan('p1', 0),
      rewardProgressKeys.account('a1', -1),
      rewardProgressKeys.summary('a1', { period: 'current' }),
      rewardProgressKeys.recommendation({ merchantId: 'm1' }),
      ['merchants'],
      merchantGroupKeys.list,
    ]
    const untouched = [['invoices']]
    seed([...own, ...untouched])
    walletInvalidators.changed(qc)
    await settle()
    for (const k of own) expect(qc.getQueryState(k)?.isInvalidated).toBe(true)
    for (const k of untouched) expect(qc.getQueryState(k)?.isInvalidated).toBe(false)
  })
})

describe('package exports', () => {
  it('exposes wallet hooks and helper from the entry point', () => {
    for (const name of [
      'useWallets',
      'useCreateWallet',
      'useUpdateWallet',
      'useDeleteWallet',
      'walletKeys',
      'walletInvalidators',
      'resolveWalletDefault',
    ]) {
      expect(shared).toHaveProperty(name)
    }
  })
})
