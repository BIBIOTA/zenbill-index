import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { merchantGroupKeys, rewardInvalidators, rewardProgressKeys } from '../useRewardPlans'
import { merchantInvalidators } from '../useMerchants'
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

const exclusions = { bank_ids: ['b1'], card_networks: [], wallets: [] }
const recommendation = rewardProgressKeys.recommendation({ merchantId: 'm1' })

describe('card exclusions invalidation', () => {
  it('creating a merchant with card exclusions refreshes recommendations', async () => {
    const own = [['merchants'], recommendation]
    seed(own)
    merchantInvalidators.created(qc, { card_exclusions: exclusions })
    await settle()
    expectInvalidated(own, [])
  })

  it('creating a merchant without card exclusions or accepted wallets leaves recommendations', async () => {
    seed([['merchants'], recommendation])
    merchantInvalidators.created(qc, {})
    await settle()
    expectInvalidated([['merchants']], [recommendation])
  })

  it('editing a merchant\'s card exclusions (incl. clearing to null) refreshes recommendations', async () => {
    for (const card_exclusions of [exclusions, null]) {
      qc = new QueryClient()
      spy = vi.spyOn(qc, 'invalidateQueries')
      seed([['merchants'], recommendation])
      merchantInvalidators.updated(qc, { card_exclusions })
      await settle()
      expectInvalidated([['merchants'], recommendation], [])
    }
  })

  it('group writes refresh merchants, groups and recommendations', async () => {
    const own = [['merchants'], merchantGroupKeys.list, recommendation]
    seed(own)
    rewardInvalidators.merchantGroups(qc)
    await settle()
    expectInvalidated(own, [])
  })

  it('account writes (card network) refresh recommendations via the accounts prefix', async () => {
    seed([['accounts'], recommendation])
    await qc.invalidateQueries({ queryKey: ['accounts'] })
    expectInvalidated([['accounts'], recommendation], [])
  })
})

describe('card exclusions exports', () => {
  it('are exported from the package entrypoint', () => {
    for (const name of [
      'isCardNetwork',
      'cardNetworkLabel',
      'cardNetworkForInput',
      'walletKind',
      'walletKindLabel',
      'formatHiddenCardNote',
      'emptyCardExclusions',
      'isCardExclusionsEmpty',
      'resolveCardExclusions',
      'formatCardExclusionsSummary',
      'formatCardExclusionsStatus',
      'splitBanksByUsage',
      'validateCardExclusions',
      'cardExclusionsForInput',
    ] as const) {
      expect(typeof (shared as Record<string, unknown>)[name], name).toBe('function')
    }
    expect(shared.CARD_NETWORKS).toEqual(['visa', 'mastercard', 'jcb', 'amex', 'unionpay'])
    expect(shared.WALLET_KINDS).toEqual(['contactless', 'scan'])
  })
})
