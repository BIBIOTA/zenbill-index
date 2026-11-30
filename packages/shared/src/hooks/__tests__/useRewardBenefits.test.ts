import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import {
  benefitSetKeys,
  merchantGroupKeys,
  rewardInvalidators,
  rewardPlanKeys,
  rewardProgressKeys,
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

/** 進度、總回饋率、刷卡建議、方案列表：任何會改變計入結果的寫入都要重算這些。 */
const recalculated = [
  rewardPlanKeys.list,
  rewardPlanKeys.detail('p1'),
  rewardProgressKeys.overview,
  rewardProgressKeys.plan('p1', 0),
  rewardProgressKeys.account('a1', -1),
  rewardProgressKeys.summary('a1', { period: 'current' }),
  rewardProgressKeys.recommendation({ merchantId: 'm1' }),
]

describe('benefit / group keys', () => {
  it('benefit set queries share one prefix, including the account lookup', () => {
    expect(benefitSetKeys.all).toEqual(['reward-benefit-sets'])
    expect(benefitSetKeys.list).toEqual(['reward-benefit-sets', 'list'])
    expect(benefitSetKeys.detail('s1')).toEqual(['reward-benefit-sets', 'detail', 's1'])
    expect(benefitSetKeys.switches('s1')).toEqual(['reward-benefit-sets', 'switches', 's1'])
    expect(benefitSetKeys.account('a1')).toEqual(['reward-benefit-sets', 'account', 'a1'])
  })
  it('merchant group queries share one prefix', () => {
    expect(merchantGroupKeys.all).toEqual(['merchant-groups'])
    expect(merchantGroupKeys.list).toEqual(['merchant-groups', 'list'])
    expect(merchantGroupKeys.detail('g1')).toEqual(['merchant-groups', 'detail', 'g1'])
  })
})

describe('rewardInvalidators (benefit sets, switches, groups)', () => {
  it('benefit set writes refresh benefit sets and recalculate everything', async () => {
    const own = [
      benefitSetKeys.list,
      benefitSetKeys.detail('s1'),
      benefitSetKeys.switches('s1'),
      benefitSetKeys.account('a1'),
      ...recalculated,
    ]
    const untouched = [['merchants'], ['transactions'], ['accounts', 'a1']]
    seed([...own, ...untouched])
    rewardInvalidators.benefitSets(qc)
    await settle()
    expectInvalidated(own, untouched)
  })

  it('switch writes refresh current benefit, switch list and recalculate everything', async () => {
    const own = [benefitSetKeys.switches('s1'), benefitSetKeys.account('a1'), benefitSetKeys.list, ...recalculated]
    const untouched = [merchantGroupKeys.list, ['merchants'], ['accounts', 'a1']]
    seed([...own, ...untouched])
    rewardInvalidators.benefitSwitches(qc)
    await settle()
    expectInvalidated(own, untouched)
  })

  it('group writes refresh groups, merchants (group_ids) and recalculate everything', async () => {
    const own = [merchantGroupKeys.list, merchantGroupKeys.detail('g1'), ['merchants'], ...recalculated]
    const untouched = [benefitSetKeys.list, ['transactions'], ['accounts', 'a1']]
    seed([...own, ...untouched])
    rewardInvalidators.merchantGroups(qc)
    await settle()
    expectInvalidated(own, untouched)
  })

  it('plan writes also refresh groups (their plan_ids) and recommendations', async () => {
    const own = [merchantGroupKeys.list, merchantGroupKeys.detail('g1'), ...recalculated]
    const untouched = [benefitSetKeys.list, ['merchants']]
    seed([...own, ...untouched])
    rewardInvalidators.plans(qc)
    await settle()
    expectInvalidated(own, untouched)
  })
})

describe('merchantInvalidators', () => {
  it('a plain merchant edit refreshes merchants and progress only', async () => {
    const own = [['merchants'], rewardProgressKeys.account('a1', 0), rewardProgressKeys.recommendation({ q: 'x' })]
    const untouched = [merchantGroupKeys.list, rewardPlanKeys.list]
    seed([...own, ...untouched])
    merchantInvalidators.updated(qc, { name: 'x' })
    await settle()
    expectInvalidated(own, untouched)
  })

  it('a merchant edit carrying group_ids also refreshes groups, plans and everything recalculated', async () => {
    const own = [['merchants'], merchantGroupKeys.list, ...recalculated]
    seed(own)
    merchantInvalidators.updated(qc, { group_ids: [] })
    await settle()
    expectInvalidated(own, [])
  })

  it('creating a merchant without groups refreshes only merchants', async () => {
    const untouched = [merchantGroupKeys.list, rewardProgressKeys.overview, rewardPlanKeys.list]
    seed([['merchants'], ...untouched])
    merchantInvalidators.created(qc, { name: 'x', group_ids: [] })
    await settle()
    expectInvalidated([['merchants']], untouched)
  })

  it('creating a merchant into groups recalculates (the groups now cover it)', async () => {
    const own = [['merchants'], merchantGroupKeys.list, ...recalculated]
    seed(own)
    merchantInvalidators.created(qc, { name: 'x', group_ids: ['g1'] })
    await settle()
    expectInvalidated(own, [])
  })

  it('deleting a merchant drops it from groups and plans', async () => {
    const own = [['merchants'], merchantGroupKeys.list, ...recalculated]
    seed(own)
    merchantInvalidators.deleted(qc)
    await settle()
    expectInvalidated(own, [])
  })
})

describe('package exports', () => {
  it('exposes benefit / group hooks and helpers from the entry point', () => {
    for (const name of [
      'useBenefitSets',
      'useBenefitSet',
      'useCreateBenefitSet',
      'useUpdateBenefitSet',
      'useDeleteBenefitSet',
      'useAccountBenefitSet',
      'useBenefitSwitches',
      'useCreateBenefitSwitch',
      'useDeleteBenefitSwitch',
      'useMerchantGroups',
      'useMerchantGroup',
      'useCreateMerchantGroup',
      'useUpdateMerchantGroup',
      'useDeleteMerchantGroup',
      'benefitSetKeys',
      'merchantGroupKeys',
      'merchantInvalidators',
      'formatComboBenefit',
      'benefitResolutionNote',
      'holidayCalendarNote',
      'formatBenefitSwitchRecorder',
      'formatDayCondition',
      'formatBenefitResolution',
      'currentBenefitName',
      'splitProgressByBenefit',
      'formatBenefitAlternativeReward',
      'getConflictPlanIds',
    ]) {
      expect(shared).toHaveProperty(name)
    }
  })
})
