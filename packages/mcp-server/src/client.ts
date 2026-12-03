/**
 * Thin HTTP client for the ZenBill API surface open to agent tokens: the
 * shared ledger, (ADR 0005) the agent's own personal expenses plus the
 * reward-plan progress they feed, and (reward:write) the reward plans, 權益組,
 * 切換紀錄 and 通路群組 themselves, plus 刷卡建議.
 *
 * Deliberately holds no business rules. Every limit that matters — what an
 * agent token may reach, that a shared expense never links to a personal
 * account, that only EXPENSE may be created, that only agent-created
 * transactions may be changed, deleted or marked — is enforced by the server.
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

export interface Account {
  id: string
  name: string
  type: string
  currency: string
  balance: number
  closing_day: number | null
  archived_at: string | null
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
}

/** 行動支付: the payment instrument a transaction went through (Apple Pay, 全支付・PayPay …). */
export interface Wallet {
  id: string
  name: string
  sort_order: number
  transaction_count: number
  plan_count: number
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
  created_at: string
  updated_at: string
}

export interface MerchantGroupBody {
  name: string
  merchant_ids: string[]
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
}

/**
 * ZenBillApiError carries a message the agent can relay verbatim.
 *
 * The distinction the server draws between 401 and 403 is preserved, because
 * it maps to different instructions for the user: a dead credential needs a new
 * token, while a refusal needs a different action entirely.
 */
export class ZenBillApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ZenBillApiError'
  }
}

/** How many pages listExpenses will walk before giving up. */
const MAX_PAGES = 20
const PAGE_SIZE = 100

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
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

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
  ): Promise<SharedExpense[]> {
    const collected: SharedExpense[] = []
    const limit = opts.limit ?? 50

    for (let page = 1; page <= MAX_PAGES; page++) {
      const batch = await this.request<SharedExpense[]>(
        'GET',
        `/shared-ledgers/${ledgerId}/expenses?page=${page}&page_size=${PAGE_SIZE}`,
      )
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

    return collected.slice(0, limit)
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
    return this.request<Transaction>('PUT', `/transactions/${transactionId}`, body)
  }

  async deletePersonalExpense(transactionId: string): Promise<void> {
    await this.request<null>('DELETE', `/transactions/${transactionId}`)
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

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (cause) {
      throw new ZenBillApiError(
        0,
        `Could not reach the ZenBill API at ${this.baseUrl}: ${(cause as Error).message}`,
      )
    }

    const raw = await response.text()
    let envelope: Partial<ApiEnvelope<T>> = {}
    try {
      envelope = raw ? (JSON.parse(raw) as ApiEnvelope<T>) : {}
    } catch {
      // Fall through to the status-based message below.
    }

    if (!response.ok) {
      throw new ZenBillApiError(
        response.status,
        explain(response.status, envelope.message) + conflictPlans(response.status, envelope.data),
      )
    }

    return envelope.data as T
  }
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
