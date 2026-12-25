/**
 * 回饋方案（Reward Plan）的 API 型別。
 *
 * 依 `.scratch/card-reward-cap/spec.md` 的「資料」「計算」「API」三節撰寫；後端 contract
 * 定稿後只需對齊這一個檔案。JSON 欄位一律 snake_case，日期為 `YYYY-MM-DD`，
 * 金額為儲存值（與交易相同，未除以幣別倍數）。詞彙見 `CONTEXT.md`「回饋方案」。
 */
import type { CardExclusions, Transaction } from './index.ts'

/** 計算期間：上限重新起算的區間。 */
export type RewardPeriodType =
  | 'billing_cycle'
  | 'calendar_month'
  | 'calendar_quarter'
  | 'whole_validity'

/** 地點條件；`countries` 時看 `countries` 陣列。 */
export type RewardLocationType = 'any' | 'domestic' | 'overseas' | 'countries'

/** 計入模式：`auto` 符合條件就計入；`manual` 只有手動勾選的才計入。 */
export type RewardInclusionMode = 'auto' | 'manual'

/** 顯示用單位；點數的價值看方案的點數種類（沒選時 1 點 = 1 單位方案幣別）。 */
export type RewardUnitLabel = '元' | '點'

/**
 * 方案歸屬：`account` 掛在一組帳戶上（卡的方案）；`wallet` 掛在行動支付上（支付回饋方案）。
 * 舊回應沒有這個欄位時視為 `account`（見 `rewardPlanOwnerType`）。
 */
export type RewardPlanOwnerType = 'account' | 'wallet'

/**
 * 指定條件：`any` 指定商家（含群組）或指定行動支付符合一個就算；`all` 兩側都設定時兩側都要符合。
 * 舊回應沒有這個欄位時視為 `any`（見 `rewardPlanDesignationMode`）。
 */
export type RewardDesignationMode = 'any' | 'all'

/** 日期條件：`weekday` 只算非假日、`holiday` 只算假日（週末＋國定假日；補班日算平日）。 */
export type RewardDayCondition = 'any' | 'weekday' | 'holiday'

export interface RewardPlan {
  id: string
  user_id: string
  name: string
  /** 0.06 代表 6%；0 < rate ≤ 1 */
  rate: number
  /** 預估回饋的上限（以 `currency` 計）；null = 無上限 */
  cap_amount: number | null
  unit_label: RewardUnitLabel
  /** 計算幣別，例如 `TWD` */
  currency: string
  period_type: RewardPeriodType
  /** `whole_validity` 時兩者必填 */
  starts_on: string | null
  ends_on: string | null
  location_type: RewardLocationType
  /** ISO 3166-1 alpha-2；只有 `location_type = countries` 時有值 */
  countries: string[]
  /** 單筆最低金額（以 `currency` 計，跨幣別先換算再比）；null = 不限 */
  min_single_amount: number | null
  inclusion_mode: RewardInclusionMode
  note: string
  /** 至少一個；`billing_cycle` 時必須全是 CREDIT 且 closing_day 相同 */
  account_ids: string[]
  /** 指定商家；空陣列 = 不限商家 */
  merchant_ids: string[]
  /** 排除商家 */
  excluded_merchant_ids: string[]
  /** 指定行動支付；和指定商家是 OR（兩者都空 = 不限） */
  wallet_ids: string[]
  /** 排除行動支付；交易沒有行動支付時視為不在名單內 */
  excluded_wallet_ids: string[]
  /** 所屬權益；null = 不分權益、永遠有效 */
  benefit_id: string | null
  day_condition: RewardDayCondition
  /** 指定通路群組；和 `merchant_ids` 合起來算「指定商家」 */
  merchant_group_ids: string[]
  /** 排除通路群組；和 `excluded_merchant_ids` 任一命中即排除 */
  excluded_merchant_group_ids: string[]
  /** `day_condition ≠ any` 且今年的行事曆未匯入（暫以週末判斷）→ UI 顯示「假日資料未匯入」 */
  holiday_calendar_missing: boolean
  /** 歸屬；`wallet` 時 `account_ids`、`benefit_id`、`wallet_ids`、`excluded_wallet_ids` 都是空的 */
  owner_type?: RewardPlanOwnerType
  /** 支付回饋方案的歸屬行動支付（≥ 1）；卡的方案為空陣列 */
  owner_wallet_ids?: string[]
  /** 支付回饋方案的限定綁定卡；空陣列 = 綁什麼都算 */
  bound_account_ids?: string[]
  /** 指定商家與指定行動支付是「或」還是「且」 */
  designation_mode?: RewardDesignationMode
  /** `unit_label = 點` 時選的點數種類；null = 1 點 = 1 單位方案幣別 */
  point_type_id?: string | null
  created_at: string
  updated_at: string
}

/** `POST /reward-plans` 與 `PUT /reward-plans/:id` 的 body。 */
export interface RewardPlanInput {
  name: string
  rate: number
  cap_amount?: number | null
  unit_label: RewardUnitLabel
  currency: string
  period_type: RewardPeriodType
  starts_on?: string | null
  ends_on?: string | null
  location_type: RewardLocationType
  countries?: string[]
  min_single_amount?: number | null
  inclusion_mode: RewardInclusionMode
  note?: string
  account_ids: string[]
  merchant_ids?: string[]
  excluded_merchant_ids?: string[]
  wallet_ids?: string[]
  excluded_wallet_ids?: string[]
  /** 方案 `account_ids` 必須是該權益組帳戶的子集，否則 400 */
  benefit_id?: string | null
  /** 預設 `any` */
  day_condition?: RewardDayCondition
  /** 同一群組不能同時指定與排除 */
  merchant_group_ids?: string[]
  excluded_merchant_group_ids?: string[]
  /** 預設 `account` */
  owner_type?: RewardPlanOwnerType
  /** `owner_type = wallet` 時 ≥ 1 */
  owner_wallet_ids?: string[]
  /** 只用在 `owner_type = wallet` */
  bound_account_ids?: string[]
  /** 預設 `any` */
  designation_mode?: RewardDesignationMode
  /** 預設 null */
  point_type_id?: string | null
}

/** 一條方案在某個計算期間的進度（帳戶頁、總覽共用；不含明細）。 */
export interface RewardProgress {
  plan: RewardPlan
  /** 0 = 目前這期，-1 = 上一期…；`whole_validity` 永遠是 0 */
  offset: number
  /** 計算期間（已和方案有效期間取交集），`YYYY-MM-DD`，含頭含尾 */
  period_start: string
  period_end: string
  /** 計入交易換算到 `plan.currency` 後的總和 */
  qualifying_spend: number
  /** floor(qualifying_spend × rate)，有上限時封頂 */
  estimated_reward: number
  /** cap_amount / rate；無上限時 null */
  spend_cap: number | null
  /** max(0, spend_cap − qualifying_spend)；無上限時 null */
  remaining_spend: number | null
  /** max(0, qualifying_spend − spend_cap)；無上限時 0 */
  over_cap_spend: number
  /** remaining_spend == 0 */
  capped: boolean
  /** qualifying_spend / spend_cap；無上限時 null */
  usage_ratio: number | null
  /** `location_type = countries` 時，海外但未判定國家、且未手動標記的筆數 */
  unknown_country_count: number
  /** 有任何交易經過匯率換算 → UI 顯示「≈」 */
  converted: boolean
  /** 永遠 true：不扣退款與 INCOME → UI 顯示「未扣除退款」 */
  excludes_refunds: boolean
  /**
   * 方案沒有 `benefit_id` 時 null；有權益但今天未選用（或尚無切換紀錄）時 false
   * → 收進「其他權益」區塊（見 `splitProgressByBenefit`）。
   */
  benefit_active_today: boolean | null
}

/** 方案明細中的一筆交易。 */
export interface RewardProgressTransaction {
  transaction: Transaction
  /** 換算到 `plan.currency` 後的金額 */
  converted_amount: number
  converted: boolean
  /** 手動標記：true = 計入、false = 不計入、null = 未標記（依條件比對） */
  mark_included: boolean | null
}

/** `GET /reward-plans/:id/progress?offset=N` */
export interface RewardPlanProgressDetail extends RewardProgress {
  included_transactions: RewardProgressTransaction[]
  excluded_transactions: RewardProgressTransaction[]
}

/** `PUT /reward-plans/:id/marks/:transaction_id` 的 body。 */
export interface RewardPlanMarkInput {
  included: boolean
}

/** 總回饋率的消費範圍：`overseas` 只算海外消費（手續費不受影響）。 */
export type RewardSummaryScope = 'all' | 'overseas'

/** 預設區間：`current` = 目前帳單週期（非信用卡為當月）、`previous` = 上一期。 */
export type RewardSummaryPeriod = 'current' | 'previous'

/**
 * `GET /accounts/:id/reward-summary` 的 query。
 * 送 `period` 或 `from`+`to` 擇一（兩者皆有時以 `from`/`to` 為準）；全省略 = 後端預設的本期。
 */
export interface RewardSummaryParams {
  from?: string
  to?: string
  period?: RewardSummaryPeriod
  scope?: RewardSummaryScope
}

/** 一條方案在查詢區間內的貢獻。 */
export interface RewardSummaryPlan {
  plan_id: string
  name: string
  unit_label: RewardUnitLabel
  /** 歸屬日落在區間內的交易分到的回饋 */
  reward: number
  qualifying_spend: number
  /** 區間內有任何一期在區間結束前已封頂 */
  capped_in_range: boolean
}

/** 同一幣別的一組數字；方案幣別不同時每個幣別一組，不相加。 */
export interface RewardSummaryGroup {
  currency: string
  /** 各方案區間內回饋相加（1 點 = 1 元） */
  total_reward: number
  /** 分母：區間內消費（排除國外交易服務費） */
  spend: number
  /** `qualifying` = 方案全為手動計入，只算至少被一條方案計入的消費 */
  spend_basis: 'all' | 'qualifying'
  /** 國外交易服務費，不受 scope 影響 */
  fees: number
  /** total_reward / spend；spend = 0 時 null */
  gross_rate: number | null
  /** (total_reward − fees) / spend；spend = 0 時 null */
  net_rate: number | null
  converted: boolean
  /** 有方案以「點」計 → UI 註記「含點數」 */
  includes_points: boolean
  plans: RewardSummaryPlan[]
}

/** 同一張卡（帳戶—方案連通分量）在一段日期內的總回饋率；帳戶沒有方案時 API 回 `null`。 */
export interface RewardSummary {
  /** 實際使用的區間，`YYYY-MM-DD`，含頭含尾 */
  from: string
  to: string
  scope: RewardSummaryScope
  /** 同一張卡的所有帳戶 */
  account_ids: string[]
  groups: RewardSummaryGroup[]
  /** 永遠 true：不扣退款 */
  excludes_refunds: boolean
}

// === 刷卡建議（GET /reward-recommendations）===

/** `counted` 全額計入；`partially_capped` 只有剩餘可刷那段計入；`capped` 本期已封頂（回饋 0）。 */
export type RecommendationPlanStatus = 'counted' | 'partially_capped' | 'capped'

/** 付款組合裡一條符合條件的方案。金額都以方案幣別 `currency` 表示。 */
export interface RecommendationPlan {
  plan_id: string
  name: string
  rate: number
  unit_label: string
  currency: string
  status: RecommendationPlanStatus
  /** 這筆的預估回饋；沒輸入金額時 null */
  reward: number | null
  /** 這筆之前的剩餘可刷；沒有上限時 null */
  remaining_spend: number | null
  /** 沒輸入金額時才有：單筆最低金額（只加註、不擋） */
  min_single_amount_note: number | null
  needs_manual_mark: boolean
  /** `card` 卡的方案；`wallet` 支付回饋方案。舊回應沒有時視為 `card` */
  source?: RecommendationPlanSource
  /** 方案選的點數種類；沒選時 null */
  point_type?: RecommendationPointType | null
  /** `reward` 折合成查詢幣別的金額（點數 × 每點價值、再換匯）；沒輸入金額時 null */
  reward_value?: number | null
  /** 沒輸入金額、方案有點數種類且未封頂時才有：`rate` 折合成每消費 1 元的回饋價值 */
  value_rate?: number | null
}

export type RecommendationPlanSource = 'card' | 'wallet'

/** 刷卡建議明細內嵌的點數種類。 */
export type RecommendationPointType = Pick<RewardPointType, 'id' | 'name' | 'value' | 'currency'>

export interface WalletRef {
  id: string
  name: string
}

/** 可切換權益的卡：這列以哪個權益計算、要不要切換。 */
export interface RecommendationBenefit {
  benefit_set_id: string
  resolution: BenefitResolution
  best_benefit_id: string
  best_benefit_name: string
  /** 今天選用的權益；尚無切換紀錄時 null（此時 `needs_switch` 為 true） */
  current_benefit_id: string | null
  current_benefit_name: string | null
  needs_switch: boolean
}

/** 同一付款組合在各權益下的回饋（依回饋高→低，含最佳那個）。 */
export interface RecommendationBenefitAlternative {
  benefit_id: string
  benefit_name: string
  /** 查詢幣別；沒輸入金額時 null */
  reward_amount: number | null
  reward_rate: number
}

/** 付款組合：同一張卡 × 行動支付（`wallet` null = 實體卡）。 */
export interface RecommendationCombo {
  account_ids: string[]
  card_label: string
  wallet: WalletRef | null
  /** 回饋和這列完全一樣、被收進來的行動支付 */
  equivalent_wallets: WalletRef[]
  /** 查詢幣別的折合金額（含點數種類換算）；沒輸入金額時 null */
  reward_amount: number | null
  /** 折合後的回饋率 */
  reward_rate: number
  /** 有權益組時代表最佳權益（加上不分權益的方案） */
  plans: RecommendationPlan[]
  /** 卡沒有權益組時 null */
  benefit: RecommendationBenefit | null
  /** 沒有權益組時為空陣列 */
  benefit_alternatives: RecommendationBenefitAlternative[]
}

/** 刷卡建議；`combos` 由好到差排序。 */
export interface RewardRecommendation {
  country: string
  overseas: boolean
  amount: number | null
  currency: string | null
  combos: RecommendationCombo[]
  /** 因商家收款支付而沒列出的組合數；舊回應沒有時視為 0（見 `formatHiddenWalletNote`） */
  hidden_wallet_count?: number
  /**
   * 整張卡（實體卡＋各支付）都刷不了、而且至少一個組合是被商家「不收的卡」擋掉的卡數；
   * 這些卡的組合不再算進 `hidden_wallet_count`。舊回應沒有時視為 0（見 `formatHiddenCardNote`）
   */
  hidden_card_count?: number
}

export interface RewardRecommendationParams {
  merchantId?: string
  /** 沒建成商家時的文字；有 merchantId 時不送 */
  q?: string
  country?: string
  amount?: number
  /** 有 amount 才送 */
  currency?: string
}

// === 權益組、切換紀錄（/reward-benefit-sets）===

/** 判定方式：`transaction_date` 依消費當天；`month_end` 整個自然月取月底選用的權益。 */
export type BenefitResolution = 'transaction_date' | 'month_end'

export interface Benefit {
  id: string
  name: string
  sort_order: number
}

/** 權益組；`GET /reward-benefit-sets` 依建立時間舊→新。 */
export interface BenefitSet {
  id: string
  name: string
  resolution: BenefitResolution
  account_ids: string[]
  /** 依 `sort_order` */
  benefits: Benefit[]
  /** 今天（台灣日期）選用的權益；`month_end` 也回今天選用的那個。尚無紀錄時 null */
  current_benefit_id: string | null
  current_effective_on: string | null
  created_at: string
  updated_at: string
}

/** 權益組 body 裡的一個權益：帶 `id` = 既有權益（可改名），不帶 = 新增。 */
export interface BenefitInput {
  id?: string
  name: string
}

/**
 * `POST /reward-benefit-sets`、`PUT /reward-benefit-sets/:id` 的 body。
 * `benefits` 是完整清單，陣列順序即 `sort_order`；PUT 中缺少的既有權益視為刪除
 * （有方案掛著 → 409 `{ plan_ids }`，用 `getConflictPlanIds` 取）。
 */
export interface BenefitSetInput {
  /** 1–100 字 */
  name: string
  resolution: BenefitResolution
  /** ≥ 1 個本人帳戶 */
  account_ids: string[]
  /** 權益名稱 1–50 字、組內不重複 */
  benefits: BenefitInput[]
}

export type BenefitSwitchActor = 'user' | 'agent'

/** 切換紀錄；`GET .../switches` 依 `effective_on` 新→舊。 */
export interface BenefitSwitch {
  id: string
  benefit_set_id: string
  benefit_id: string
  benefit_name: string
  effective_on: string
  created_by_actor: BenefitSwitchActor
  /** agent token 的名稱（例如「水豚君」）；使用者記的為 null */
  created_by_agent_name: string | null
  created_at: string
}

/** `POST /reward-benefit-sets/:id/switches` 的 body；同組同日已有紀錄 → 409。 */
export interface BenefitSwitchInput {
  benefit_id: string
  /** 選填，預設今天；不可晚於今天（400） */
  effective_on?: string
}

// === 通路群組（/merchant-groups）===

/** 使用者自訂的一組商家；`GET /merchant-groups` 依名稱排序。 */
export interface MerchantGroup {
  id: string
  name: string
  merchant_ids: string[]
  /** 指定或排除這個群組的方案（刪除確認用） */
  plan_ids: string[]
  /** 收款支付：null = 未設定；[] = 只收實體卡（見 `resolveAcceptedWallets`） */
  accepted_wallet_ids?: string[] | null
  /** 不收的卡：null = 未設定；空物件 = 全部都收（見 `resolveCardExclusions`） */
  card_exclusions?: CardExclusions | null
  created_at: string
  updated_at: string
}

/** `POST /merchant-groups`、`PUT /merchant-groups/:id` 的 body；PUT 整筆取代成員。名稱重複 → 409。 */
export interface MerchantGroupInput {
  /** 1–50 字、使用者內唯一 */
  name: string
  merchant_ids: string[]
  /** 收款支付；null 清除設定、[] 只收實體卡，不送則不動。agent 帶這欄 → 403 */
  accepted_wallet_ids?: string[] | null
  /** 不收的卡；null 清除設定、空物件 = 全部都收，不送則不動。驗證失敗 → 400；agent 帶這欄 → 403 */
  card_exclusions?: CardExclusions | null
}

// === 指定權益、當月權益、商家預設權益 ===

/**
 * 交易算在哪個權益的來源：`manual` 指定權益（依消費當天的卡）、`switch` 依切換紀錄、
 * `month` 當月權益（依月底的卡）。
 */
export type TransactionBenefitSource = 'manual' | 'switch' | 'month'

/** `GET /transactions/:id` 回應的 `benefit`。 */
export interface TransactionBenefit {
  id: string
  name: string
  benefit_set_id: string
  source: TransactionBenefitSource
}

/** `GET`／`PUT /reward-benefit-sets/:id/month-benefit` 的回應。 */
export interface MonthBenefit {
  /** `YYYY-MM` */
  month: string
  /** 該月（月底）判定的權益；尚無切換紀錄時 null */
  benefit_id: string | null
  /** 該月、帳戶在組內的支出筆數（存檔前確認文案用） */
  transaction_count: number
}

/**
 * `PUT /reward-benefit-sets/:id/month-benefit` 的 body。組必須是 `month_end`（否則 400）；
 * 不可晚於本月（400）。
 */
export interface MonthBenefitInput {
  /** `YYYY-MM` */
  month: string
  benefit_id: string
}

/**
 * 權益組 PUT 清除的筆數：判定方式從 `transaction_date` 改成 `month_end`（組內全部）、
 * 或移出帳戶（該帳戶）時，清空交易的指定權益與商家的預設權益。
 * 預覽：`PUT ?dry_run=true` 回 `data: { cleared }`（不寫入）；正式 PUT 回權益組並帶實際清除的 `cleared`。
 */
export interface BenefitSetCleared {
  transactions: number
  merchants: number
}

/** `PUT /reward-benefit-sets/:id`（正式）的回應：權益組，加上實際清除的筆數。GET／列表不帶 `cleared`。 */
export interface BenefitSetUpdateResult extends BenefitSet {
  cleared: BenefitSetCleared
}

/** `PUT /reward-benefit-sets/:id?dry_run=true` 的回應：只有存檔會清除的筆數，沒有權益組本身。 */
export interface BenefitSetDryRunResult {
  cleared: BenefitSetCleared
}

/**
 * 刪除權益（權益組 PUT 少了既有權益）被擋的 409 body：被方案使用 → `plan_ids`；
 * 有交易指定了它 → `transaction_count`（兩者合併回傳）。
 * 用 `getConflictPlanIds`／`getConflictTransactionCount` 取。
 */
export interface BenefitDeleteConflict {
  /** 沒有方案使用時是空陣列 */
  plan_ids: string[]
  /** 非刪權益情境（所有回饋相關 409 都帶）為 0 */
  transaction_count: number
}

// === 點數種類（/reward-point-types）===

/** 一種點數的價值：1 點 = `value` 單位 `currency`。 */
export interface RewardPointType {
  id: string
  /** 1–50 字、使用者內唯一 */
  name: string
  /** > 0 */
  value: number
  currency: string
  created_at: string
  updated_at: string
}

/**
 * `POST /reward-point-types`、`PUT /reward-point-types/:id` 的 body。
 * DELETE 被方案使用 → 409 `{ plan_ids }`，用 `getConflictPlanIds` 取。
 */
export interface RewardPointTypeInput {
  name: string
  value: number
  currency: string
}
