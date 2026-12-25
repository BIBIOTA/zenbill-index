/**
 * 支付回饋方案、點數種類、收款支付、指定條件「或／且」的顯示文字與判斷（App 和 Web 共用）。
 * 詞彙見 `CONTEXT.md`「支付回饋方案」「點數種類」「收款支付」「指定條件」；
 * 規格見 `.scratch/card-wallet-reward/spec.md`。
 */
import type {
  MerchantGroup,
  RecommendationPlan,
  RecommendationPlanSource,
  RewardDesignationMode,
  RewardPlan,
  RewardPlanOwnerType,
  RewardPointType,
  RewardRecommendation,
} from '../types/index.ts'
import { formatRewardMoney, rewardCurrencyPrefix } from './rewardProgress.ts'
import { formatRecommendationPlanReward } from './rewardRecommendation.ts'
import { formatRewardRate } from './rewardSummary.ts'
import { cardBaseName } from './spendingCountry.ts'

/** 名稱對照表的一列（行動支付、帳戶）。 */
export interface NamedRef {
  id: string
  name: string
}

// === 折合金額 ===

/**
 * 方案明細的折合金額「≈ NT$20」（查詢幣別）。以「點」計的方案一律顯示；以「元」計時只有方案幣別
 * 和查詢幣別不同才顯示。沒有 `reward_value`（沒輸入金額、舊回應）或沒有查詢幣別時 null。
 */
export function formatRecommendationPlanValue(
  plan: Pick<RecommendationPlan, 'unit_label' | 'currency' | 'reward_value'>,
  currency: string | null,
): string | null {
  if (plan.reward_value == null || !currency) return null
  const isPoint = plan.unit_label === '點'
  if (!isPoint && plan.currency.toUpperCase() === currency.toUpperCase()) return null
  return `≈ ${formatRewardMoney(plan.reward_value, currency)}`
}

/**
 * 方案列右側的完整文字：有金額「40 點（≈ NT$20）」；沒金額的點數方案「3.0%（≈ 1.5%）」；
 * 沒有折合值時同 `formatRecommendationPlanReward`。
 */
export function formatRecommendationPlanDetail(plan: RecommendationPlan, currency: string | null): string {
  const base = formatRecommendationPlanReward(plan)
  if (plan.reward == null) {
    return plan.value_rate != null && plan.status !== 'capped'
      ? `${base}（≈ ${formatRewardRate(plan.value_rate)}）`
      : base
  }
  const value = formatRecommendationPlanValue(plan, currency)
  return value ? `${base}（${value}）` : base
}

/** 點數種類的價值「1 點 = NT$0.5」；不依幣別小數位數四捨五入（每點價值常有小數）。 */
export function formatPointTypeValue(pt: Pick<RewardPointType, 'value' | 'currency'>): string {
  const value = Number(pt.value.toFixed(6)).toString()
  return `1 點 = ${rewardCurrencyPrefix(pt.currency)}${value}`
}

// === 歸屬（卡的方案／支付回饋方案）===

/** 支付回饋方案的標籤文字。 */
export const WALLET_REWARD_LABEL = '支付回饋'

/** 舊回應沒有 `owner_type` 時視為 `account`。 */
export function rewardPlanOwnerType(plan: { owner_type?: RewardPlanOwnerType }): RewardPlanOwnerType {
  return plan.owner_type ?? 'account'
}

/** 舊回應沒有 `designation_mode` 時視為 `any`。 */
export function rewardPlanDesignationMode(plan: { designation_mode?: RewardDesignationMode }): RewardDesignationMode {
  return plan.designation_mode ?? 'any'
}

/**
 * 要不要加「支付回饋」標籤：刷卡建議明細看 `source`，方案（含進度的 `plan`）看 `owner_type`。
 */
export function isWalletRewardPlan(plan: {
  source?: RecommendationPlanSource
  owner_type?: RewardPlanOwnerType
}): boolean {
  return plan.source === 'wallet' || plan.owner_type === 'wallet'
}

/** 依名稱對照表的順序取出名稱（未知 ID 略過）。 */
function namesInOrder(ids: readonly string[] | undefined, refs: readonly NamedRef[] | undefined): string[] {
  if (!ids?.length || !refs?.length) return []
  const wanted = new Set(ids)
  return refs.filter((r) => wanted.has(r.id)).map((r) => r.name)
}

/** 帳戶名稱 → 卡名（去掉幣別字樣），同一張卡的台幣、日幣帳戶只算一次。 */
function cardNames(ids: readonly string[] | undefined, accounts: readonly NamedRef[] | undefined): string[] {
  return [...new Set(namesInOrder(ids, accounts).map(cardBaseName))]
}

/**
 * 方案的歸屬摘要。支付回饋方案：「X 支付、Y 支付」，有限定綁定卡時加「・限 A 卡、B 卡」，
 * 超過 2 張卡縮成「・限 N 張卡」。卡的方案：卡名「A 卡、B 卡」。名稱依對照表的順序。
 */
export function formatRewardPlanOwnerSummary(
  plan: Partial<Pick<RewardPlan, 'owner_type' | 'owner_wallet_ids' | 'bound_account_ids' | 'account_ids'>>,
  names: { wallets?: readonly NamedRef[]; accounts?: readonly NamedRef[] },
): string {
  if (rewardPlanOwnerType(plan) === 'account') return cardNames(plan.account_ids, names.accounts).join('、')
  const parts: string[] = []
  const wallets = namesInOrder(plan.owner_wallet_ids, names.wallets)
  if (wallets.length) parts.push(wallets.join('、'))
  const cards = cardNames(plan.bound_account_ids, names.accounts)
  if (cards.length > 2) parts.push(`限 ${cards.length} 張卡`)
  else if (cards.length) parts.push(`限 ${cards.join('、')}`)
  return parts.join('・')
}

// === 指定條件（或／且）===

type DesignationFields = Partial<
  Pick<RewardPlan, 'merchant_ids' | 'merchant_group_ids' | 'wallet_ids' | 'designation_mode'>
>

/**
 * 「任一符合／全部符合」只有在商家側（指定商家或指定群組）和支付側（指定行動支付）都有設定時才有差別；
 * 表單用它決定要不要顯示切換，列表用它決定要不要顯示文字。
 */
export function designationModeApplies(plan: DesignationFields): boolean {
  const merchantSide = (plan.merchant_ids?.length ?? 0) > 0 || (plan.merchant_group_ids?.length ?? 0) > 0
  return merchantSide && (plan.wallet_ids?.length ?? 0) > 0
}

/** 「指定條件：任一符合」「指定條件：全部符合」。 */
export function formatDesignationMode(mode: RewardDesignationMode): string {
  return mode === 'all' ? '指定條件：全部符合' : '指定條件：任一符合'
}

/** 方案列表的指定條件文字；兩側沒有都設定時 null。 */
export function planDesignationText(plan: DesignationFields): string | null {
  if (!designationModeApplies(plan)) return null
  return formatDesignationMode(rewardPlanDesignationMode(plan))
}

// === 收款支付 ===

/** 刷卡建議底部的提示「已隱藏 N 個這家不能用的支付」（商家不收這個支付，或收但綁的卡不收）；沒有隱藏任何組合時 null。 */
export function formatHiddenWalletNote(rec: Pick<RewardRecommendation, 'hidden_wallet_count'>): string | null {
  const n = rec.hidden_wallet_count ?? 0
  return n > 0 ? `已隱藏 ${n} 個這家不能用的支付` : null
}

/** 一個商家實際適用的收款支付，與後端 domain `AcceptedWallets` 相同規則。 */
export interface AcceptedWalletsResolution {
  /** `merchant` 商家自己的設定；`group` 所屬群組設定的聯集；`none` 都沒設定 */
  source: 'merchant' | 'group' | 'none'
  /** 收的行動支付；`known` 為 true 且為空 = 只收實體卡 */
  ids: string[]
  /** false = 不知道，刷卡建議全部列出 */
  known: boolean
}

/**
 * 商家有設定（非 null）→ 用商家的；否則取它所屬群組（`group_ids`）中有設定者的聯集，
 * 至少一個群組有設定才算 known；都沒有 → 未設定。群組表單可傳 `{ accepted_wallet_ids }` 和空群組清單。
 */
export function resolveAcceptedWallets(
  target: { accepted_wallet_ids?: string[] | null; group_ids?: string[] },
  groups: readonly Pick<MerchantGroup, 'id' | 'accepted_wallet_ids'>[],
): AcceptedWalletsResolution {
  if (target.accepted_wallet_ids != null) {
    return { source: 'merchant', ids: [...target.accepted_wallet_ids], known: true }
  }
  const memberOf = new Set(target.group_ids ?? [])
  const ids: string[] = []
  let known = false
  for (const g of groups) {
    if (!memberOf.has(g.id) || g.accepted_wallet_ids == null) continue
    known = true
    for (const id of g.accepted_wallet_ids) if (!ids.includes(id)) ids.push(id)
  }
  return known ? { source: 'group', ids, known } : { source: 'none', ids: [], known: false }
}

/**
 * 收款支付狀態：「只收：A、B」「只收實體卡」「沿用群組：A、B」「沿用群組：只收實體卡」「未設定（全部列出）」。
 * 名稱依行動支付清單的順序。
 */
export function formatAcceptedWalletsStatus(
  res: AcceptedWalletsResolution,
  wallets: readonly NamedRef[],
): string {
  if (!res.known) return '未設定（全部列出）'
  const names = namesInOrder(res.ids, wallets)
  const body =
    res.ids.length === 0 ? '只收實體卡' : names.length ? names.join('、') : `${res.ids.length} 個行動支付`
  if (res.source === 'group') return `沿用群組：${body}`
  return res.ids.length === 0 ? body : `只收：${body}`
}
