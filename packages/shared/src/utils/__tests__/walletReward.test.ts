import { describe, expect, it } from 'vitest'
import type { RecommendationPlan } from '../../types/index'
import {
  WALLET_REWARD_LABEL,
  designationModeApplies,
  formatAcceptedWalletsStatus,
  formatDesignationMode,
  formatHiddenWalletNote,
  formatPointTypeValue,
  formatRecommendationPlanDetail,
  formatRecommendationPlanValue,
  formatRewardPlanOwnerSummary,
  isWalletRewardPlan,
  planDesignationText,
  resolveAcceptedWallets,
  rewardPlanDesignationMode,
  rewardPlanOwnerType,
} from '../walletReward'

const plan = (over: Partial<RecommendationPlan> = {}): RecommendationPlan => ({
  plan_id: 'p1', name: '示意方案', rate: 0.01, unit_label: '元', currency: 'TWD', status: 'counted',
  reward: 10, remaining_spend: null, min_single_amount_note: null, needs_manual_mark: false, ...over,
})

const pointType = { id: 'pt1', name: '示意點數', value: 0.5, currency: 'TWD' }

describe('formatRecommendationPlanValue', () => {
  it('points always show the converted value', () => {
    expect(formatRecommendationPlanValue(plan({ unit_label: '點', reward: 40, reward_value: 20, point_type: pointType }), 'TWD'))
      .toBe('≈ NT$20')
    // 沒有點數種類（1 點 = 1 元）也照樣顯示
    expect(formatRecommendationPlanValue(plan({ unit_label: '點', reward: 40, reward_value: 40 }), 'TWD')).toBe('≈ NT$40')
  })
  it('money in the query currency needs no ≈', () => {
    expect(formatRecommendationPlanValue(plan({ reward: 10, reward_value: 10 }), 'TWD')).toBeNull()
  })
  it('money in another currency shows the converted value', () => {
    expect(formatRecommendationPlanValue(plan({ currency: 'TWD', reward: 30, reward_value: 140 }), 'JPY')).toBe('≈ ¥140')
  })
  it('null without a value or query currency (old responses too)', () => {
    expect(formatRecommendationPlanValue(plan({ unit_label: '點', reward: null, reward_value: null }), 'TWD')).toBeNull()
    expect(formatRecommendationPlanValue(plan({ unit_label: '點', reward: 40 }), 'TWD')).toBeNull()
    expect(formatRecommendationPlanValue(plan({ unit_label: '點', reward: 40, reward_value: 20 }), null)).toBeNull()
  })
})

describe('formatRecommendationPlanDetail', () => {
  it('「40 點（≈ NT$20）」', () => {
    expect(formatRecommendationPlanDetail(plan({ unit_label: '點', reward: 40, reward_value: 20, point_type: pointType }), 'TWD'))
      .toBe('40 點（≈ NT$20）')
  })
  it('falls back to the plain reward', () => {
    expect(formatRecommendationPlanDetail(plan({ reward: 10, reward_value: 10 }), 'TWD')).toBe('NT$10')
    expect(formatRecommendationPlanDetail(plan({ reward: null, rate: 0.03, unit_label: '點' }), null)).toBe('3.0%')
  })
  it('without an amount a point plan shows its converted rate「3.0%（≈ 1.5%）」', () => {
    expect(formatRecommendationPlanDetail(plan({ reward: null, rate: 0.03, unit_label: '點', value_rate: 0.015 }), null))
      .toBe('3.0%（≈ 1.5%）')
    expect(formatRecommendationPlanDetail(
      plan({ reward: null, rate: 0.03, unit_label: '點', status: 'capped', value_rate: 0.015 }), null,
    )).toBe('0.0%')
  })
})

describe('isWalletRewardPlan', () => {
  it('source or owner_type wallet', () => {
    expect(isWalletRewardPlan({ source: 'wallet' })).toBe(true)
    expect(isWalletRewardPlan({ owner_type: 'wallet' })).toBe(true)
    expect(isWalletRewardPlan({ source: 'card' })).toBe(false)
    expect(isWalletRewardPlan({ owner_type: 'account' })).toBe(false)
    expect(isWalletRewardPlan({})).toBe(false)
    expect(WALLET_REWARD_LABEL).toBe('支付回饋')
  })
})

describe('defaults for old responses', () => {
  it('owner_type account, designation_mode any', () => {
    expect(rewardPlanOwnerType({})).toBe('account')
    expect(rewardPlanOwnerType({ owner_type: 'wallet' })).toBe('wallet')
    expect(rewardPlanDesignationMode({})).toBe('any')
    expect(rewardPlanDesignationMode({ designation_mode: 'all' })).toBe('all')
  })
})

describe('formatRewardPlanOwnerSummary', () => {
  const names = {
    wallets: [{ id: 'w1', name: 'X 支付' }, { id: 'w2', name: 'Y 支付' }],
    accounts: [
      { id: 'a1', name: 'A 卡 台幣' }, { id: 'a2', name: 'A 卡 日幣' },
      { id: 'a3', name: 'B 卡' }, { id: 'a4', name: 'C 卡' }, { id: 'a5', name: '示意銀行' },
    ],
  }
  it('wallets only', () => {
    expect(formatRewardPlanOwnerSummary({ owner_type: 'wallet', owner_wallet_ids: ['w2', 'w1'] }, names))
      .toBe('X 支付、Y 支付')
  })
  it('with bound cards (same card in two currencies counts once)', () => {
    expect(formatRewardPlanOwnerSummary(
      { owner_type: 'wallet', owner_wallet_ids: ['w1'], bound_account_ids: ['a1', 'a2'] }, names,
    )).toBe('X 支付・限 A 卡')
    expect(formatRewardPlanOwnerSummary(
      { owner_type: 'wallet', owner_wallet_ids: ['w1'], bound_account_ids: ['a1', 'a3'] }, names,
    )).toBe('X 支付・限 A 卡、B 卡')
    expect(formatRewardPlanOwnerSummary(
      { owner_type: 'wallet', owner_wallet_ids: ['w1'], bound_account_ids: ['a5'] }, names,
    )).toBe('X 支付・限 示意銀行')
  })
  it('more than two bound cards collapse to a count', () => {
    expect(formatRewardPlanOwnerSummary(
      { owner_type: 'wallet', owner_wallet_ids: ['w1'], bound_account_ids: ['a1', 'a3', 'a4'] }, names,
    )).toBe('X 支付・限 3 張卡')
  })
  it('account plans list the cards', () => {
    expect(formatRewardPlanOwnerSummary({ account_ids: ['a1', 'a2'] }, names)).toBe('A 卡')
    expect(formatRewardPlanOwnerSummary({ owner_type: 'account', account_ids: ['a3', 'a1'] }, names)).toBe('A 卡、B 卡')
  })
  it('skips unknown ids', () => {
    expect(formatRewardPlanOwnerSummary({ owner_type: 'wallet', owner_wallet_ids: ['gone'] }, names)).toBe('')
  })
})

describe('designation mode', () => {
  it('applies only when both merchant and wallet sides are set', () => {
    expect(designationModeApplies({ merchant_ids: ['m1'], wallet_ids: ['w1'] })).toBe(true)
    expect(designationModeApplies({ merchant_group_ids: ['g1'], wallet_ids: ['w1'] })).toBe(true)
    expect(designationModeApplies({ merchant_ids: ['m1'] })).toBe(false)
    expect(designationModeApplies({ wallet_ids: ['w1'], merchant_ids: [], merchant_group_ids: [] })).toBe(false)
    expect(designationModeApplies({})).toBe(false)
  })
  it('text', () => {
    expect(formatDesignationMode('any')).toBe('指定條件：任一符合')
    expect(formatDesignationMode('all')).toBe('指定條件：全部符合')
    expect(planDesignationText({ merchant_ids: ['m1'], wallet_ids: ['w1'], designation_mode: 'all' }))
      .toBe('指定條件：全部符合')
    expect(planDesignationText({ merchant_ids: ['m1'], wallet_ids: ['w1'] })).toBe('指定條件：任一符合')
    expect(planDesignationText({ merchant_ids: ['m1'], designation_mode: 'all' })).toBeNull()
  })
})

describe('formatHiddenWalletNote', () => {
  it('only when something was hidden', () => {
    expect(formatHiddenWalletNote({ hidden_wallet_count: 2 })).toBe('已隱藏 2 個這家不能用的支付')
    expect(formatHiddenWalletNote({ hidden_wallet_count: 0 })).toBeNull()
    expect(formatHiddenWalletNote({})).toBeNull()
  })
})

describe('resolveAcceptedWallets', () => {
  const groups = [
    { id: 'g1', accepted_wallet_ids: ['w1', 'w2'] },
    { id: 'g2', accepted_wallet_ids: ['w2', 'w3'] },
    { id: 'g3', accepted_wallet_ids: null },
    { id: 'g4', accepted_wallet_ids: [] },
  ]
  it('merchant setting wins over groups', () => {
    expect(resolveAcceptedWallets({ accepted_wallet_ids: ['w3'], group_ids: ['g1'] }, groups))
      .toEqual({ source: 'merchant', ids: ['w3'], known: true })
  })
  it('merchant set to empty means physical card only', () => {
    expect(resolveAcceptedWallets({ accepted_wallet_ids: [], group_ids: ['g1'] }, groups))
      .toEqual({ source: 'merchant', ids: [], known: true })
  })
  it('union of member groups that have a setting', () => {
    expect(resolveAcceptedWallets({ accepted_wallet_ids: null, group_ids: ['g1', 'g2', 'g3'] }, groups))
      .toEqual({ source: 'group', ids: ['w1', 'w2', 'w3'], known: true })
  })
  it('a group set to empty is still known', () => {
    expect(resolveAcceptedWallets({ accepted_wallet_ids: null, group_ids: ['g3', 'g4'] }, groups))
      .toEqual({ source: 'group', ids: [], known: true })
  })
  it('ignores groups the merchant is not in', () => {
    expect(resolveAcceptedWallets({ group_ids: ['g3'] }, groups)).toEqual({ source: 'none', ids: [], known: false })
    expect(resolveAcceptedWallets({}, groups)).toEqual({ source: 'none', ids: [], known: false })
  })
})

describe('formatAcceptedWalletsStatus', () => {
  const wallets = [{ id: 'w1', name: 'X 支付' }, { id: 'w2', name: 'Y 支付' }, { id: 'w3', name: 'Z 支付' }]
  it('merchant, group, none', () => {
    expect(formatAcceptedWalletsStatus({ source: 'merchant', ids: ['w2', 'w1'], known: true }, wallets))
      .toBe('只收：X 支付、Y 支付')
    expect(formatAcceptedWalletsStatus({ source: 'merchant', ids: [], known: true }, wallets)).toBe('只收實體卡')
    expect(formatAcceptedWalletsStatus({ source: 'group', ids: ['w3'], known: true }, wallets)).toBe('沿用群組：Z 支付')
    expect(formatAcceptedWalletsStatus({ source: 'group', ids: [], known: true }, wallets)).toBe('沿用群組：只收實體卡')
    expect(formatAcceptedWalletsStatus({ source: 'none', ids: [], known: false }, wallets)).toBe('未設定（全部列出）')
  })
  it('works for a group form via resolveAcceptedWallets', () => {
    const group = { accepted_wallet_ids: ['w1'] }
    expect(formatAcceptedWalletsStatus(resolveAcceptedWallets(group, []), wallets)).toBe('只收：X 支付')
  })
})

describe('formatPointTypeValue', () => {
  it('keeps fractional values', () => {
    expect(formatPointTypeValue({ value: 0.5, currency: 'TWD' })).toBe('1 點 = NT$0.5')
    expect(formatPointTypeValue({ value: 1, currency: 'TWD' })).toBe('1 點 = NT$1')
    expect(formatPointTypeValue({ value: 1, currency: 'jpy' })).toBe('1 點 = ¥1')
    expect(formatPointTypeValue({ value: 0.0125, currency: 'EUR' })).toBe('1 點 = EUR 0.0125')
  })
})
