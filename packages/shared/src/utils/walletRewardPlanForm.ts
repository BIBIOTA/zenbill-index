/**
 * 回饋方案表單的「歸屬」（卡的方案／支付回饋方案）與「點數種類」欄位：送出前整理、檢查（App 和 Web 共用）。
 * 詞彙見 `CONTEXT.md`「回饋方案」「支付回饋方案」「點數種類」；規格見 `.scratch/card-wallet-reward/spec.md`。
 */
import type { Account, RewardDesignationMode, RewardPlanInput, RewardPlanOwnerType, RewardUnitLabel } from '../types/index.ts'

export interface OwnerDraft {
  owner_type: RewardPlanOwnerType
  account_ids: string[]
  owner_wallet_ids: string[]
  bound_account_ids: string[]
  benefit_id: string | null
  wallet_ids: string[]
  excluded_wallet_ids: string[]
}

type OwnerFields = Pick<
  RewardPlanInput,
  'owner_type' | 'account_ids' | 'owner_wallet_ids' | 'bound_account_ids' | 'benefit_id' | 'wallet_ids' | 'excluded_wallet_ids'
>

/**
 * 依歸屬清掉另一種歸屬才有的欄位：支付回饋方案不帶適用帳戶、所屬權益、指定／排除行動支付；
 * 卡的方案不帶歸屬支付與限定綁定卡。切換歸屬時表單保留輸入過的值，只在送出時清掉。
 */
export function ownerFieldsForInput(draft: OwnerDraft): OwnerFields {
  if (draft.owner_type === 'wallet') {
    return {
      owner_type: 'wallet',
      account_ids: [],
      owner_wallet_ids: draft.owner_wallet_ids,
      bound_account_ids: draft.bound_account_ids,
      benefit_id: null,
      wallet_ids: [],
      excluded_wallet_ids: [],
    }
  }
  return {
    owner_type: 'account',
    account_ids: draft.account_ids,
    owner_wallet_ids: [],
    bound_account_ids: [],
    benefit_id: draft.benefit_id,
    wallet_ids: draft.wallet_ids,
    excluded_wallet_ids: draft.excluded_wallet_ids,
  }
}

/** 決定帳單週期與結帳日的帳戶：卡的方案看適用帳戶，支付回饋方案看限定綁定卡。 */
export function periodAccountIds(draft: Pick<OwnerDraft, 'owner_type' | 'account_ids' | 'bound_account_ids'>): string[] {
  return draft.owner_type === 'wallet' ? draft.bound_account_ids : draft.account_ids
}

/** 支付回饋方案用帳單週期時必須選限定綁定卡（後端同樣會擋）。 */
export const WALLET_BILLING_NEEDS_BOUND_CARD = '支付回饋方案用帳單週期時，必須選限定綁定卡'

/** 歸屬的檢查；回傳第一個錯誤訊息，沒問題時 null。 */
export function validateOwner(
  draft: Pick<OwnerDraft, 'owner_type' | 'account_ids' | 'owner_wallet_ids' | 'bound_account_ids'>,
  periodType: string,
): string | null {
  if (draft.owner_type === 'wallet') {
    if (draft.owner_wallet_ids.length === 0) return '請至少選擇一個歸屬支付'
    if (periodType === 'billing_cycle' && draft.bound_account_ids.length === 0) return WALLET_BILLING_NEEDS_BOUND_CARD
    return null
  }
  if (draft.account_ids.length === 0) return '請至少選擇一個帳戶'
  return null
}

/**
 * 帳單週期是否可選：期間帳戶（見 `periodAccountIds`）都是信用卡才可以；還沒選帳戶時也可以
 * （卡的方案之後選帳戶時會再檢查；支付回饋方案會提示要選綁定卡）。
 */
export function billingCycleAllowed(chosen: readonly Pick<Account, 'type'>[]): boolean {
  return chosen.length === 0 || chosen.every((a) => a.type === 'CREDIT')
}

/** 點數種類只在單位是點時送出；其餘一律 null。 */
export function pointTypeIdForInput(unit: RewardUnitLabel, pointTypeId: string | null): string | null {
  return unit === '點' ? pointTypeId : null
}

/** 指定條件只在商家側與支付側都有設定時有意義；沒意義時存回預設 `any`，避免留下看不見的設定。 */
export function designationModeForInput(applies: boolean, mode: RewardDesignationMode): RewardDesignationMode {
  return applies ? mode : 'any'
}
