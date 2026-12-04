/**
 * 指定權益、當月權益、商家預設權益的表單規則與文案（App、Web 共用）。
 * 詞彙見 `CONTEXT.md`「指定權益」「當月權益」「商家預設權益」；規則見
 * `.scratch/card-transaction-benefit/spec.md`「@zenbill/shared」。
 *
 * 記帳表單的用法（比照 `resolveWalletDefault`，每次 render 重算）：
 * 1. `useReducer(benefitDraftReducer, initialBenefitDraft(editingTransaction))` 存使用者的手動選擇。
 * 2. 使用者選權益 → `dispatch({ type: 'pick', accountId, benefitId })`；換卡 → `dispatch({ type: 'account_changed', accountId })`。
 * 3. 依月底的卡要先 `useMonthBenefit(set.id, benefitMonthOf(occurred_at))` 拿當月權益；
 *    依消費當天的卡用 `switchBenefitOn(useBenefitSwitches(set.id).data, occurred_at)` 算灰字的權益
 *    （編輯且帳戶、日期都沒改時改用交易詳細 `benefit`）。
 * 4. `resolveTransactionBenefit(...)`（帶 `month`）得到欄位模式、顯示值、灰字、送出的 `benefit_id`、
 *    要不要改當月權益；`monthEditable: false`（未來月份）時停用下拉並顯示 `FUTURE_MONTH_BENEFIT_NOTE`。
 * 5. 存檔：body 帶 `payloadBenefitId`（`undefined` 就不送）；有 `monthChange` 時先用
 *    `formatMonthBenefitConfirm` 確認，存完交易再 `useSetMonthBenefit`，失敗提示 `MONTH_BENEFIT_SAVE_FAILED`。
 */
import { ApiError } from '../api/client.ts'
import type {
  BenefitSet,
  BenefitSetCleared,
  BenefitSwitch,
  Merchant,
  MerchantGroup,
  RewardPlan,
  Transaction,
  TransactionBenefit,
  TransactionBenefitSource,
} from '../types/index.ts'

// === 欄位模式 ===

/**
 * `none`：帳戶不在任何權益組，不顯示欄位。
 * `override`：依消費當天的卡，選填「權益」（指定權益）。
 * `month`：依月底的卡，「當月權益」欄位，改它會改整個月。
 */
export type BenefitFieldMode = 'none' | 'override' | 'month'

export type BenefitField =
  | { mode: 'none'; set: null }
  | { mode: 'override' | 'month'; set: BenefitSet }

/** 帳戶所屬權益組決定權益欄位的模式。 */
export function benefitFieldFor(
  accountId: string | null | undefined,
  benefitSets: readonly BenefitSet[] | null | undefined,
): BenefitField {
  const set = accountId ? benefitSets?.find((s) => s.account_ids.includes(accountId)) : undefined
  if (!set) return { mode: 'none', set: null }
  return { mode: set.resolution === 'month_end' ? 'month' : 'override', set }
}

/** 權益能不能指定給這個帳戶的交易／當商家預設權益：帳戶在依消費當天的組裡，且權益屬於該組。 */
export function isBenefitAllowedFor(
  accountId: string | null | undefined,
  benefitId: string | null | undefined,
  benefitSets: readonly BenefitSet[] | null | undefined,
): boolean {
  if (!benefitId) return false
  const field = benefitFieldFor(accountId, benefitSets)
  return field.mode === 'override' && field.set.benefits.some((b) => b.id === benefitId)
}

// === 商家帶入 ===

export type BenefitDefaultMerchant = Pick<Merchant, 'default_account_id' | 'default_wallet_id'> &
  Partial<Pick<Merchant, 'default_benefit_id'>>

export interface MerchantDefaults {
  account_id: string | null
  wallet_id: string | null
  /** 只有對預設帳戶仍合法時才有值 */
  benefit_id: string | null
}

/**
 * 商家的帳戶、行動支付、預設權益（三者一組）。預設權益已不合法（帳戶換了組、權益被刪）時不帶。
 * 選商家時用來填表單；表單仍以 `resolveWalletDefault`／`resolveTransactionBenefit` 為準。
 */
export function merchantDefaultsFor(
  merchant: BenefitDefaultMerchant,
  benefitSets: readonly BenefitSet[] | null | undefined,
): MerchantDefaults {
  const accountId = merchant.default_account_id ?? null
  const benefitId = merchant.default_benefit_id ?? null
  return {
    account_id: accountId,
    wallet_id: merchant.default_wallet_id ?? null,
    benefit_id: isBenefitAllowedFor(accountId, benefitId, benefitSets) ? benefitId : null,
  }
}

// === 記帳表單：使用者的手動選擇 ===

/**
 * 使用者手動選的權益，記下當時的帳戶；null = 沒動過（照商家預設／當月權益）。
 * `benefitId: null` = 刻意選「不指定」。
 * `prefilled: true` = 不是使用者選的，是帶入的預設（發票匯入 match 回應的 `benefit_id`）：
 * 只在 `override` 模式生效、權益已不合法時視同沒動過，`month` 模式一律忽略（不會誤改當月權益）。
 */
export type BenefitDraft = { accountId: string; benefitId: string | null; prefilled?: true } | null

export type BenefitDraftAction =
  | { type: 'pick'; accountId: string; benefitId: string | null }
  /** 換卡：選擇只對原本那張卡有效 → 清空 */
  | { type: 'account_changed'; accountId: string | null | undefined }
  | { type: 'reset' }

export function benefitDraftReducer(draft: BenefitDraft, action: BenefitDraftAction): BenefitDraft {
  switch (action.type) {
    case 'pick':
      return { accountId: action.accountId, benefitId: action.benefitId }
    case 'account_changed':
      return draft && draft.accountId === action.accountId ? draft : null
    case 'reset':
      return null
  }
}

/** 新增時帶入的預設：發票匯入 `InvoiceMatchResult` 的 `account_id`／`benefit_id`（或表單的 defaultValues）。 */
export interface BenefitPrefill {
  account_id?: string | null
  benefit_id?: string | null
}

/**
 * 新增 → null；編輯 → 以交易原本的指定權益（含 null）當作手動選擇，不再帶入商家預設。
 * 新增且有 `prefill`（帳戶與權益都有值）→ 帶入的預設（`prefilled`），例如發票匯入：
 * `useReducer(benefitDraftReducer, undefined, () => initialBenefitDraft(editing, matchDefaults))`。
 */
export function initialBenefitDraft(
  tx: (Pick<Transaction, 'account_id'> & Partial<Pick<Transaction, 'benefit_id'>>) | null | undefined,
  prefill?: BenefitPrefill | null,
): BenefitDraft {
  if (tx) return { accountId: tx.account_id, benefitId: tx.benefit_id ?? null }
  if (prefill?.account_id && prefill.benefit_id) {
    return { accountId: prefill.account_id, benefitId: prefill.benefit_id, prefilled: true }
  }
  return null
}

// === 記帳表單：欄位狀態 ===

export interface ResolveTransactionBenefitArgs {
  accountId: string | null | undefined
  merchant: BenefitDefaultMerchant | null | undefined
  benefitSets: readonly BenefitSet[] | null | undefined
  draft: BenefitDraft
  /** `month` 模式：`useMonthBenefit` 的 `benefit_id`（載入中 undefined） */
  monthBenefitId?: string | null
  /**
   * `override` 模式灰字用的「依切換紀錄」權益；省略（undefined）時用權益組的目前權益；
   * null = 消費當天沒有切換紀錄（灰字 `SWITCH_BENEFIT_NONE_PLACEHOLDER`）。
   * 新增或改了帳戶／日期 → `switchBenefitOn(switches, occurred_at)`；
   * 編輯且帳戶、日期都沒改 → 交易詳細 `benefit`（source = switch）的 id。
   */
  switchBenefitId?: string | null
  /** 交易日期所在月份（`YYYY-MM`，`benefitMonthOf`）；`month` 模式用來判斷未來月份。省略 → 不鎖。 */
  month?: string
  /** 測試用；預設現在（裝置本地時間） */
  today?: Date
}

export interface TransactionBenefitState {
  mode: BenefitFieldMode
  set: BenefitSet | null
  /** 下拉目前的值 */
  value: string | null
  /** `override` 且沒選時的灰字「依切換紀錄：X」；其他情況 null */
  placeholder: string | null
  /**
   * 交易 body 的 `benefit_id`：`override` → 選的值或 null；`none` → null（換到沒有組的卡時清掉）；
   * `month` → undefined（不送，依月底的卡只能走 month-benefit 端點）。
   */
  payloadBenefitId: string | null | undefined
  /** `month` 模式且改了當月權益 → 存完交易後要 PUT 的內容；否則 null */
  monthChange: { setId: string; benefitId: string } | null
  /**
   * `month` 模式且交易在未來月份 → false：後端不能設定未來月份的當月權益（400），
   * 下拉要停用並顯示 `FUTURE_MONTH_BENEFIT_NOTE`，`monthChange` 一律 null。其他情況 true。
   */
  monthEditable: boolean
}

export function resolveTransactionBenefit({
  accountId,
  merchant,
  benefitSets,
  draft,
  monthBenefitId,
  switchBenefitId,
  month: txMonth,
  today,
}: ResolveTransactionBenefitArgs): TransactionBenefitState {
  const field = benefitFieldFor(accountId, benefitSets)
  if (field.mode === 'none') {
    return {
      mode: 'none',
      set: null,
      value: null,
      placeholder: null,
      payloadBenefitId: null,
      monthChange: null,
      monthEditable: true,
    }
  }
  const { set } = field
  const inSet = (id: string | null | undefined): id is string => !!id && set.benefits.some((b) => b.id === id)
  const forAccount = draft && draft.accountId === accountId ? draft : null
  // 帶入的預設：依月底的卡忽略；權益已不合法時視同沒動過（回到商家預設）。
  const picked =
    forAccount && (!forAccount.prefilled || (field.mode === 'override' && inSet(forAccount.benefitId)))
      ? forAccount
      : null

  if (field.mode === 'month') {
    const month = inSet(monthBenefitId) ? monthBenefitId : null
    // 未來月份：只顯示目前判定的權益，不接受選擇、不改當月權益
    const monthEditable = !txMonth || !isFutureBenefitMonth(txMonth, today)
    const value = monthEditable && picked && inSet(picked.benefitId) ? picked.benefitId : month
    // 當月權益還在載入（undefined）時不判定為變更，避免誤跳確認
    const monthChange =
      monthEditable && value && monthBenefitId !== undefined && value !== month
        ? { setId: set.id, benefitId: value }
        : null
    return { mode: 'month', set, value, placeholder: null, payloadBenefitId: undefined, monthChange, monthEditable }
  }

  let value: string | null
  if (picked) value = inSet(picked.benefitId) ? picked.benefitId : null
  else if (merchant?.default_account_id === accountId && inSet(merchant?.default_benefit_id)) {
    value = merchant.default_benefit_id ?? null
  } else value = null

  const fallbackId = switchBenefitId !== undefined ? switchBenefitId : set.current_benefit_id
  const fallbackName = set.benefits.find((b) => b.id === fallbackId)?.name
  let placeholder: string | null = null
  if (value == null) {
    if (fallbackName) placeholder = formatSwitchBenefitPlaceholder(fallbackName)
    else if (!fallbackId) placeholder = SWITCH_BENEFIT_NONE_PLACEHOLDER
  }
  return {
    mode: 'override',
    set,
    value,
    placeholder,
    payloadBenefitId: value,
    monthChange: null,
    monthEditable: true,
  }
}

/**
 * 依消費當天的卡在 `date`（使用者輸入的消費日 `YYYY-MM-DD`）判定的權益：
 * `effective_on <= date` 的最後一筆切換紀錄；沒有 → null；切換紀錄還在載入（undefined）→ undefined。
 * 只比日曆日字串（前 10 碼），不經 `Date`，避免時區誤差；不依賴清單順序。
 */
export function switchBenefitOn(
  switches: readonly Pick<BenefitSwitch, 'benefit_id' | 'effective_on'>[] | null | undefined,
  date: string,
): string | null | undefined {
  if (!switches) return undefined
  const day = date.slice(0, 10)
  let best: Pick<BenefitSwitch, 'benefit_id' | 'effective_on'> | null = null
  for (const sw of switches) {
    const on = sw.effective_on.slice(0, 10)
    if (on <= day && (!best || on > best.effective_on.slice(0, 10))) best = sw
  }
  return best ? best.benefit_id : null
}

/** `month`（`YYYY-MM`）晚於今天（裝置本地時間）所在的月份：後端不能設定這個月的當月權益。 */
export function isFutureBenefitMonth(month: string, today: Date = new Date()): boolean {
  const y = today.getFullYear()
  const m = String(today.getMonth() + 1).padStart(2, '0')
  return month > `${y}-${m}`
}

// === 商家表單 ===

export interface MerchantDefaultBenefitState {
  /** 只有預設帳戶屬於依消費當天的權益組時顯示「預設權益」 */
  showField: boolean
  /** 選項來源（showField 時有值） */
  set: BenefitSet | null
  /** 修正後的預設權益：不合法就清空（送出時用這個值） */
  value: string | null
}

/** 商家表單換預設帳戶時：預設權益不合法就清空；依月底的卡或沒有權益組時不提供欄位。 */
export function resolveMerchantDefaultBenefit(
  defaultAccountId: string | null | undefined,
  defaultBenefitId: string | null | undefined,
  benefitSets: readonly BenefitSet[] | null | undefined,
): MerchantDefaultBenefitState {
  const field = benefitFieldFor(defaultAccountId, benefitSets)
  if (field.mode !== 'override') return { showField: false, set: null, value: null }
  return {
    showField: true,
    set: field.set,
    value: isBenefitAllowedFor(defaultAccountId, defaultBenefitId, benefitSets) ? defaultBenefitId! : null,
  }
}

export interface MerchantBenefitGroupHint {
  /** 預設權益的名稱，例如「樂饗購」 */
  benefitName: string
  /** 該權益的有效方案指定、商家還沒加入的群組（照群組清單順序）；可一鍵加入 */
  suggestedGroups: MerchantGroup[]
}

export interface MerchantBenefitGroupHintInput {
  /** 編輯中的商家；新增時沒有（方案直接指定商家只能在編輯時比對） */
  merchantId?: string | null
  defaultAccountId: string | null | undefined
  defaultBenefitId: string | null | undefined
  /** 表單上目前勾選的所屬群組 */
  groupIds: readonly string[] | null | undefined
  /** `resolveMerchantDefaultBenefit(...).set` */
  benefitSet: BenefitSet | null | undefined
  plans: readonly RewardPlan[] | null | undefined
  groups: readonly MerchantGroup[] | null | undefined
  today?: Date
}

/**
 * 商家表單選了預設權益、但商家不在該權益任何一條方案的指定商家（含群組）裡時，提示「不會算加碼」。
 * 只看今天有效、掛著預設帳戶、且有指定商家或群組的方案；該權益的方案都不限商家（例如固定回饋）就不提示。
 * 被方案排除的不算涵蓋。資料還沒載入時回 null（不提示）。
 */
export function merchantBenefitGroupHint(input: MerchantBenefitGroupHintInput): MerchantBenefitGroupHint | null {
  const { merchantId, defaultAccountId, defaultBenefitId, benefitSet, plans, groups } = input
  if (!defaultAccountId || !defaultBenefitId || !benefitSet || !plans || !groups) return null
  const benefit = benefitSet.benefits.find((b) => b.id === defaultBenefitId)
  if (!benefit) return null

  const todayStr = localDateString(input.today ?? new Date())
  const selected = new Set(input.groupIds ?? [])
  const designating = plans.filter((p) =>
    p.benefit_id === defaultBenefitId
    && p.account_ids.includes(defaultAccountId)
    && (!p.starts_on || p.starts_on.slice(0, 10) <= todayStr)
    && (!p.ends_on || p.ends_on.slice(0, 10) >= todayStr)
    && (p.merchant_ids.length > 0 || p.merchant_group_ids.length > 0),
  )
  if (designating.length === 0) return null

  const hits = (merchantIds: readonly string[], groupIds: readonly string[]) =>
    (!!merchantId && merchantIds.includes(merchantId)) || groupIds.some((g) => selected.has(g))
  const covered = designating.some((p) =>
    hits(p.merchant_ids, p.merchant_group_ids) && !hits(p.excluded_merchant_ids, p.excluded_merchant_group_ids),
  )
  if (covered) return null

  const suggestedIds = new Set(designating.flatMap((p) => p.merchant_group_ids).filter((g) => !selected.has(g)))
  // 沿用 `GET /merchant-groups` 的順序（後端已依名稱排序）
  const suggestedGroups = groups.filter((g) => suggestedIds.has(g.id))
  return { benefitName: benefit.name, suggestedGroups }
}

/** 「這家不在「樂饗購」方案指定的通路，刷這家不會算加碼。」 */
export function formatMerchantBenefitGroupHint(hint: MerchantBenefitGroupHint): string {
  return `這家不在「${hint.benefitName}」方案指定的通路，刷這家不會算加碼。`
}

function localDateString(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 當月權益的月份（`YYYY-MM`），取自 `occurred_at` 前 7 碼（同 `recentTransactions` 的日期慣例）。 */
export function benefitMonthOf(occurredAt: string): string {
  return occurredAt.slice(0, 7)
}

// === 文案 ===

export const TRANSACTION_BENEFIT_SOURCE_LABELS: Readonly<Record<TransactionBenefitSource, string>> = {
  manual: '手動指定',
  switch: '依切換紀錄',
  month: '當月權益',
}

/** `override` 模式：消費當天之前沒有任何切換紀錄（權益組還沒設定權益、或消費日早於第一筆紀錄）。 */
export const SWITCH_BENEFIT_NONE_PLACEHOLDER = '尚未設定切換紀錄'

/** `month` 模式、交易在未來月份：當月權益下拉停用時的說明。 */
export const FUTURE_MONTH_BENEFIT_NOTE = '未來月份的權益到時再設定'

/** 當月權益存檔第二步失敗（交易已存）。 */
export const MONTH_BENEFIT_SAVE_FAILED = '交易已存，當月權益未更新'

/** 「依切換紀錄：玩數位」。 */
export function formatSwitchBenefitPlaceholder(benefitName: string): string {
  return `依切換紀錄：${benefitName}`
}

/** 交易詳細：「樂饗購（手動指定）」「玩數位（依切換紀錄）」「任意選（當月權益）」；沒有權益 → null。 */
export function formatTransactionBenefit(benefit: TransactionBenefit | null | undefined): string | null {
  if (!benefit) return null
  return `${benefit.name}（${TRANSACTION_BENEFIT_SOURCE_LABELS[benefit.source] ?? benefit.source}）`
}

export interface MonthBenefitConfirmArgs {
  /** `YYYY-MM` */
  month: string
  /** 權益組（卡）名稱 */
  cardName: string
  benefitName: string
  /** `MonthBenefit.transaction_count` */
  transactionCount: number
  /** `monthBenefitSpillsOver` 的結果：之後的月份也會一起變 */
  spillsOver?: boolean
}

/**
 * 改過去月份、而該月原本判定不出權益時，切換紀錄記不了「沒有權益」，
 * 補不回換回紀錄，之後的月份到下一筆既有紀錄前都會一起變（spec Known Limitations）。
 */
export function monthBenefitSpillsOver(month: string, currentBenefitId: string | null | undefined, today: Date = new Date()): boolean {
  if (currentBenefitId) return false
  const y = today.getFullYear()
  const m = String(today.getMonth() + 1).padStart(2, '0')
  return month < `${y}-${m}`
}

/**
 * 「這會把 12 月整月的 Unicard 權益改成 UP 選，影響當月 14 筆交易」；
 * spillsOver 時再加「之前沒有切換紀錄，11 月起到下一筆切換紀錄前也會套用 UP 選」。
 */
export function formatMonthBenefitConfirm({ month, cardName, benefitName, transactionCount, spillsOver }: MonthBenefitConfirmArgs): string {
  const m = Number(month.slice(5, 7))
  const base = `這會把 ${m} 月整月的 ${cardName} 權益改成 ${benefitName}，影響當月 ${transactionCount} 筆交易`
  if (!spillsOver) return base
  const next = m === 12 ? 1 : m + 1
  return `${base}。之前沒有切換紀錄，${next} 月起到下一筆切換紀錄前也會套用 ${benefitName}`
}

/** 權益組存檔前：「將清除 5 筆交易的指定權益、2 個商家的預設權益」；都是 0 → null（不提示）。 */
export function formatBenefitClearPreview(cleared: BenefitSetCleared | null | undefined): string | null {
  if (!cleared) return null
  const parts: string[] = []
  if (cleared.transactions > 0) parts.push(`${cleared.transactions} 筆交易的指定權益`)
  if (cleared.merchants > 0) parts.push(`${cleared.merchants} 個商家的預設權益`)
  return parts.length ? `將清除 ${parts.join('、')}` : null
}

/** 刪除權益被擋：「有 3 筆交易指定了這個權益」。 */
export function formatBenefitInUseByTransactions(count: number): string {
  return `有 ${count} 筆交易指定了這個權益`
}

/** 409 錯誤裡的 `transaction_count`（刪除有交易指定的權益）；其他錯誤或沒帶 → 0。 */
export function getConflictTransactionCount(err: unknown): number {
  if (!(err instanceof ApiError) || err.code !== 409) return 0
  const pick = (src: unknown) => (src as { transaction_count?: unknown } | null | undefined)?.transaction_count
  const n = pick(err.data) ?? pick(err.body)
  return typeof n === 'number' && n > 0 ? n : 0
}
