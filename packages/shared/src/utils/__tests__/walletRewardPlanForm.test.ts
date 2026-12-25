import { expect, test } from 'vitest'
import {
  WALLET_BILLING_NEEDS_BOUND_CARD,
  billingCycleAllowed,
  designationModeForInput,
  ownerFieldsForInput,
  periodAccountIds,
  pointTypeIdForInput,
  validateOwner,
} from '../walletRewardPlanForm'
import type { OwnerDraft } from '../walletRewardPlanForm'

const expectDeepEqual = (a: unknown, b: unknown) => expect(a).toEqual(b)
const expectEqual = (a: unknown, b: unknown) => expect(a).toBe(b)

const draft: OwnerDraft = {
  owner_type: 'account',
  account_ids: ['a1'],
  owner_wallet_ids: ['w1'],
  bound_account_ids: ['a2'],
  benefit_id: 'b1',
  wallet_ids: ['w2'],
  excluded_wallet_ids: ['w3'],
}

test('卡的方案：不帶歸屬支付與限定綁定卡', () => {
  expectDeepEqual(ownerFieldsForInput(draft), {
    owner_type: 'account',
    account_ids: ['a1'],
    owner_wallet_ids: [],
    bound_account_ids: [],
    benefit_id: 'b1',
    wallet_ids: ['w2'],
    excluded_wallet_ids: ['w3'],
  })
})

test('支付回饋方案：清掉適用帳戶、所屬權益、指定／排除行動支付', () => {
  expectDeepEqual(ownerFieldsForInput({ ...draft, owner_type: 'wallet' }), {
    owner_type: 'wallet',
    account_ids: [],
    owner_wallet_ids: ['w1'],
    bound_account_ids: ['a2'],
    benefit_id: null,
    wallet_ids: [],
    excluded_wallet_ids: [],
  })
})

test('期間帳戶：卡的方案看適用帳戶，支付回饋方案看限定綁定卡', () => {
  expectDeepEqual(periodAccountIds(draft), ['a1'])
  expectDeepEqual(periodAccountIds({ ...draft, owner_type: 'wallet' }), ['a2'])
})

test('歸屬檢查', () => {
  expectEqual(validateOwner(draft, 'billing_cycle'), null)
  expectEqual(validateOwner({ ...draft, account_ids: [] }, 'calendar_month'), '請至少選擇一個帳戶')
  const wallet = { ...draft, owner_type: 'wallet' as const }
  expectEqual(validateOwner({ ...wallet, owner_wallet_ids: [] }, 'calendar_month'), '請至少選擇一個歸屬支付')
  expectEqual(validateOwner({ ...wallet, bound_account_ids: [] }, 'calendar_month'), null)
  expectEqual(validateOwner({ ...wallet, bound_account_ids: [] }, 'billing_cycle'), WALLET_BILLING_NEEDS_BOUND_CARD)
  expectEqual(validateOwner(wallet, 'billing_cycle'), null)
  // 支付回饋方案不需要適用帳戶
  expectEqual(validateOwner({ ...wallet, account_ids: [] }, 'calendar_month'), null)
})

test('帳單週期只在帳戶都是信用卡時可選', () => {
  expectEqual(billingCycleAllowed([]), true)
  expectEqual(billingCycleAllowed([{ type: 'CREDIT' }, { type: 'CREDIT' }]), true)
  expectEqual(billingCycleAllowed([{ type: 'CREDIT' }, { type: 'BANK' }]), false)
})

test('點數種類只在單位是點時送出', () => {
  expectEqual(pointTypeIdForInput('點', 'p1'), 'p1')
  expectEqual(pointTypeIdForInput('點', null), null)
  expectEqual(pointTypeIdForInput('元', 'p1'), null)
})

test('指定條件不適用時存回 any', () => {
  expectEqual(designationModeForInput(true, 'all'), 'all')
  expectEqual(designationModeForInput(false, 'all'), 'any')
  expectEqual(designationModeForInput(true, 'any'), 'any')
})
