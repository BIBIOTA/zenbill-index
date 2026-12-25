/**
 * Thin HTTP client for the ZenBill API surface open to agent tokens: the
 * shared ledger, (ADR 0005) the agent's own personal expenses plus the
 * reward-plan progress they feed, and (reward:write) the reward plans, 權益組,
 * 切換紀錄 and 通路群組 themselves, plus 刷卡建議.
 *
 * With the elevated scopes of ADR 0007 it also reads and reconciles any of the
 * user's transactions (transaction:read / transaction:reconcile) and reads and
 * saves credit card statements (statement:read / statement:write).
 *
 * Deliberately holds no business rules. Every limit that matters — what an
 * agent token may reach, that a shared expense never links to a personal
 * account, which transactions an agent may create, change, delete or mark, and
 * when a write with side effects needs confirm=<impact_hash> — is enforced by
 * the server.
 * This layer only shapes requests and makes refusals readable.
 */

export type SplitMethod = 'EQUAL' | 'FULL_OWNER' | 'FULL_PARTNER' | 'CUSTOM'

/**
 * Wire shapes, mirroring the API responses.
 *
 * Defined here rather than imported from `@zenbill/shared`: that package's
 * entry point re-exports React hooks and it ships no build output, so a Node
 * ESM build cannot consume it. These are the only shapes this server reads.
 */
export interface SharedLedger {
  id: string
  name: string
  currency: string
  owner_id: string
  partner_id: string | null
  partner_name: string
  owner_aliases: string[]
  partner_aliases: string[]
  /** Set while the ledger is archived (read-only); absent on servers that predate archiving. */
  archived_at?: string | null
}

export interface SharedExpense {
  id: string
  ledger_id: string
  date: string
  category: string
  description: string
  payer_name: string
  total_amount: number
  split_method: SplitMethod
  owner_amount: number
  partner_amount: number
  owner_paid_amount: number
  partner_paid_amount: number
  settled_at: string | null
  source_type: string
  created_by_actor: string
  created_at: string
  /** 共同備註: shared by both members. Not the personal transaction's note. */
  note: string
  /** Number of attached images; absent on servers that predate image attachments. */
  image_count?: number
}

export interface SharedLedgerSummary {
  total_expenses: number
  owner_share: number
  partner_share: number
  receivable_balance: number
  expense_count: number
}

export interface CreateExpenseArgs {
  ledger_id: string
  date: string
  category: string
  description: string
  payer_name: string
  paid_by_owner?: boolean
  total_amount: number
  split_method: SplitMethod
  owner_amount?: number
  partner_amount?: number
  partner_payment_method?: string
  /** 共同備註, at most 1000 characters. Omitted means empty. */
  note?: string
}

// --- Personal expenses and reward plans (ADR 0005) ---

/** 卡別. */
export type CardNetwork = 'visa' | 'mastercard' | 'jcb' | 'amex' | 'unionpay'

/** 行動支付種類: contactless 感應支付 runs the bound card; scan 掃碼支付 does not. */
export type WalletKind = 'scan' | 'contactless'

/** 某個行動支付不收的卡 (by bank and/or 卡別). */
export interface WalletCardExclusions {
  wallet_id: string
  bank_ids: string[]
  card_networks: CardNetwork[]
}

/**
 * 商家／通路群組「不收的卡」. The merchant level (bank_ids, card_networks)
 * covers physical cards and 感應支付; wallets narrows one 行動支付. null on
 * the merchant/group means not set (a merchant then uses its groups'); an
 * object with every list empty means set, takes every card. Set in the app
 * only: the API refuses it from an agent (403).
 */
export interface CardExclusions {
  bank_ids: string[]
  card_networks: CardNetwork[]
  wallets: WalletCardExclusions[]
}

/** The bank preloaded on GET /accounts. */
export interface AccountBank {
  id: string
  name: string
  short_name?: string
}

export interface Account {
  id: string
  name: string
  type: string
  currency: string
  balance: number
  closing_day: number | null
  archived_at: string | null
  bank_id?: string | null
  bank?: AccountBank | null
  /** 卡別; null = unknown. Absent on servers that predate it. */
  card_network?: CardNetwork | null
  /** STOCK accounts only (empty or zero on the others). */
  stock_symbol?: string
  stock_market?: string
  shares_held?: number
  avg_cost_price?: number
  last_price?: number
}

// --- Stocks (stock:write; search with account:read) ---

export type StockMarket = 'TW' | 'US'

export interface StockSearchResult {
  symbol: string
  name: string
  market: string
}

/**
 * POST /accounts/stocks/buy. Either account_id (a stock account already held)
 * or a new holding; stock_symbol and stock_market are required by the API
 * either way. from_account_id is required for agent tokens.
 */
export interface BuyStockBody {
  account_id?: string
  stock_symbol: string
  stock_market: StockMarket
  stock_name?: string
  shares: number
  price_per_share: number
  from_account_id: string
}

/** POST /accounts/stocks/sell. to_account_id is required for agent tokens. */
export interface SellStockBody {
  account_id: string
  shares: number
  price_per_share: number
  to_account_id: string
}

export interface Merchant {
  id: string
  name: string
  default_category_id: string | null
  default_account_id: string | null
  default_country: string | null
  default_wallet_id?: string | null
  /** 商家預設權益: a 權益 of the default account's 依消費當天 權益組; absent on older servers. */
  default_benefit_id?: string | null
  /** 不收的卡; null = not set (uses its groups'). Absent on older servers. */
  card_exclusions?: CardExclusions | null
}

/** 行動支付: the payment instrument a transaction went through (Apple Pay, 全支付・PayPay …). */
export interface Wallet {
  id: string
  name: string
  sort_order: number
  transaction_count: number
  plan_count: number
  /** Absent on older servers, which means scan. */
  kind?: WalletKind
}

export interface Category {
  id: string
  name: string
  type: string
  icon: string
  parent_id: string | null
  children?: Category[]
}

export type TransactionBenefitSource = 'manual' | 'switch' | 'month'

/** The 權益 a transaction resolved to; only GET /transactions/:id carries it. */
export interface TransactionBenefit {
  id: string
  name: string
  benefit_set_id: string
  source: TransactionBenefitSource
}

export interface Transaction {
  id: string
  account_id: string
  type: string
  amount: number
  occurred_at: string
  category_id: string | null
  merchant_id: string | null
  note: string
  original_amount: number | null
  original_currency: string | null
  exchange_rate: number | null
  country_override: string | null
  spending_country: string | null
  spending_country_known?: boolean
  created_by_actor: string
  account?: { name: string; currency: string }
  merchant?: { name: string } | null
  wallet_id?: string | null
  wallet?: { id: string; name: string } | null
  /** 指定權益 (set by hand, 依消費當天 權益組 only); absent on older servers. */
  benefit_id?: string | null
  /** Resolved 權益 with its source — GET /transactions/:id only, not lists or writes. */
  benefit?: TransactionBenefit | null
  /** TRANSFER only: the receiving account. */
  target_account_id?: string | null
  invoice_id?: string | null
  /** 延到下期: counted in the next billing cycle instead of the one it falls in. */
  billing_period_deferred?: boolean
  /** "user", "agent", or "" when never updated. */
  updated_by_actor?: string
  category?: { name: string } | null
  /** Read-time link flags (transaction:read lists and detail). */
  has_invoice?: boolean
  shared_expense?: TransactionSharedExpense | null
  /** Account balance after this row, in list responses. */
  running_balance?: number
  /** GET /transactions/:id only: the shared expense this row belongs to. */
  linked_shared_expense?: { id: string; ledger_name: string; settled: boolean } | null
}

/** The shared expense a transaction belongs to, as list rows carry it. */
export interface TransactionSharedExpense {
  ledger_id: string
  ledger_name: string
  expense_id: string
}

export type TransactionType = 'EXPENSE' | 'INCOME' | 'TRANSFER'

/**
 * GET /transactions for one account: either a credit card's billing cycle
 * (cycle_end, 延到下期-aware like the app's 本期) or a plain date range
 * (start_date and end_date, both required — the API ignores one alone).
 */
export interface TransactionListQuery {
  account_id: string
  cycle_end?: string
  start_date?: string
  end_date?: string
  type?: TransactionType
}

export interface TransactionListResult {
  rows: Transaction[]
  /** Rows the API reports in total. */
  total: number
  /** True when listTransactions stopped (page limit or time budget) before reaching total. */
  truncated: boolean
  /** True when it stopped because the time budget ran out. */
  timedOut?: boolean
}

/** listExpenses' result: the rows, and whether the walk stopped early. */
export interface SharedExpenseListResult {
  expenses: SharedExpense[]
  /** True when the time budget ran out before the range was fully walked. */
  timedOut: boolean
}

/** Body of POST /transactions for a credit card 回饋 (transaction:reconcile). */
export interface CreateCardIncomeBody {
  account_id: string
  amount: number
  occurred_at: string
  category_id: string
  merchant_id?: string
  note?: string
}

/** One side effect a write would have, as a 409 confirmation_required lists it. */
export interface Impact {
  kind: string
  /** A zh-TW sentence meant for the user, to relay as is. */
  message: string
  [field: string]: unknown
}

/** A credit card statement as stored (帳單). */
export interface CreditCardStatement {
  id: string
  cycle_end: string
  amount_due: number
  minimum_due: number | null
  due_date: string | null
  statement_date: string | null
  previous_balance: number | null
  payments_credited: number | null
  new_charges: number | null
  source: 'manual' | 'skill' | 'agent' | string
  note: string | null
}

/** One billing cycle of a card with its statement, estimate and payments. */
export interface StatementView {
  account_id: string
  currency: string
  cycle_start: string
  cycle_end: string
  is_closed: boolean
  due_date: string
  cycle_net: number
  carryover: number
  estimated_amount_due: number
  amount_due: number
  amount_due_source: 'statement' | 'estimate'
  amount_paid: number
  remaining: number
  /** Statement amount_due − estimated_amount_due; null without a statement. */
  diff: number | null
  statement: CreditCardStatement | null
}

/** One row of PUT /statements/batch; replaces that card's statement for the cycle. */
export interface StatementRow {
  account_id: string
  cycle_end: string
  amount_due: number
  minimum_due?: number
  due_date?: string
  statement_date?: string
  previous_balance?: number
  payments_credited?: number
  new_charges?: number
  note?: string
}

export interface SaveStatementsOptions {
  dry_run?: boolean
  confirm?: string
  idempotency_key?: string
}

export interface SaveStatementsResult {
  statements: StatementView[]
  notification: { status: string; id?: string; error?: string } | null
  dry_run: boolean
}

/** Body of POST /transactions as this server sends it: EXPENSE only. */
export interface CreatePersonalExpenseBody {
  account_id: string
  type: 'EXPENSE'
  amount: number
  occurred_at: string
  category_id?: string
  merchant_id?: string
  wallet_id?: string
  note?: string
  original_amount?: number
  original_currency?: string
  exchange_rate?: number
  country_override?: string
}

/**
 * Body of PUT /transactions/:id. Omitted keys stay unchanged; only
 * wallet_id (null) and country_override (null or "") can be cleared.
 */
export interface UpdatePersonalExpenseBody {
  account_id?: string
  amount?: number
  occurred_at?: string
  category_id?: string
  merchant_id?: string
  wallet_id?: string | null
  note?: string
  original_amount?: number
  original_currency?: string
  exchange_rate?: number
  country_override?: string | null
  /** 指定權益; null clears it. */
  benefit_id?: string | null
}

export interface CreateMerchantBody {
  name: string
  default_category_id?: string
  default_account_id?: string
  default_country?: string
  default_wallet_id?: string
}

export type RewardPeriodType = 'billing_cycle' | 'calendar_month' | 'calendar_quarter' | 'whole_validity'
export type RewardLocationType = 'any' | 'domestic' | 'overseas' | 'countries'
export type RewardInclusionMode = 'auto' | 'manual'
export type RewardDayCondition = 'any' | 'weekday' | 'holiday'
export type BenefitResolution = 'transaction_date' | 'month_end'
/** 歸屬: account = 卡的方案, wallet = 支付回饋方案 (the 行動支付's own reward). */
export type RewardPlanOwnerType = 'account' | 'wallet'
/** 指定條件: any = 指定商家/群組 OR 指定行動支付; all = both must match (when both are set). */
export type RewardDesignationMode = 'any' | 'all'

/**
 * Body of POST /reward-plans and PUT /reward-plans/:id. PUT replaces the
 * whole plan: a key left out is reset (lists emptied, nullable fields
 * cleared), so updates always send a complete body built from a fresh GET.
 */
export interface RewardPlanBody {
  name: string
  rate: number
  cap_amount: number | null
  unit_label: string
  currency: string
  period_type: RewardPeriodType
  starts_on: string | null
  ends_on: string | null
  location_type: RewardLocationType
  countries: string[]
  min_single_amount: number | null
  inclusion_mode: RewardInclusionMode
  note: string | null
  account_ids: string[]
  merchant_ids: string[]
  excluded_merchant_ids: string[]
  wallet_ids: string[]
  excluded_wallet_ids: string[]
  /** 所屬權益; null = applies whatever 權益 is selected. */
  benefit_id: string | null
  day_condition: RewardDayCondition
  /** 通路群組 used as 指定商家 / 排除商家. */
  merchant_group_ids: string[]
  excluded_merchant_group_ids: string[]
  /*
   * Optional so a response from a backend without 支付回饋方案 still reads;
   * planBodyOf always fills them, so a PUT body is complete.
   */
  /** Default account. wallet: account_ids, benefit_id, wallet_ids, excluded_wallet_ids stay empty. */
  owner_type?: RewardPlanOwnerType
  /** 歸屬行動支付 of a 支付回饋方案 (≥ 1); empty for a card plan. */
  owner_wallet_ids?: string[]
  /** 限定綁定卡 of a 支付回饋方案; empty = any card bound to the wallet. */
  bound_account_ids?: string[]
  designation_mode?: RewardDesignationMode
  /** 點數種類 of a 點 plan; null = 1 點 counts as 1 unit of the plan currency. */
  point_type_id?: string | null
}

export interface RewardPlan extends RewardPlanBody {
  id: string
  /** day_condition is not any and this year's holiday calendar is not imported (weekends only). */
  holiday_calendar_missing: boolean
  created_at: string
  updated_at: string
}

/** 通路群組: a user-named set of merchants that plans can designate or exclude. */
export interface MerchantGroup {
  id: string
  name: string
  merchant_ids: string[]
  /** Plans that designate or exclude this group. */
  plan_ids: string[]
  /** 不收的卡; null = not set. Absent on older servers. */
  card_exclusions?: CardExclusions | null
  created_at: string
  updated_at: string
}

/**
 * Body of POST/PUT /merchant-groups. Deliberately has no accepted_wallet_ids
 * (收款支付) nor card_exclusions (不收的卡): the API refuses both from an agent
 * (403), they are set in the app.
 */
export interface MerchantGroupBody {
  name: string
  merchant_ids: string[]
}

/** 點數種類: 1 點 = value currency. */
export interface RewardPointType {
  id: string
  name: string
  value: number
  currency: string
  created_at: string
  updated_at: string
}

/** Body of POST /reward-point-types and PUT /reward-point-types/:id (PUT replaces all three). */
export interface RewardPointTypeBody {
  name: string
  value: number
  currency: string
}

export interface Benefit {
  id: string
  name: string
  sort_order: number
}

/** 權益組: a card's switchable 權益 sharing one 目前權益. */
export interface BenefitSet {
  id: string
  name: string
  resolution: BenefitResolution
  account_ids: string[]
  benefits: Benefit[]
  current_benefit_id: string | null
  current_effective_on: string | null
  created_at: string
  updated_at: string
}

/**
 * Body of POST /reward-benefit-sets and PUT /reward-benefit-sets/:id.
 * `benefits` is the complete list in order: an entry with id keeps (renames)
 * that 權益, one without adds a new one, and an existing 權益 left out is
 * deleted together with its switches (409 when a plan still uses it).
 */
export interface BenefitSetBody {
  name: string
  resolution: BenefitResolution
  account_ids: string[]
  benefits: { id?: string; name: string }[]
}

/** 切換紀錄. */
export interface BenefitSwitch {
  id: string
  benefit_set_id: string
  benefit_id: string
  benefit_name: string
  effective_on: string
  created_by_actor: 'user' | 'agent'
  created_by_agent_name: string | null
  created_at: string
}

export interface RecommendationQuery {
  merchant_id?: string
  /** Free text for a shop not set up as a merchant; the server only echoes it. */
  q?: string
  country?: string
  amount?: number
  currency?: string
}

export interface RecommendationPlan {
  plan_id: string
  name: string
  rate: number
  unit_label: string
  currency: string
  status: 'counted' | 'partially_capped' | 'capped'
  reward: number | null
  remaining_spend: number | null
  min_single_amount_note: number | null
  needs_manual_mark: boolean
  /** card = 卡的方案, wallet = 支付回饋方案; missing (older API) means card. */
  source?: 'card' | 'wallet'
  point_type?: { id: string; name: string; value: number; currency: string } | null
  /** reward in the query currency (points × value, converted); null without an amount. */
  reward_value?: number | null
  /** rate converted by the point type's value; only without an amount, for a point plan not capped. */
  value_rate?: number | null
}

export interface RecommendationBenefit {
  benefit_set_id: string
  resolution: BenefitResolution
  best_benefit_id: string
  best_benefit_name: string
  current_benefit_id: string | null
  current_benefit_name: string | null
  needs_switch: boolean
}

export interface RecommendationCombo {
  account_ids: string[]
  card_label: string
  wallet: { id: string; name: string } | null
  equivalent_wallets: { id: string; name: string }[]
  /** In the query currency; null without an amount. */
  reward_amount: number | null
  reward_rate: number
  plans: RecommendationPlan[]
  benefit: RecommendationBenefit | null
  benefit_alternatives: {
    benefit_id: string
    benefit_name: string
    reward_amount: number | null
    reward_rate: number
  }[]
}

/** 刷卡建議, combos ranked best first. */
export interface Recommendation {
  country: string
  overseas: boolean
  amount: number | null
  currency: string | null
  combos: RecommendationCombo[]
  /**
   * Combos left out because the merchant does not take that 行動支付 (收款支付),
   * or takes it but not the card bound to it (不收的卡).
   */
  hidden_wallet_count?: number
  /** Cards left out entirely because the merchant does not take them (不收的卡). */
  hidden_card_count?: number
}

export interface RewardProgress {
  plan: RewardPlan
  offset: number
  period_start: string
  period_end: string
  qualifying_spend: number
  estimated_reward: number
  spend_cap: number | null
  remaining_spend: number | null
  over_cap_spend: number
  capped: boolean
  usage_ratio: number | null
  unknown_country_count: number
  converted: boolean
  excludes_refunds: boolean
}

export interface RewardProgressTransaction {
  transaction: Transaction
  converted_amount: number
  converted: boolean
  mark_included: boolean | null
}

export interface RewardPlanProgressDetail extends RewardProgress {
  included_transactions: RewardProgressTransaction[]
  excluded_transactions: RewardProgressTransaction[]
}

export interface RewardSummaryPlan {
  plan_id: string
  name: string
  unit_label: string
  reward: number
  qualifying_spend: number
  capped_in_range: boolean
}

export interface RewardSummaryGroup {
  currency: string
  total_reward: number
  spend: number
  spend_basis: 'all' | 'qualifying'
  fees: number
  gross_rate: number | null
  net_rate: number | null
  converted: boolean
  includes_points: boolean
  plans: RewardSummaryPlan[]
}

/** 總回饋率 of one card (the account's card group) over a date range. */
export interface RewardSummary {
  from: string
  to: string
  scope: 'all' | 'overseas'
  account_ids: string[]
  groups: RewardSummaryGroup[]
  excludes_refunds: boolean
}

export interface RewardSummaryQuery {
  from?: string
  to?: string
  period?: 'current' | 'previous'
  scope?: 'all' | 'overseas'
}

interface ApiEnvelope<T> {
  code: number
  message: string
  data: T
  pagination?: { page: number; page_size: number; total: number; total_pages: number }
}

/**
 * ZenBillApiError carries a message the agent can relay verbatim.
 *
 * The distinction the server draws between 401 and 403 is preserved, because
 * it maps to different instructions for the user: a dead credential needs a new
 * token, while a refusal needs a different action entirely.
 */
export class ZenBillApiError extends Error {
  /** Set when the request ran out of time rather than failing. */
  timedOut = false

  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ZenBillApiError'
  }
}

/**
 * A 409 confirmation_required (ADR 0007): the write has side effects and
 * nothing was changed. Repeating it with confirm=impactHash carries it out —
 * but only once the user has seen `impacts` and agreed.
 */
export class ConfirmationRequiredError extends ZenBillApiError {
  constructor(
    message: string,
    readonly impactHash: string,
    readonly impacts: Impact[],
  ) {
    super(409, message)
    this.name = 'ConfirmationRequiredError'
  }
}

/** How many pages listExpenses and listTransactions will walk before giving up. */
const MAX_PAGES = 20
const PAGE_SIZE = 100

/*
 * Time limits. Some MCP clients give up on a tool call after 45 s (Muse's
 * custom connector), and an answer after that is lost. One API request may
 * take at most REQUEST_TIMEOUT_MS; a multi-page walk stops starting new pages
 * once WALK_BUDGET_MS has passed and reports what it has as truncated. The
 * worst case is a page started just before the budget ran out:
 * WALK_BUDGET_MS + REQUEST_TIMEOUT_MS would exceed 45 s, so a page started
 * late gets only the time left until WALK_HARD_LIMIT_MS.
 */
export const REQUEST_TIMEOUT_MS = 20_000
export const WALK_BUDGET_MS = 30_000
const WALK_HARD_LIMIT_MS = 40_000

export interface ClientTimeouts {
  requestTimeoutMs?: number
  walkBudgetMs?: number
  walkHardLimitMs?: number
}


/**
 * Reduces an API date to its calendar day.
 *
 * The API returns RFC3339 timestamps ("2026-05-31T00:00:00Z") while callers
 * give plain days ("2026-05-31"). Compared as raw strings the timestamp sorts
 * *after* the bare day, which would silently drop the last day of any range.
 */
export function dayOf(apiDate: string): string {
  return apiDate.slice(0, 10)
}

export class ZenBillClient {
  private readonly requestTimeoutMs: number
  private readonly walkBudgetMs: number
  private readonly walkHardLimitMs: number

  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    timeouts: ClientTimeouts = {},
  ) {
    this.requestTimeoutMs = timeouts.requestTimeoutMs ?? REQUEST_TIMEOUT_MS
    this.walkBudgetMs = timeouts.walkBudgetMs ?? WALK_BUDGET_MS
    this.walkHardLimitMs = timeouts.walkHardLimitMs ?? WALK_HARD_LIMIT_MS
  }

  async listLedgers(): Promise<SharedLedger[]> {
    return this.request<SharedLedger[]>('GET', '/shared-ledgers')
  }

  async getSummary(ledgerId: string): Promise<SharedLedgerSummary> {
    return this.request<SharedLedgerSummary>('GET', `/shared-ledgers/${ledgerId}/summary`)
  }

  /**
   * Lists expenses, most recent first, optionally narrowed to a date range.
   *
   * The API paginates but does not filter by date, so the range is applied
   * here over fetched pages. Walking stops once a page falls entirely before
   * `from`, since results are ordered by date descending.
   */
  async listExpenses(
    ledgerId: string,
    opts: { from?: string; to?: string; limit?: number } = {},
  ): Promise<SharedExpenseListResult> {
    const collected: SharedExpense[] = []
    const limit = opts.limit ?? 50
    const walk = this.startWalk()
    let timedOut = false

    for (let page = 1; page <= MAX_PAGES; page++) {
      if (page > 1 && walk.overBudget()) {
        timedOut = true
        break
      }
      let batch: SharedExpense[]
      try {
        batch = await this.request<SharedExpense[]>(
          'GET',
          `/shared-ledgers/${ledgerId}/expenses?page=${page}&page_size=${PAGE_SIZE}`,
          undefined,
          walk.timeLeft(),
        )
      } catch (err) {
        // A later page that runs out of time: keep what we have, marked truncated.
        if (page > 1 && err instanceof ZenBillApiError && err.timedOut) {
          timedOut = true
          break
        }
        throw err
      }
      if (batch.length === 0) break

      for (const expense of batch) {
        const day = dayOf(expense.date)
        if (opts.from && day < opts.from) continue
        if (opts.to && day > opts.to) continue
        collected.push(expense)
      }

      if (collected.length >= limit) break
      if (batch.length < PAGE_SIZE) break
      // Ordered newest first: once a whole page predates the range, stop.
      if (opts.from && batch.every((e) => dayOf(e.date) < opts.from!)) break
    }

    return { expenses: collected.slice(0, limit), timedOut }
  }

  async createExpense(args: CreateExpenseArgs): Promise<SharedExpense> {
    const { ledger_id: ledgerId, ...body } = args
    return this.request<SharedExpense>('POST', `/shared-ledgers/${ledgerId}/expenses`, body)
  }

  /**
   * Replaces only the 共同備註 via PATCH …/attachments. Deliberately not PUT:
   * PUT rewrites every field and clears a note it is not sent. An empty string
   * clears the note. Amounts, split and linked accounts are untouched.
   */
  async updateExpenseNote(ledgerId: string, expenseId: string, note: string): Promise<SharedExpense> {
    return this.request<SharedExpense>(
      'PATCH',
      `/shared-ledgers/${ledgerId}/expenses/${expenseId}/attachments`,
      { note },
    )
  }

  async deleteExpense(ledgerId: string, expenseId: string): Promise<void> {
    await this.request<null>('DELETE', `/shared-ledgers/${ledgerId}/expenses/${expenseId}`)
  }

  // --- Personal expenses (scope transaction:write) ---

  async listAccounts(): Promise<Account[]> {
    return this.request<Account[]>('GET', '/accounts')
  }

  async getAccount(accountId: string): Promise<Account> {
    return this.request<Account>('GET', `/accounts/${accountId}`)
  }

  async searchStocks(q: string, market: StockMarket): Promise<StockSearchResult[]> {
    const query = new URLSearchParams({ q, market })
    return this.request<StockSearchResult[]>('GET', `/accounts/stocks/search?${query}`)
  }

  /** Buys and returns the stock account after the trade. */
  async buyStock(body: BuyStockBody): Promise<Account> {
    return this.request<Account>('POST', '/accounts/stocks/buy', body)
  }

  /** Sells and returns the stock account after the trade. */
  async sellStock(body: SellStockBody): Promise<Account> {
    return this.request<Account>('POST', '/accounts/stocks/sell', body)
  }

  async listMerchants(): Promise<Merchant[]> {
    return this.request<Merchant[]>('GET', '/merchants')
  }

  async createMerchant(body: CreateMerchantBody): Promise<Merchant> {
    return this.request<Merchant>('POST', '/merchants', body)
  }

  async listWallets(): Promise<Wallet[]> {
    return this.request<Wallet[]>('GET', '/wallets')
  }

  async listCategories(): Promise<Category[]> {
    return this.request<Category[]>('GET', '/categories')
  }

  /** Same source account, same day, amount equal to amount or original_amount. */
  async findSimilarTransactions(accountId: string, date: string, amount: number): Promise<Transaction[]> {
    const query = new URLSearchParams({ account_id: accountId, date, amount: String(amount) })
    return this.request<Transaction[]>('GET', `/transactions/similar?${query}`)
  }

  async createPersonalExpense(body: CreatePersonalExpenseBody): Promise<Transaction> {
    return this.request<Transaction>('POST', '/transactions', body)
  }

  async updatePersonalExpense(transactionId: string, body: UpdatePersonalExpenseBody): Promise<Transaction> {
    return this.updateTransaction(transactionId, body)
  }

  async deletePersonalExpense(transactionId: string): Promise<void> {
    await this.deleteTransaction(transactionId)
  }

  // --- Reconcile (transaction:read / transaction:reconcile, ADR 0007) ---

  /**
   * One account's transactions, walking pages of PAGE_SIZE up to MAX_PAGES.
   * Includes TRANSFERs into the account (a card's payments) as well as rows
   * the account is the source of.
   */
  async listTransactions(q: TransactionListQuery): Promise<TransactionListResult> {
    const rows: Transaction[] = []
    let total = 0
    let pages = 0
    let timedOut = false
    const walk = this.startWalk()
    for (let page = 1; page <= MAX_PAGES; page++) {
      if (page > 1 && walk.overBudget()) {
        timedOut = true
        break
      }
      const query = new URLSearchParams({ account_id: q.account_id })
      if (q.cycle_end) query.set('cycle_end', q.cycle_end)
      if (q.start_date) query.set('start_date', q.start_date)
      if (q.end_date) query.set('end_date', q.end_date)
      if (q.type) query.set('type', q.type)
      query.set('page', String(page))
      query.set('page_size', String(PAGE_SIZE))
      let envelope: Partial<ApiEnvelope<Transaction[] | null>>
      try {
        envelope = await this.requestEnvelope<Transaction[] | null>(
          'GET',
          `/transactions?${query}`,
          undefined,
          walk.timeLeft(),
        )
      } catch (err) {
        // A later page that runs out of time: keep what we have, marked truncated.
        if (page > 1 && err instanceof ZenBillApiError && err.timedOut) {
          timedOut = true
          break
        }
        throw err
      }
      const batch = envelope.data ?? []
      rows.push(...batch)
      total = envelope.pagination?.total ?? rows.length
      pages = envelope.pagination?.total_pages ?? page
      if (batch.length < PAGE_SIZE || page >= pages) break
    }
    const truncated = rows.length < total
    return truncated && timedOut ? { rows, total, truncated, timedOut } : { rows, total, truncated }
  }

  /** One transaction with its resolved 權益 and linked shared expense. */
  async getTransaction(transactionId: string): Promise<Transaction> {
    return this.request<Transaction>('GET', `/transactions/${transactionId}`)
  }

  async updateTransaction(transactionId: string, body: UpdatePersonalExpenseBody): Promise<Transaction> {
    return this.request<Transaction>('PUT', `/transactions/${transactionId}`, body)
  }

  /** Throws ConfirmationRequiredError when the delete has side effects and confirm is missing or stale. */
  async deleteTransaction(transactionId: string, confirm?: string): Promise<void> {
    await this.request<null>('DELETE', `/transactions/${transactionId}${confirmQuery(confirm)}`)
  }

  /** 延到下期 on or off. Ids that are not the user's are skipped and not counted. */
  async setBillingDeferred(transactionIds: string[], deferred: boolean): Promise<{ updated_count: number }> {
    return this.request<{ updated_count: number }>('PATCH', '/transactions/batch-defer', {
      transaction_ids: transactionIds,
      deferred,
    })
  }

  async createCardIncome(body: CreateCardIncomeBody): Promise<Transaction> {
    return this.request<Transaction>('POST', '/transactions', { type: 'INCOME', ...body })
  }

  // --- Credit card statements (statement:read / statement:write) ---

  async getLatestClosedStatement(accountId: string): Promise<StatementView> {
    return this.request<StatementView>('GET', `/accounts/${accountId}/statements/latest-closed`)
  }

  async getStatement(accountId: string, cycleEnd: string): Promise<StatementView> {
    return this.request<StatementView>('GET', `/accounts/${accountId}/statements/${cycleEnd}`)
  }

  /** All rows or none. Throws ConfirmationRequiredError when a row would overwrite a manual statement. */
  async saveStatements(rows: StatementRow[], opts: SaveStatementsOptions = {}): Promise<SaveStatementsResult> {
    const query = new URLSearchParams()
    if (opts.dry_run) query.set('dry_run', 'true')
    if (opts.confirm) query.set('confirm', opts.confirm)
    const qs = query.toString()
    return this.request<SaveStatementsResult>('PUT', `/statements/batch${qs ? `?${qs}` : ''}`, {
      statements: rows,
      ...(opts.idempotency_key ? { idempotency_key: opts.idempotency_key } : {}),
    })
  }

  /** Throws ConfirmationRequiredError for a manual statement without a matching confirm. */
  async deleteStatement(accountId: string, cycleEnd: string, confirm?: string): Promise<void> {
    await this.request<null>('DELETE', `/accounts/${accountId}/statements/${cycleEnd}${confirmQuery(confirm)}`)
  }

  // --- Reward plans (scopes reward:read, reward:mark) ---

  async listRewardProgress(): Promise<RewardProgress[]> {
    return this.request<RewardProgress[]>('GET', '/reward-progress')
  }

  async getAccountRewardProgress(accountId: string, offset = 0): Promise<RewardProgress[]> {
    return this.request<RewardProgress[]>('GET', `/accounts/${accountId}/reward-progress?offset=${offset}`)
  }

  async getRewardPlanProgress(planId: string, offset = 0): Promise<RewardPlanProgressDetail> {
    return this.request<RewardPlanProgressDetail>('GET', `/reward-plans/${planId}/progress?offset=${offset}`)
  }

  /** Null when the account has no reward plans overlapping the range (no card group). */
  async getRewardSummary(accountId: string, q: RewardSummaryQuery = {}): Promise<RewardSummary | null> {
    const query = new URLSearchParams()
    for (const key of ['from', 'to', 'period', 'scope'] as const) {
      const v = q[key]
      if (v) query.set(key, v)
    }
    const qs = query.toString()
    return this.request<RewardSummary | null>(
      'GET',
      `/accounts/${accountId}/reward-summary${qs ? `?${qs}` : ''}`,
    )
  }

  // --- Reward plans, 權益組 and 通路群組 (reward:read / reward:write) ---

  async listRewardPlans(): Promise<RewardPlan[]> {
    return this.request<RewardPlan[]>('GET', '/reward-plans')
  }

  async getRewardPlan(planId: string): Promise<RewardPlan> {
    return this.request<RewardPlan>('GET', `/reward-plans/${planId}`)
  }

  async createRewardPlan(body: Partial<RewardPlanBody>): Promise<RewardPlan> {
    return this.request<RewardPlan>('POST', '/reward-plans', body)
  }

  /** Replaces the whole plan — send a complete body (see RewardPlanBody). */
  async updateRewardPlan(planId: string, body: RewardPlanBody): Promise<RewardPlan> {
    return this.request<RewardPlan>('PUT', `/reward-plans/${planId}`, body)
  }

  async listRewardPointTypes(): Promise<RewardPointType[]> {
    return this.request<RewardPointType[]>('GET', '/reward-point-types')
  }

  async createRewardPointType(body: RewardPointTypeBody): Promise<RewardPointType> {
    return this.request<RewardPointType>('POST', '/reward-point-types', body)
  }

  /** Replaces name, value and currency — send all three. */
  async updateRewardPointType(pointTypeId: string, body: RewardPointTypeBody): Promise<RewardPointType> {
    return this.request<RewardPointType>('PUT', `/reward-point-types/${pointTypeId}`, body)
  }

  async listMerchantGroups(): Promise<MerchantGroup[]> {
    return this.request<MerchantGroup[]>('GET', '/merchant-groups')
  }

  async getMerchantGroup(groupId: string): Promise<MerchantGroup> {
    return this.request<MerchantGroup>('GET', `/merchant-groups/${groupId}`)
  }

  async createMerchantGroup(body: MerchantGroupBody): Promise<MerchantGroup> {
    return this.request<MerchantGroup>('POST', '/merchant-groups', body)
  }

  /** Replaces the name and the whole member list. */
  async updateMerchantGroup(groupId: string, body: MerchantGroupBody): Promise<MerchantGroup> {
    return this.request<MerchantGroup>('PUT', `/merchant-groups/${groupId}`, body)
  }

  async listBenefitSets(): Promise<BenefitSet[]> {
    return this.request<BenefitSet[]>('GET', '/reward-benefit-sets')
  }

  async getBenefitSet(setId: string): Promise<BenefitSet> {
    return this.request<BenefitSet>('GET', `/reward-benefit-sets/${setId}`)
  }

  async createBenefitSet(body: BenefitSetBody): Promise<BenefitSet> {
    return this.request<BenefitSet>('POST', '/reward-benefit-sets', body)
  }

  /** Replaces the whole set — see BenefitSetBody for how benefits are matched. */
  async updateBenefitSet(setId: string, body: BenefitSetBody): Promise<BenefitSet> {
    return this.request<BenefitSet>('PUT', `/reward-benefit-sets/${setId}`, body)
  }

  /** Newest effective_on first. */
  async listBenefitSwitches(setId: string): Promise<BenefitSwitch[]> {
    return this.request<BenefitSwitch[]>('GET', `/reward-benefit-sets/${setId}/switches`)
  }

  /** effective_on omitted = today (Taipei); a future day is refused. */
  async createBenefitSwitch(setId: string, benefitId: string, effectiveOn?: string): Promise<BenefitSwitch> {
    return this.request<BenefitSwitch>('POST', `/reward-benefit-sets/${setId}/switches`, {
      benefit_id: benefitId,
      ...(effectiveOn ? { effective_on: effectiveOn } : {}),
    })
  }

  async deleteBenefitSwitch(setId: string, switchId: string): Promise<void> {
    await this.request<null>('DELETE', `/reward-benefit-sets/${setId}/switches/${switchId}`)
  }

  async getRewardRecommendations(q: RecommendationQuery): Promise<Recommendation> {
    const query = new URLSearchParams()
    for (const key of ['merchant_id', 'q', 'country', 'amount', 'currency'] as const) {
      const v = q[key]
      if (v !== undefined && v !== '') query.set(key, String(v))
    }
    const qs = query.toString()
    return this.request<Recommendation>('GET', `/reward-recommendations${qs ? `?${qs}` : ''}`)
  }

  async setRewardMark(planId: string, transactionId: string, included: boolean): Promise<void> {
    await this.request<null>('PUT', `/reward-plans/${planId}/marks/${transactionId}`, { included })
  }

  /** Removes the mark: the plan's own rule decides again. */
  async clearRewardMark(planId: string, transactionId: string): Promise<void> {
    await this.request<null>('DELETE', `/reward-plans/${planId}/marks/${transactionId}`)
  }

  /**
   * Tracks a multi-page walk: no new page once walkBudgetMs has passed, and a
   * page gets at most the time left until walkHardLimitMs.
   */
  private startWalk() {
    const started = Date.now()
    const elapsed = () => Date.now() - started
    return {
      overBudget: () => elapsed() >= this.walkBudgetMs,
      timeLeft: () => Math.max(1, Math.min(this.requestTimeoutMs, this.walkHardLimitMs - elapsed())),
    }
  }

  private async request<T>(method: string, path: string, body?: unknown, timeoutMs?: number): Promise<T> {
    return (await this.requestEnvelope<T>(method, path, body, timeoutMs)).data as T
  }

  private async requestEnvelope<T>(
    method: string,
    path: string,
    body?: unknown,
    timeoutMs: number = this.requestTimeoutMs,
  ): Promise<Partial<ApiEnvelope<T>>> {
    const signal = AbortSignal.timeout(timeoutMs)
    let response: Response
    let raw: string
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      })
      raw = await response.text()
    } catch (cause) {
      if (signal.aborted) throw timeoutError(method, path, timeoutMs)
      throw new ZenBillApiError(
        0,
        `Could not reach the ZenBill API at ${this.baseUrl}: ${(cause as Error).message}`,
      )
    }

    let envelope: Partial<ApiEnvelope<T>> = {}
    try {
      envelope = raw ? (JSON.parse(raw) as ApiEnvelope<T>) : {}
    } catch {
      // Fall through to the status-based message below.
    }

    if (!response.ok) {
      const confirmation = confirmationOf(response.status, envelope.data)
      if (confirmation) {
        throw new ConfirmationRequiredError(
          envelope.message?.trim() || 'confirmation_required',
          confirmation.impact_hash,
          confirmation.impacts,
        )
      }
      throw new ZenBillApiError(
        response.status,
        explain(response.status, envelope.message) + conflictPlans(response.status, envelope.data),
      )
    }

    return envelope
  }
}

/**
 * A request that ran out of time. For a write the outcome is unknown: the API
 * may have committed it after we stopped waiting, so say to check first.
 */
function timeoutError(method: string, path: string, timeoutMs: number): ZenBillApiError {
  const route = path.split('?')[0]
  const seconds = Math.round(timeoutMs / 1000)
  const write = method !== 'GET'
  const err = new ZenBillApiError(
    0,
    `The ZenBill API did not answer ${method} ${route} within ${seconds}s.` +
      (write
        ? ' The write may or may not have been saved: check with a list_ or get_ tool before trying again.'
        : ' Try again, or narrow the request (shorter date range, a type filter).'),
  )
  err.timedOut = true
  return err
}

function confirmQuery(confirm?: string): string {
  return confirm ? `?confirm=${encodeURIComponent(confirm)}` : ''
}

/** The data of a 409 confirmation_required, or undefined for any other response. */
function confirmationOf(status: number, data: unknown): { impact_hash: string; impacts: Impact[] } | undefined {
  if (status !== 409 || !data || typeof data !== 'object') return undefined
  const d = data as { code?: unknown; impact_hash?: unknown; impacts?: unknown }
  if (d.code !== 'confirmation_required' || typeof d.impact_hash !== 'string') return undefined
  return { impact_hash: d.impact_hash, impacts: Array.isArray(d.impacts) ? (d.impacts as Impact[]) : [] }
}

/**
 * A 409 from the reward API carries the plans in the way (a merchant group or
 * 權益 still used by them); name them so the agent can say which.
 */
function conflictPlans(status: number, data: unknown): string {
  if (status !== 409) return ''
  const ids = (data as { plan_ids?: unknown } | null | undefined)?.plan_ids
  if (!Array.isArray(ids) || ids.length === 0) return ''
  return ` (used by reward plan(s): ${ids.join(', ')})`
}

/**
 * Turns a refusal into something worth relaying to the person behind the agent.
 *
 * The server's own message is preferred wherever it has one — it knows why it
 * said no, and the deletion gate in particular carries an instruction the agent
 * should pass on rather than paraphrase.
 */
function explain(status: number, serverMessage?: string): string {
  const detail = serverMessage?.trim()

  switch (status) {
    case 401:
      return 'ZenBill rejected the agent token. It may have been revoked or expired — issue a new one with `agent_token issue`.'
    case 403:
      return detail
        ? detail
        : 'ZenBill refused this action for the agent token in use.'
    case 404:
      return detail ?? 'ZenBill could not find that ledger, expense, account, transaction or plan.'
    default:
      return detail
        ? `ZenBill returned ${status}: ${detail}`
        : `ZenBill returned ${status}.`
  }
}
