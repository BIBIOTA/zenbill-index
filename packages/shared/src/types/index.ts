import type { TransactionBenefit } from './rewardPlan.ts'
import type { AgentTokenKind } from '../utils/agentScopes.ts'

// === Auth ===
export interface User {
  id: string
  email: string
}

// === Account ===
export type AccountType = 'BANK' | 'CREDIT' | 'CASH' | 'CRYPTO' | 'STOCK'

export type StockMarket = 'TW' | 'US'

/** 卡別（卡片組織）；帳戶的 `card_network` 為 null 表示不知道（見 `CARD_NETWORKS`、`cardNetworkLabel`）。 */
export type CardNetwork = 'visa' | 'mastercard' | 'jcb' | 'amex' | 'unionpay'

export interface Account {
  id: string
  user_id: string
  name: string
  type: AccountType
  currency: string
  balance: number
  bank_id: string | null
  passbook_number: string
  closing_day: number | null
  payment_due_day: number | null
  auto_pay_from_id: string | null
  auto_pay_enabled: boolean
  /** 預設行動支付：新增交易時由前端表單帶入；後端不會自動帶入。null = 無 */
  default_wallet_id: string | null
  /** 卡別；null = 不知道（商家「不收的卡」的卡別維度不擋這個帳戶）。舊回應沒有時視為 null */
  card_network?: CardNetwork | null
  // Stock fields (only meaningful for STOCK accounts)
  stock_symbol: string
  stock_market: StockMarket | ''
  shares_held: number
  avg_cost_price: number
  last_price: number
  previous_close_price: number | null
  day_change: number | null
  day_change_percent: number | null
  last_price_at: string | null
  archived_at: string | null
  created_at: string
  updated_at: string
}

// Returned in `data.reasons` of the 409 response when archive / delete is blocked.
export type AccountBlockReasonCode =
  | 'NON_ZERO_BALANCE'
  | 'NON_ZERO_SHARES'
  | 'AUTO_PAY_ENABLED'
  | 'AUTO_PAY_SOURCE'
  | 'MERCHANT_DEFAULT'
  | 'TPASS_LINKED'
  | 'NOT_ARCHIVED'
  | 'HAS_TRANSACTIONS'

export interface AccountBlockReason {
  code: AccountBlockReasonCode
  message: string
}

export interface CreateAccountInput {
  name: string
  type: AccountType
  currency?: string
  balance?: number
  bank_id?: string
  passbook_number?: string
  closing_day?: number
  payment_due_day?: number
  auto_pay_from_id?: string
  auto_pay_enabled?: boolean
  /** 預設行動支付；null 清空 */
  default_wallet_id?: string | null
  /** 卡別；null 清除，不送則不動 */
  card_network?: CardNetwork | null
  // Stock fields (used when type === 'STOCK')
  stock_symbol?: string
  stock_market?: StockMarket
  price_per_share?: number
  from_account_id?: string
}

// === Stock ===
export interface BuyStockInput {
  stock_symbol: string
  stock_market: StockMarket
  stock_name?: string
  shares: number
  price_per_share: number
  from_account_id?: string
  account_id?: string
}

export interface SellStockInput {
  account_id: string
  shares: number
  price_per_share: number
  to_account_id?: string
}

export interface StockSearchResult {
  symbol: string
  name: string
  market: StockMarket
}

// === Transaction ===
export type TransactionType = 'EXPENSE' | 'INCOME' | 'TRANSFER' | 'SETTLEMENT'

export interface Transaction {
  id: string
  user_id: string
  account_id: string
  target_account_id: string | null
  type: TransactionType
  amount: number
  occurred_at: string
  category_id: string | null
  merchant_id: string | null
  /** 付款用的行動支付；null = 沒有（例如實體卡刷卡） */
  wallet_id: string | null
  /** 行動支付摘要（列表也會帶）；`wallet_id` 為 null 時是 null */
  wallet: WalletSummary | null
  /**
   * 指定權益：只有依消費當天的權益組會有值，覆蓋這一筆的判定（不動切換紀錄）。
   * null = 依切換紀錄。列表、建立、更新的回應一律帶這個欄位。
   */
  benefit_id: string | null
  invoice_id: string | null
  note: string
  original_amount: number | null
  original_currency: string | null
  exchange_rate: number | null
  billing_period_deferred: boolean
  /** 消費國家覆寫（ISO 3166-1 alpha-2）；null = 依推導 */
  country_override?: string | null
  /** 推導後的消費國家：覆寫 → 商家預設國家 → 原幣別 → 帳戶幣別 → TW；推不出時 null */
  spending_country?: string | null
  /** false = 外幣交易推不出國家（仍算海外） */
  spending_country_known?: boolean
  /** Who wrote this row: 'user' or 'agent'. Absent on responses predating agent tokens. */
  created_by_actor?: string
  /** Who last edited this row: 'user' or 'agent'; '' when never edited. */
  updated_by_actor?: string
  /** 建立這筆的 agent grant 與其擁有者；人記的、或早於這個欄位的列是 null／不帶。個人交易的 `owner_nickname` 一律 null。 */
  created_by_agent?: CreatedByAgent | null
  running_balance?: number
  settled_at?: string | null
  created_at: string
  updated_at: string
  // Preloaded relationships (optional)
  merchant?: Merchant
  category?: Category
  account?: Account
  // Only on the single-transaction read (GET /transactions/:id), and only when
  // this transaction belongs to a shared expense. Deleting the transaction
  // deletes that shared expense too; editing it does not propagate.
  linked_shared_expense?: LinkedSharedExpense
}

/**
 * `GET /transactions/:id` 的回應：多了這筆算在哪個權益與來源（列表不帶）。
 * 帳戶不在任何權益組、或判定不出來（尚無切換紀錄）時 `benefit` 為 null。
 */
export interface TransactionDetail extends Transaction {
  benefit?: TransactionBenefit | null
}

export interface LinkedSharedExpense {
  id: string
  ledger_name: string
  settled: boolean
}

export interface CreateTransactionInput {
  account_id: string
  target_account_id?: string
  type: TransactionType
  amount: number
  occurred_at: string
  category_id?: string
  merchant_id?: string
  /** 付款用的行動支付；null 清空。後端不會自動帶入帳戶的預設行動支付 */
  wallet_id?: string | null
  invoice_id?: string
  note?: string
  original_amount?: number
  original_currency?: string
  exchange_rate?: number
  /** 消費國家覆寫；null 清除覆寫 */
  country_override?: string | null
  /**
   * 指定權益（只能是依消費當天權益組的權益，否則 400；依月底的卡改走 month-benefit 端點）。
   * PUT：有給就取代、null 清除、沒給不動。後端不會自動帶入商家預設權益。
   */
  benefit_id?: string | null
}

// === Invoice ===
export type InvoiceStatus = 'PENDING' | 'PROCESSED' | 'IGNORED'

export interface InvoiceItem {
  item: string
  quantity: string
  unitPrice: string
  amount: string
  sequenceNumber: string
}

export interface Invoice {
  id: string
  invoice_number: string
  invoice_date: string
  seller_name: string
  total_amount: number
  status: InvoiceStatus
  raw_details: { Details?: InvoiceItem[] } | null
  created_at: string
  updated_at: string
}

// === Invoice Match ===
export interface InvoiceMatchResult {
  matched: boolean
  merchant_id?: string
  merchant_name?: string
  category_id?: string
  category_name?: string
  account_id?: string
  account_name?: string
  /**
   * 商家預設權益：有帶入預設帳戶（`account_id`）且該權益對這個帳戶仍合法時才有值，否則 null。
   * 用 match 結果建交易時當 `benefit_id` 送出（後端不會自動帶入）；表單用
   * `initialBenefitDraft(undefined, { account_id, benefit_id })` 帶入。
   */
  benefit_id?: string | null
}

// === Category ===
export type CategoryType = 'EXPENSE' | 'INCOME'

export interface Category {
  id: string
  name: string
  type: CategoryType
  icon: string
  parent_id: string | null
  children: Category[]
  created_at: string
}

export interface CreateCategoryInput {
  name: string
  type: CategoryType
  icon?: string
  parent_id?: string
}

// === Merchant ===
export interface Merchant {
  id: string
  user_id: string
  name: string
  default_category_id: string | null
  default_account_id: string | null
  /** 商家預設消費國家（ISO 3166-1 alpha-2） */
  default_country?: string | null
  /** 商家預設行動支付；和 `default_account_id` 成組帶入（見 `resolveWalletDefault`） */
  default_wallet_id: string | null
  /**
   * 商家預設權益；只在預設帳戶屬於依消費當天的權益組時有值，和帳戶、行動支付成組帶入
   * （見 `merchantDefaultsFor`）。列表、建立、更新的回應一律帶這個欄位。
   */
  default_benefit_id: string | null
  /** 所屬通路群組 */
  group_ids: string[]
  /** 收款支付：null = 未設定（沿用群組，見 `resolveAcceptedWallets`）；[] = 只收實體卡 */
  accepted_wallet_ids?: string[] | null
  /** 不收的卡：null = 未設定（沿用群組，見 `resolveCardExclusions`）；空物件 = 設了但全部都收 */
  card_exclusions?: CardExclusions | null
  created_at: string
  updated_at: string
}

export interface CreateMerchantInput {
  name: string
  /** 更新時 null 代表清除 */
  default_category_id?: string | null
  /** 更新時 null 代表清除 */
  default_account_id?: string | null
  /** null 清除預設國家 */
  default_country?: string | null
  /** 商家預設行動支付；null 清除 */
  default_wallet_id?: string | null
  /**
   * 商家預設權益；需有預設帳戶且屬於其依消費當天權益組，否則 400。null 清除。
   * PUT 改了預設帳戶、沒給這欄且原值已不合法 → 後端自動清空。
   */
  default_benefit_id?: string | null
  /** 所屬通路群組；PUT 有給就整筆取代，沒給不動 */
  group_ids?: string[]
  /** 收款支付；null 清除設定、[] 只收實體卡，不送則不動。agent 帶這欄 → 403 */
  accepted_wallet_ids?: string[] | null
  /**
   * 不收的卡；null 清除設定（沿用群組）、空物件 = 全部都收，不送則不動（POST 不送 = 未設定）。
   * 支付不是自己的、銀行不存在、卡別不在列舉內 → 400；agent 帶這欄（不論值）→ 403
   */
  card_exclusions?: CardExclusions | null
}

// === 不收的卡（商家、通路群組）===

/** 這個支付不收的卡；`bank_ids`、`card_networks` 至少一個非空。同一個 `wallet_id` 只能出現一次。 */
export interface WalletCardExclusions {
  wallet_id: string
  bank_ids: string[]
  card_networks: CardNetwork[]
}

/**
 * 商家或通路群組「不收的卡」。商家層（`bank_ids`、`card_networks`）擋實體卡與感應支付；
 * `wallets` 是「這個支付不收的卡」，只擋綁在那個支付上的組合。三個都空 = 設了但全部都收。
 */
export interface CardExclusions {
  bank_ids: string[]
  card_networks: CardNetwork[]
  wallets: WalletCardExclusions[]
}

// === Wallet（行動支付）===

/**
 * 行動支付種類：`contactless` 感應支付（Apple Pay 這類，等同刷實體卡，受商家「不收的卡」影響）；
 * `scan` 掃碼支付（LINE Pay 這類，只受「這個支付不收的卡」影響）。舊回應沒有時視為 `scan`（見 `walletKind`）。
 */
export type WalletKind = 'scan' | 'contactless'

/** 使用者自己管理的行動支付清單（`GET /wallets`，依 `sort_order`、`name` 排序）。 */
export interface Wallet {
  id: string
  /** 同一使用者不可重複，最長 50 字 */
  name: string
  sort_order: number
  /** 感應或掃碼；舊回應沒有時視為 `scan` */
  kind?: WalletKind
  /** 用到這個行動支付的交易筆數（刪除確認用） */
  transaction_count: number
  /** 指定或排除這個行動支付的方案條數（刪除確認用） */
  plan_count: number
  created_at: string
  updated_at: string
}

/** 交易回應內嵌的行動支付摘要。 */
export interface WalletSummary {
  id: string
  name: string
}

/** `POST /wallets` 與 `PUT /wallets/:id` 的 body；名稱重複時回 409。 */
export interface WalletInput {
  name: string
  /** POST 不送時後端預設 `scan`；PUT 不送則不動 */
  kind?: WalletKind
}

// === MerchantRule ===
export type MatchType = 'EXACT' | 'CONTAINS' | 'REGEX'

export interface MerchantRule {
  id: string
  merchant_id: string
  keyword: string
  match_type: MatchType
  priority: number
  created_at: string
}

export interface CreateMerchantRuleInput {
  merchant_id: string
  keyword: string
  match_type: MatchType
  priority: number
}

// === Bank ===
export interface Bank {
  id: string
  code: string
  name: string
  short_name: string
  created_at: string
}

// === EInvoice Credentials ===
export interface SyncProgress {
  new: number
  skipped: number
  failed: number
}

export interface EInvoiceCredentialStatus {
  bound: boolean
  last_synced_at: string | null
  sync_status: string | null
  sync_error: string | null
  sync_progress: SyncProgress | null
}

// === API Response wrappers ===
export interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

export interface PaginatedResponse<T> {
  code: number
  message: string
  data: T[]
  pagination: {
    page: number
    page_size: number
    total: number
    total_pages: number
  }
}

// === Transaction Stats ===
export interface MonthlySummary {
  month: string
  expense: number
  income: number
}

export interface CategorySummary {
  category_id: string | null
  category_name: string
  total: number
}

/** 本月某一非台幣幣別的支出與收入（非股票帳戶）。 */
export interface CurrencyMonthSummary {
  currency: string
  expense: number
  income: number
}

/** 本月至今 vs 上月同期的台幣支出。 */
export interface MTDComparison {
  current_mtd_expense: number
  previous_mtd_expense: number
}

export interface TransactionStats {
  monthly: MonthlySummary[]
  current_month_categories: CategorySummary[]
  /** 舊版後端沒有此欄位；讀取請用 `otherCurrencyAmounts()`。 */
  current_month_other_currencies?: CurrencyMonthSummary[]
  /** 舊版後端沒有此欄位；缺少時不顯示同期比較。 */
  mtd_comparison?: MTDComparison
}

// === Net Asset Trend ===
export interface MonthlyNetAsset {
  month: string
  net_asset: number
}

/**
 * `GET /accounts/credit-card-dues` 的單筆：已結帳、尚未過繳款日的信用卡上期帳單。
 * 日期皆為 `YYYY-MM-DD`。後端依 `due_date` 升冪排序。
 */
export interface CreditCardDue {
  account_id: string
  name: string
  currency: string
  /** 上期帳單週期起日（含） */
  cycle_start: string
  /** 上期帳單週期迄日＝結帳日（含） */
  cycle_end: string
  /** 繳款截止日；有帳單且帳單印有繳款日時用帳單的，否則依 `payment_due_day` 推算 */
  due_date: string
  /**
   * 上期應繳總額：有帳單時是帳單上的數字（確定），否則是 `本期消費 + 結轉`（預估）。
   * 見 `amount_due_source`。
   */
  amount_due: number
  /** `amount_due` 的來源：`statement`＝確定（有帳單）、`estimate`＝預估 */
  amount_due_source: CreditCardAmountDueSource
  /** 帳單上的最低應繳；沒有帳單或帳單沒填時為 null */
  minimum_due: number | null
  /** 結帳日次日起轉入此卡的 TRANSFER 加總 */
  amount_paid: number
  auto_pay_enabled: boolean
}

/** 應繳總額的來源：`statement`＝確定（以帳單為準）、`estimate`＝預估（本期消費 + 結轉）。 */
export type CreditCardAmountDueSource = 'statement' | 'estimate'

/** 帳單是怎麼寫進來的：`manual`＝App/Web 手動填寫、`skill`＝匯入 skill、`agent`＝agent 透過 MCP 存入。 */
export type CreditCardStatementSource = 'manual' | 'skill' | 'agent'

/**
 * 帳單原始欄位（`credit_card_statements` 一列）。日期皆為 `YYYY-MM-DD`，金額是儲存值。
 * `cycle_end` 是 ZenBill 依 `closing_day` 算出的週期結束日，不是銀行印的結帳日（那是 `statement_date`）。
 */
export interface CreditCardStatement {
  id: string
  cycle_end: string
  /** 本期應繳總額 */
  amount_due: number
  minimum_due: number | null
  /** 銀行印的繳款截止日；有值時覆蓋 `payment_due_day` 推算的日期 */
  due_date: string | null
  /** 銀行印的結帳日，只用來顯示 */
  statement_date: string | null
  previous_balance: number | null
  payments_credited: number | null
  new_charges: number | null
  source: CreditCardStatementSource
  note: string | null
  /** RFC3339 */
  created_at: string
  /** RFC3339 */
  updated_at: string
}

/**
 * `GET /accounts/:id/statements/:cycle_end` 與 `GET /accounts/:id/statements/latest-closed` 的 `data`，
 * PUT 也回傳同一格式。日期皆為 `YYYY-MM-DD`。
 */
export interface CreditCardStatementView {
  account_id: string
  currency: string
  /** 週期起日（含） */
  cycle_start: string
  /** 週期結束日（含），ZenBill 依 `closing_day` 算出 */
  cycle_end: string
  /** 今天（Asia/Taipei）晚於 `cycle_end`；未結帳的期數前端只用 `cycle_net` */
  is_closed: boolean
  /** 繳款截止日：帳單的 `due_date`，沒有時依 `payment_due_day` 推算 */
  due_date: string
  /** 本期消費（EXPENSE − INCOME − SETTLEMENT，套用延到下期，TRANSFER 不計） */
  cycle_net: number
  /** 結轉：前一期帳單應繳 − 前一期繳款期間已繳；前一期沒有帳單時為 0。可為負（溢繳） */
  carryover: number
  /** 預估應繳＝`cycle_net + carryover` */
  estimated_amount_due: number
  /** 應繳總額：有帳單時是帳單數字，否則等於 `estimated_amount_due` */
  amount_due: number
  amount_due_source: CreditCardAmountDueSource
  /** 本期繳款期間（`cycle_end` 次日到下一個 `cycle_end`）轉入此卡的 TRANSFER 加總 */
  amount_paid: number
  /** `amount_due − amount_paid`；≤ 0 表示已繳清或溢繳 */
  remaining: number
  /** 有帳單時是 `statement.amount_due − estimated_amount_due`，否則為 null。≠ 0 是對帳訊號 */
  diff: number | null
  /** 帳單原始欄位；沒有帳單時為 null */
  statement: CreditCardStatement | null
}

/**
 * `PUT /accounts/:id/statements/:cycle_end` 的 body。`amount_due` 必填，其他選填且可為 null
 * （null＝清空該欄）。`source` 由後端固定為 `manual`，不用送。
 */
export interface CreditCardStatementInput {
  amount_due: number
  minimum_due?: number | null
  /** `YYYY-MM-DD` */
  due_date?: string | null
  /** `YYYY-MM-DD` */
  statement_date?: string | null
  previous_balance?: number | null
  payments_credited?: number | null
  new_charges?: number | null
  note?: string | null
}

// === Shared Ledger ===
export type SplitMethod = 'EQUAL' | 'FULL_OWNER' | 'FULL_PARTNER' | 'CUSTOM'
export type ExpenseCategory = 'food' | 'transport' | 'accommodation' | 'ticket' | 'supplies' | 'settlement' | 'other'

export interface SharedLedger {
  id: string
  name: string
  currency: string
  owner_id: string
  partner_id: string | null
  partner_name: string
  owner_aliases: string[]
  partner_aliases: string[]
  google_sheet_id: string
  sync_enabled: boolean
  has_google_credential: boolean
  /** 封存時間（RFC3339）；null 或缺欄位（舊後端）都是未封存，用 `isSharedLedgerArchived` 判斷。 */
  archived_at?: string | null
  /** 封存者的 user id，和 `archived_at` 同時有值或同時為空。 */
  archived_by?: string | null
  created_at: string
  updated_at: string
  owner?: User
  partner?: User
}

export interface CreateSharedLedgerInput {
  name: string
  partner_name: string
  currency?: string
  google_sheet_id?: string
}

export interface UpdateSharedLedgerInput {
  name?: string
  currency?: string
  google_sheet_id?: string
  sync_enabled?: boolean
  google_credential_json?: string
  owner_aliases?: string[]
  partner_aliases?: string[]
}

/** 共同支出分類，與後端 `domain.ExpenseCategory` 一致。 */
export type SharedExpenseCategory =
  | 'food'
  | 'transport'
  | 'accommodation'
  | 'ticket'
  | 'supplies'
  | 'settlement'
  | 'other'

/** 支出列表篩選條件（以「方」為單位篩付款人）。全部選填，彼此 AND。 */
export interface SharedExpenseFilters {
  /** 只比對 description；去掉前後空白後為空視為沒有條件。 */
  q?: string
  category?: SharedExpenseCategory
  payer?: 'owner' | 'partner'
  /** 完全比對原字串。 */
  partner_payment_method?: string
}

/** 所有符合條件紀錄的筆數與 total_amount 合計（與分頁無關）。 */
export interface SharedExpenseListSummary {
  count: number
  total_amount: number
}

/** `GET /shared-ledgers/:id/expenses`；有任一篩選條件時才帶 `summary`。 */
export interface SharedExpenseListResponse extends PaginatedResponse<SharedExpense> {
  summary?: SharedExpenseListSummary
}

/** `GET /shared-ledgers/:id/expense-filters` 的 data：帳本實際出現過的值。 */
export interface SharedExpenseFilterOptions {
  partner_payment_methods: string[]
}

export interface SharedExpense {
  id: string
  ledger_id: string
  date: string
  category: string
  description: string
  payer_name: string
  payer_user_id: string | null
  total_amount: number
  split_method: SplitMethod
  owner_amount: number
  partner_amount: number
  owner_paid_amount: number
  partner_paid_amount: number
  /** Whether the ledger owner paid. Absent on responses predating it; fall back to `owner_paid_amount > 0`. */
  paid_by_owner?: boolean
  settled_at: string | null
  source_type: string
  /** Which instrument the partner paid with. A free-text label, not an account reference. */
  partner_payment_method?: string
  /** Who wrote this row: 'user' or 'agent'. Absent on responses predating agent tokens. */
  created_by_actor?: string
  /** Who soft-deleted this row, when it has been deleted. */
  deleted_by_actor?: string
  /** Who last edited this row: 'user' or 'agent'; '' when never edited. Absent on responses predating editing. */
  updated_by_actor?: string
  /** 建立這筆的 agent grant 與其擁有者（「Momo 的 agent」）；人記的、或早於這個欄位的列是 null／不帶。 */
  created_by_agent?: CreatedByAgent | null
  /** The personal transaction recorded in the payment account, when one was chosen. */
  expense_transaction_id?: string | null
  /** Whether that linked personal transaction was imported from an invoice (its amount is then locked). */
  linked_transaction_from_invoice?: boolean
  /** 共同備註：兩人共用的一段純文字（可換行，上限 SHARED_EXPENSE_NOTE_MAX code point）。不是個人交易的備註。 */
  note: string
  /** 已綁定的圖片，依顯示順序，url／thumb_url 為相對 API origin 的簽章網址（約 1–2 小時有效）。list 與 get／create／update 都帶。 */
  images?: SharedExpenseImage[]
  /** 圖片張數；list 也帶。 */
  image_count: number
  created_at: string
  updated_at: string
}

/** 共同支出上已綁定的一張圖。網址是短效簽章網址，不需要 Authorization header。 */
export interface SharedExpenseImage {
  id: string
  url: string
  thumb_url: string
  width: number
  height: number
  uploaded_by_user_id: string
  uploaded_by_name: string
  created_at: string
}

/** `POST /shared-ledgers/:id/images` 的回應：上傳到暫存區、還沒綁到支出的圖。 */
export interface StagedImage {
  upload_id: string
  url: string
  thumb_url: string
  width: number
  height: number
}

export interface CreateSharedExpenseInput {
  date: string
  category: string
  description: string
  payer_name: string
  paid_by_owner: boolean
  total_amount: number
  split_method: SplitMethod
  owner_amount?: number
  partner_amount?: number
  payment_account_id?: string
  merchant_id?: string
  personal_category_id?: string
  partner_payment_method?: string
  /** Import this invoice along with the expense. Requires payment_account_id. */
  invoice_id?: string
  /**
   * 行動支付，只套用在同時建立的個人交易上，不存進共同支出。
   * 沒有 payment_account_id 時後端會忽略。
   */
  wallet_id?: string | null
  /**
   * 消費國家（ISO 3166-1 alpha-2），只套用在同時建立的個人交易上，不存進共同支出。
   * 沒有 payment_account_id 時後端會忽略；不送或 null 代表不覆寫，由後端推算。
   */
  country_override?: string | null
  /** 共同備註；不送 = 空字串。 */
  note?: string
  /** 要綁到這筆支出的暫存圖（必須是自己上傳、同一帳本、還在暫存區）。 */
  image_upload_ids?: string[]
  /**
   * 個人交易的備註，只寫到同時建立的個人交易，不存進共同支出。
   * 沒有 payment_account_id 時後端會忽略；trim 後空白或 null 時維持「共同記帳: 說明」。
   */
  personal_note?: string | null
}

/**
 * `PUT /shared-ledgers/:id/expenses/:eid` payload: a full replacement of the
 * editable fields. The payment account (and the merchant / personal category /
 * invoice that go with it) cannot be changed by editing.
 */
export type UpdateSharedExpenseInput = Omit<
  CreateSharedExpenseInput,
  | 'payment_account_id'
  | 'merchant_id'
  | 'personal_category_id'
  | 'invoice_id'
  | 'wallet_id'
  | 'country_override'
  | 'personal_note'
  | 'note'
> & {
  /** 共同備註。PUT 是完整替換：沒帶等於清成空字串，所以一律要送。 */
  note: string
  /** 要軟刪除的已綁定圖片（必須屬於這筆支出）。後端先刪再加，再檢查 ≤ 5 張。 */
  remove_image_ids?: string[]
}

/**
 * `PATCH /shared-ledgers/:id/expenses/:eid/attachments`：只改備註與圖片。
 * 不走鎖定規則，還款紀錄也能改；沒帶的欄位不變。
 */
export interface UpdateSharedExpenseAttachmentsInput {
  note?: string
  image_upload_ids?: string[]
  remove_image_ids?: string[]
}

export interface SharedLedgerSummary {
  total_expenses: number
  owner_share: number
  partner_share: number
  receivable_balance: number
  expense_count: number
}

/**
 * GET /shared-ledgers/:id/consumption — each member's share of the ledger's
 * expenses (settled or not; settlement rows and deleted rows excluded),
 * in owner/partner terms. `month` is null for the cumulative view.
 * `first_month` is the month of the earliest counted expense, null when none.
 */
export interface SharedLedgerConsumption {
  month: string | null
  owner_amount: number
  partner_amount: number
  total_amount: number
  expense_count: number
  first_month: string | null
}

export interface InviteInfo {
  ledger_name: string
  owner_email: string
  currency: string
  partner_name: string
}

// === Notifications ===
export type NotificationType = 'SHARED_EXPENSE_CREATED' | 'SHARED_EXPENSE_UPDATED' | 'SHARED_EXPENSE_DELETED' | 'SETTLEMENT_CREATED' | 'APP_UPDATE' | 'CREDIT_CARD_STATEMENT_IMPORTED' | 'AGENT_GRANT_CREATED' | 'AGENT_GRANT_REVOKED' | 'SHARED_LEDGER_AGENT_GRANTED' | 'SHARED_LEDGER_ARCHIVED' | 'SHARED_LEDGER_UNARCHIVED'

export interface Notification {
  id: string
  user_id: string
  type: NotificationType
  title: string
  body: string
  resource_type: string
  resource_id: string | null
  is_read: boolean
  created_at: string
}

// Currency Settings
export interface CurrencySetting {
  currency_code: string
  multiplier: number
  /** User-chosen decimal places (0–4); null / absent means use the built-in default. */
  decimal_places?: number | null
}

export interface UpdateCurrencySettingsInput {
  settings: CurrencySetting[]
}

// === TPASS EasyCard ===
export type TpassSyncStatus =
  | 'idle'
  | 'syncing'
  | 'success'
  | 'failed'
  | 'partial_failed'

// GET /tpass/status. When no credentials are configured the backend returns
// only `{ bound: false }`, so every field except `bound` is optional.
export interface TpassCredentialStatus {
  bound: boolean
  national_id_masked?: string
  last_synced_at?: string | null
  sync_status?: TpassSyncStatus
  sync_error?: string | null
}

// PUT /tpass/credentials body.
export interface SetTpassCredentialsInput {
  national_id: string
  birth_date: string
}

// POST /tpass/sync result envelope data.
export interface TpassSyncResult {
  status: TpassSyncStatus
  cards_upserted: number
  summaries_upserted: number
  failed_cards: number
  errors: string[] | null
}

// One official monthly reward summary for a TPASS card.
// *_green_reward 為 TPASS 2.0（2026-08）新增的「綠色運輸加碼」欄位；
// 官方語意：官方回饋總計 = 基本回饋 + 綠色運輸加碼（2.0 之前的月份一律為 0）。
export interface TpassMonthlySummary {
  id: string
  user_id: string
  card_id: string
  year: number
  month: number
  query_date: string
  short_bus_count: number
  short_bus_amount: number
  short_bus_official_reward: number
  short_bus_green_reward: number
  intercity_bus_count: number
  intercity_bus_amount: number
  intercity_bus_official_reward: number
  intercity_bus_green_reward: number
  taipei_metro_count: number
  taipei_metro_amount: number
  taipei_metro_official_reward: number
  taipei_metro_green_reward: number
  tra_count: number
  tra_amount: number
  tra_official_reward: number
  tra_green_reward: number
  new_taipei_metro_count: number
  new_taipei_metro_amount: number
  new_taipei_metro_official_reward: number
  new_taipei_metro_green_reward: number
  rail_count: number
  rail_amount: number
  official_total_reward_amount: number
  redeemed_at?: string | null
  estimated_total_reward_amount: number
  calculation_delta_amount: number
  official_raw_data?: unknown
  calculated_at: string
  created_at: string
  updated_at: string
}

// List/account DTO for a TPASS card. Excludes the full card number; only the
// masked display number and last 4 digits are exposed.
// Backend-authoritative TPASS values (verbatim Chinese, see backend/pkg/tpass/parser.go).
// registration_status is '已登錄' or '未登錄'; early_bird_qualification is '符合' or '' (empty).
export const TPASS_REGISTERED = '已登錄'
export const TPASS_NOT_REGISTERED = '未登錄'
export const TPASS_EARLY_BIRD_QUALIFIED = '符合'

export interface TpassCardListItem {
  id: string
  display_number: string
  card_number_last4: string
  card_type: string
  registration_status: string
  registered_at?: string | null
  early_bird_qualification: string
  linked_account_id?: string | null
  last_detail_synced_at?: string | null
  recent_summary?: TpassMonthlySummary
}

// Single-card detail DTO. Adds the decrypted full card number.
export interface TpassCardDetail extends TpassCardListItem {
  card_number: string
}

// PUT /tpass/cards/:id/linked-account body. Pass null to unlink.
export interface LinkTpassCardAccountInput {
  linked_account_id: string | null
}

// GET /tpass/summaries query filter (all optional).
export interface TpassSummaryFilter {
  card_id?: string
  year?: number
  month?: number
}

// GET /accounts/:id/tpass — credit-account TPASS section.
export interface TpassAccountSection {
  account_id: string
  card?: TpassCardListItem
  previous_month_summary?: TpassMonthlySummary
  current_month_summary?: TpassMonthlySummary
  remaining_ride_count_to_next_threshold: number
  previous_month_reward_amount: number
  current_month_estimated_reward_amount: number
}

// === App release (OTA update) ===
// GET /app/latest-version (public, no auth). 404 when no release recorded yet.
export interface AppRelease {
  version: string // "1.0.57"
  version_code: number // MAJOR*10000 + MINOR*100 + PATCH
  apk_url: string
  apk_sha256: string // lowercase hex
  content_hash: string // app build-input hash; used by build-apk.sh to skip unchanged builds
  min_supported_version_code: number | null // reserved, not enforced yet
  released_at: string // RFC3339
}

export * from './rewardPlan.ts'

// === Agent tokens（設定 › 已授權的 agent）與 agent 署名 ===

/** 建立這筆的 agent grant（`token_id`）與其擁有者；交易與共同支出回應的 `created_by_agent`。 */
export interface CreatedByAgent {
  token_id: string
  owner_user_id: string
  /** 擁有者暱稱；個人交易一律 null。 */
  owner_nickname: string | null
}

/**
 * `GET /agent-tokens` 的一列：手動簽發（`static`，`zbat_`）與 OAuth 授權都列出，新建立的在前，
 * 含 30 天內撤銷的。`DELETE /agent-tokens/:id` 回同一形狀，但 `client_name` 一律 null（撤銷後請重抓清單）。
 */
export interface AgentToken {
  id: string
  name: string
  kind: AgentTokenKind
  scopes: string[]
  /** OAuth client 名稱；手動簽發是 null。 */
  client_name: string | null
  /** OAuth redirect URI 的網域；手動簽發是 null。 */
  redirect_host: string | null
  created_at: string
  last_used_at: string | null
  expires_at: string | null
  revoked_at: string | null
}
