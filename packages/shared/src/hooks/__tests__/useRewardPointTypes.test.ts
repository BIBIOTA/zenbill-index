import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import {
  merchantGroupKeys,
  pointTypeKeys,
  rewardInvalidators,
  rewardPlanKeys,
  rewardProgressKeys,
  walletRewardProgressPath,
} from '../useRewardPlans'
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

describe('point type & wallet progress keys', () => {
  it('point types live under ["reward-point-types"]', () => {
    expect(pointTypeKeys.all).toEqual(['reward-point-types'])
    expect(pointTypeKeys.list).toEqual(['reward-point-types', 'list'])
  })

  it('wallet progress nests under reward-progress so transaction writes refresh it', async () => {
    const key = rewardProgressKeys.wallet('w1', 0)
    expect(key).toEqual(['accounts', 'reward-progress', 'wallet', 'w1', 0])
    seed([key])
    await qc.invalidateQueries({ queryKey: ['accounts'] })
    expect(qc.getQueryState(key)?.isInvalidated).toBe(true)
  })

  it('wallet progress path', () => {
    expect(walletRewardProgressPath('w1')).toBe('/wallets/w1/reward-progress?offset=0')
    expect(walletRewardProgressPath('w1', -1)).toBe('/wallets/w1/reward-progress?offset=-1')
  })
})

describe('rewardInvalidators.pointTypes', () => {
  it('refreshes point types, plans and every progress query (recommendations re-rank)', async () => {
    const own = [
      pointTypeKeys.list,
      rewardPlanKeys.list,
      rewardProgressKeys.recommendation({ merchantId: 'm1' }),
      rewardProgressKeys.wallet('w1', 0),
      rewardProgressKeys.overview,
    ]
    const untouched = [['accounts'], ['merchants'], ['transactions']]
    seed([...own, ...untouched])
    rewardInvalidators.pointTypes(qc)
    await settle()
    expectInvalidated(own, untouched)
  })

  it('plan writes also refresh wallet progress', async () => {
    const own = [rewardProgressKeys.wallet('w1', 0), rewardProgressKeys.recommendation({ q: 'x' })]
    seed(own)
    rewardInvalidators.plans(qc)
    await settle()
    expectInvalidated(own, [])
  })
})

describe('accepted wallets invalidation', () => {
  it('editing a merchant\'s accepted wallets refreshes merchants and recommendations', async () => {
    const own = [['merchants'], rewardProgressKeys.recommendation({ merchantId: 'm1' })]
    seed(own)
    merchantInvalidators.updated(qc, { accepted_wallet_ids: ['w1'] })
    await settle()
    expectInvalidated(own, [])
  })

  it('creating a merchant with accepted wallets refreshes recommendations', async () => {
    const own = [['merchants'], rewardProgressKeys.recommendation({ q: 'x' })]
    seed(own)
    merchantInvalidators.created(qc, { accepted_wallet_ids: [] })
    await settle()
    expectInvalidated(own, [])
  })

  it('group writes (incl. accepted wallets) refresh merchants, groups and recommendations', async () => {
    const own = [['merchants'], merchantGroupKeys.list, rewardProgressKeys.recommendation({ q: 'x' })]
    seed(own)
    rewardInvalidators.merchantGroups(qc)
    await settle()
    expectInvalidated(own, [])
  })
})

describe('wallet reward exports', () => {
  it('are exported from the package entrypoint', () => {
    for (const name of [
      'useRewardPointTypes',
      'useCreateRewardPointType',
      'useUpdateRewardPointType',
      'useDeleteRewardPointType',
      'useWalletRewardProgress',
      'formatRecommendationPlanValue',
      'formatRecommendationPlanDetail',
      'isWalletRewardPlan',
      'rewardPlanOwnerType',
      'rewardPlanDesignationMode',
      'formatRewardPlanOwnerSummary',
      'designationModeApplies',
      'formatDesignationMode',
      'planDesignationText',
      'formatHiddenWalletNote',
      'resolveAcceptedWallets',
      'formatAcceptedWalletsStatus',
      'formatPointTypeValue',
    ] as const) {
      expect(typeof (shared as Record<string, unknown>)[name], name).toBe('function')
    }
    expect(shared.WALLET_REWARD_LABEL).toBe('支付回饋')
  })
})
