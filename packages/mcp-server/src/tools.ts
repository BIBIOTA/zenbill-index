/**
 * ZenBill MCP tools, independent of transport.
 *
 * `createZenBillServer` registers every tool on a fresh McpServer bound to one
 * API client. The stdio entry (index.ts) builds one for the process; the HTTP
 * entry (http.ts) builds one per request, with that request's bearer token.
 *
 * Exposes two surfaces to an AI agent.
 *
 * Shared ledger: read the ledgers, read the running totals, record a shared
 * expense, edit its 共同備註 (shared note), take one back. There is no tool
 * that writes to a ledger itself — creating, renaming, deleting, inviting or
 * syncing — no shared-expense parameter for a payment account, merchant or
 * personal category, and no access to shared-expense images.
 *
 * Personal expenses (ADR 0005, separate token scopes): read accounts,
 * merchants, 行動支付 (wallets), categories and reward-plan progress; create EXPENSE transactions;
 * change, delete or reward-mark only the transactions the agent itself
 * created.
 *
 * Reconcile and statements (ADR 0007, elevated scopes): list and read any of
 * the account's transactions (transaction:read); change, delete, defer and
 * reward-mark the user's own transactions and record a credit card's 回饋
 * INCOME (transaction:reconcile); read and save credit card statements
 * (statement:read / statement:write). Type, transfer target and invoice
 * links stay in the app. Writes with side effects come back as
 * confirmation_required and are only carried out when called again with
 * confirm=<impact_hash> after the user agreed.
 *
 * Reward setup (reward:read / reward:write): list, create and update reward
 * plans (any plan, not only the agent's), 權益組 and 通路群組; record a
 * 切換紀錄 (also for a past day) and delete only the switches this token
 * recorded; 刷卡建議 (which card to use). Nothing here deletes a plan, a
 * 權益組 or a 通路群組 — those stay in the app.
 *
 * Stocks (stock:write, elevated; search with account:read): search symbols,
 * buy and sell, always naming the bank or cash account the money comes from or
 * goes to. A STOCK account never takes an ordinary transaction; recording an
 * existing holding without cash flow stays in the app.
 *
 * What is absent here is defence in depth, not the defence itself: the server
 * enforces every one of these limits independently, so nothing in this file is
 * load-bearing for safety.
 */

import { McpServer, type RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  ConfirmationRequiredError,
  dayOf,
  ZenBillApiError,
  ZenBillClient,
  type BenefitSet,
  type Category,
  type RewardPlanBody,
  type RewardPointType,
  type RewardProgress,
  type RewardProgressTransaction,
  type RewardSummary,
  type SplitMethod,
  type StatementRow,
  type StockMarket,
  type StockSearchResult,
  type Transaction,
  type UpdatePersonalExpenseBody,
} from './client.js'
import {
  formatConfirmationRequired,
  formatReconcileRow,
  formatSaveStatementsResult,
  formatStatementView,
  formatTransactionList,
} from './reconcileFormat.js'
import {
  findBenefit,
  formatBenefitSet,
  formatBenefitSwitch,
  formatMerchantGroup,
  formatPointType,
  formatRecommendation,
  formatRewardPlan,
  mergeBenefitSetUpdate,
  mergeGroupMembers,
  mergePlanUpdate,
  type Names,
} from './rewardFormat.js'
import { benefitNames, formatMerchant, formatTransaction, needsBenefitNames } from './transactionFormat.js'
import { formatSharedExpenseLine } from './sharedExpenseFormat.js'
import { formatStockAccountHolding, formatStockSearch, formatStockTrade } from './stockFormat.js'
import {
  accountCardNetwork,
  bankNamesFromAccounts,
  CARD_SETTINGS_APP_ONLY,
  merchantCardExclusionsNote,
  walletKindLabel,
} from './cardExclusionFormat.js'
import { SERVER_INSTRUCTIONS } from './instructions.js'
import { TOOL_ANNOTATIONS } from './toolAnnotations.js'

/**
 * Per-server hooks. A transport uses them to react to API refusals (the HTTP
 * entry turns a 401 into an HTTP 401 and rewords messages for OAuth clients).
 */
export interface ToolHooks {
  /**
   * Called with every API error a tool hits. Return a string to replace the
   * message the agent sees, or undefined to keep the client's wording.
   */
  onApiError?: (error: ZenBillApiError) => string | undefined
}

/** A tool refusing its input before anything is sent; the message goes to the agent as is. */
class ToolInputError extends Error {}

/** Renders a tool result, turning a refusal into a readable explanation. */
async function replyWith(hooks: ToolHooks, produce: () => Promise<string>) {
  try {
    return { content: [{ type: 'text' as const, text: await produce() }] }
  } catch (error) {
    const text =
      error instanceof ZenBillApiError
        ? (hooks.onApiError?.(error) ?? error.message)
        : error instanceof ToolInputError
          ? error.message
          : `Unexpected failure: ${(error as Error).message}`
    return { content: [{ type: 'text' as const, text }], isError: true }
  }
}

function formatSplit(owner: string, partner: string, e: {
  total_amount: number
  owner_amount: number
  partner_amount: number
  split_method: string
}): string {
  return (
    `total ${e.total_amount}, split ${e.split_method}: ` +
    `${owner} ${e.owner_amount} / ${partner} ${e.partner_amount}`
  )
}

// --- Personal expense / reward formatting ---

/** The restriction every personal-expense tool restates. */
const AGENT_WRITE_LIMIT =
  '只能新增支出；transaction:write 只能改刪 agent 建的交易。Only creates EXPENSE transactions; with transaction:write ' +
  'it can only change, delete or mark transactions an agent created — a person\'s are refused (403) unless the ' +
  'token also has transaction:reconcile (elevated; see update_transaction).'

/** What transaction:reconcile adds and what it never allows. */
const RECONCILE_LIMIT =
  'transaction:write 只能動 agent 建的交易；transaction:reconcile（高權限）可動使用者自己建的交易，但類型、轉帳對方帳戶、' +
  '綁定發票一律不能改（到 App 改）。With transaction:write only agent-created transactions; with transaction:reconcile ' +
  '(elevated) also the user\'s own. Never the type, the transfer target or the invoice link (403 — that stays in the app).'

/** The two-step rule restated by every tool that can come back with confirmation_required. */
const CONFIRM_RULE =
  '兩段式：有連帶影響時第一次呼叫不會寫入，會回 confirmation_required、影響清單與 impact_hash。必須把每一項原樣告訴使用者，' +
  '使用者明確同意後才可以帶 confirm=<impact_hash> 再呼叫一次；禁止未經同意自動帶 confirm 重送。If the write has side ' +
  'effects, the first call changes nothing and returns confirmation_required with the impacts and an impact_hash. Show ' +
  'every impact to the user verbatim; only after the user agrees call again with the same arguments plus confirm. ' +
  'Never resend with confirm on your own. A stale confirm returns a fresh list and hash.'

/** How stored amounts work, for the tools that take or show one. */
const AMOUNT_RULE =
  'Amounts are stored values in the ACCOUNT\'s currency (金額為帳戶幣別的儲存值): ' +
  'a JPY account takes the yen amount (¥1000 → 1000); a TWD card used abroad takes the TWD amount, ' +
  'with original_amount + original_currency (e.g. 1000 JPY) alongside.'

/** When to set wallet_id (行動支付), for the tools that take one. */
const WALLET_RULE =
  'wallet_id = 行動支付 (the payment instrument), a UUID from list_wallets. Scanning a PayPay code: pick the ' +
  '"〇〇・PayPay" wallet for the app that scanned it, e.g. 「全支付・PayPay」 — the merchant stays the real shop. ' +
  'Tap-to-pay (Apple Pay, Samsung Pay …) or a QR wallet: pick that wallet. Physical card swipe/insert, ' +
  'bank transfer or cash: leave it out. The account\'s default wallet is NOT applied automatically, and neither ' +
  'is the merchant\'s default wallet (shown by list_merchants) — consult it, but you decide.'

/** Why a STOCK account never takes an ordinary transaction, for the tools that write one. */
const STOCK_ACCOUNT_RULE =
  '股票帳戶不能記一般交易，只能用 buy_stock／sell_stock 變動。STOCK accounts are refused (422): their balance is ' +
  'shares × price and only changes through buy_stock / sell_stock — pick another account.'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const dateParam = (what: string) =>
  z.string().regex(ISO_DATE, 'expected YYYY-MM-DD').describe(`${what}, YYYY-MM-DD`)

/** A calendar day as the RFC3339 timestamp the transaction API expects. */
function occurredAt(date: string): string {
  return `${date}T00:00:00Z`
}

function formatProgress(p: RewardProgress): string {
  const plan = p.plan
  const cur = plan.currency
  const period = `${p.period_start}~${p.period_end}${p.offset !== 0 ? `, offset ${p.offset}` : ''}`
  const spend =
    p.spend_cap != null
      ? `spent ${p.qualifying_spend} / cap ${p.spend_cap} ${cur} (${Math.round((p.usage_ratio ?? 0) * 1000) / 10}%), ` +
        `remaining ${p.remaining_spend} ${cur}`
      : `spent ${p.qualifying_spend} ${cur} (no cap)`
  const reward = `est. reward ${p.estimated_reward}${plan.cap_amount != null ? `/${plan.cap_amount}` : ''} ${plan.unit_label}`
  const flags = [
    p.capped ? 'CAPPED' : '',
    p.over_cap_spend > 0 ? `over cap by ${p.over_cap_spend} ${cur}` : '',
    p.converted ? '≈ FX-converted' : '',
    p.unknown_country_count > 0 ? `${p.unknown_country_count} overseas tx with unknown country` : '',
  ].filter(Boolean)
  return (
    `${plan.id}  ${plan.name}  (${period}, ${plan.inclusion_mode})\n` +
    `  ${spend}; ${reward}${flags.length ? `  [${flags.join('; ')}]` : ''}`
  )
}

function formatProgressTransaction(row: RewardProgressTransaction, planCurrency: string, benefits: Names): string {
  const mark = row.mark_included === true ? '  [marked in]' : row.mark_included === false ? '  [marked out]' : ''
  const converted = row.converted ? `  ≈${row.converted_amount} ${planCurrency}` : ''
  return `  ${formatTransaction(row.transaction, undefined, benefits)}${converted}${mark}`
}

/** A rate as a percentage with two decimals, or "n/a" when there was no spend. */
function percent(rate: number | null): string {
  return rate == null ? 'n/a' : `${(Math.round(rate * 10000) / 100).toFixed(2)}%`
}

function formatRewardSummary(s: RewardSummary, accountName: Map<string, string>): string {
  const card = s.account_ids.map((id) => (accountName.has(id) ? `${accountName.get(id)} (${id})` : id)).join(', ')
  const lines = [`${s.from}~${s.to}  scope ${s.scope}`, `Card accounts: ${card}`]
  for (const g of s.groups) {
    const cur = g.currency
    const approx = g.converted ? '≈' : ''
    lines.push(
      `[${cur}] gross ${percent(g.gross_rate)}, net ${percent(g.net_rate)} (after foreign transaction fees)`,
      `  reward ${approx}${g.total_reward} / spend ${approx}${g.spend} ${cur}; fees ${approx}${g.fees} ${cur}`,
    )
    const notes = [
      g.spend_basis === 'qualifying' ? '僅計入消費 — spend counts only expenses some plan counted' : '',
      g.includes_points ? 'points counted 1:1 as currency' : '',
      g.converted ? 'FX-converted' : '',
    ].filter(Boolean)
    if (notes.length) lines.push(`  notes: ${notes.join('; ')}`)
    for (const p of g.plans) {
      lines.push(
        `  ${p.plan_id}  ${p.name}: reward ${p.reward} ${p.unit_label}, qualifying spend ${p.qualifying_spend} ${cur}` +
          (p.capped_in_range ? '  [CAPPED]' : ''),
      )
    }
  }
  if (s.excludes_refunds) lines.push('Refunds are not deducted.')
  return lines.join('\n')
}

function flattenCategories(nodes: Category[], depth = 0): string[] {
  return nodes.flatMap((c) => [
    `${'  '.repeat(depth)}${c.id}  ${c.icon ? `${c.icon} ` : ''}${c.name}`,
    ...flattenCategories(c.children ?? [], depth + 1),
  ])
}

/** Resolves a lookup best-effort: missing scope or a failure just means ids stay ids. */
async function optional<T>(load: () => Promise<T>): Promise<T | undefined> {
  try {
    return await load()
  } catch {
    return undefined
  }
}

function categoryNames(nodes: Category[] | undefined): Names {
  const names: Names = new Map()
  const walk = (list: Category[]) =>
    list.forEach((c) => {
      names.set(c.id, c.name)
      walk(c.children ?? [])
    })
  walk(nodes ?? [])
  return names
}

/** Account, merchant and category names for transaction lines, best-effort. */
async function transactionNames(client: ZenBillClient) {
  const [accounts, merchants, categories] = await Promise.all([
    optional(() => client.listAccounts()),
    optional(() => client.listMerchants()),
    optional(() => client.listCategories()),
  ])
  return {
    accountList: accounts ?? [],
    accounts: new Map((accounts ?? []).map((a) => [a.id, a.name])) as Names,
    merchants: new Map((merchants ?? []).map((m) => [m.id, m.name])) as Names,
    categories: categoryNames(categories),
  }
}

/**
 * Runs a write that may come back as confirmation_required, turning that into
 * a normal reply (nothing failed: the write waits for the user).
 */
async function confirmable(retry: string, write: () => Promise<string>): Promise<string> {
  try {
    return await write()
  } catch (error) {
    if (error instanceof ConfirmationRequiredError) return formatConfirmationRequired(error, retry)
    throw error
  }
}

const DEFERRED_REMINDER =
  '提醒：這筆仍標著「延到下期」（billing_period_deferred），會算在下一期帳單；修改不會清除這個標記。' +
  '若不該延到下期，用 set_billing_deferred（deferred: false）清除。'

/**
 * 權益 names for transactions that carry a 指定權益 — fetched only when one
 * does, and best-effort: without reward:read the id is shown instead.
 */
async function benefitNamesFor(client: ZenBillClient, rows: Transaction[]): Promise<Names> {
  if (!needsBenefitNames(rows)) return new Map()
  return benefitNames(await optional(() => client.listBenefitSets()))
}

/**
 * Finds the plan period holding a given day: the current one, else the one
 * before (a receipt recorded just after a statement closes). Returns undefined
 * if neither holds it.
 */
async function progressForDay(client: ZenBillClient, planId: string, day: string) {
  for (const offset of [0, -1]) {
    const detail = await client.getRewardPlanProgress(planId, offset)
    if (day >= detail.period_start && day <= detail.period_end) return detail
    if (detail.plan.period_type === 'whole_validity') return detail
  }
  return undefined
}

// --- Reward setup (reward:read / reward:write) ---

const REWARD_WRITE_LIMIT =
  '需要 reward:write。不能刪除方案、權益組、通路群組或點數種類（到 App 刪）。Needs reward:write; plans, 權益組, ' +
  '通路群組 and 點數種類 cannot be deleted by an agent — that stays in the app.'

const WALLET_PLAN_NOTE =
  ' 支付回饋方案（owner_type wallet）＝行動支付自己給的回饋（例如 X 支付的點數），在刷卡建議裡疊加在綁定那張卡的方案上；' +
  '銀行給的「用 X 支付加碼」仍是卡的方案（owner_type account），用 wallet_ids 指定。' +
  ' A 支付回饋方案 (owner_type wallet) is the 行動支付\'s own reward, stacked on the card it is bound to; a bank\'s ' +
  'bonus for paying with a wallet is still a card plan with wallet_ids.'

const PERIOD_TYPES = ['billing_cycle', 'calendar_month', 'calendar_quarter', 'whole_validity'] as const
const uuidList = (what: string) => z.array(z.string()).describe(what)

/** Plan fields shared by create_reward_plan and update_reward_plan. */
const planFieldDocs = {
  rate: 'Reward rate as a decimal: 0.03 = 3%, 0.005 = 0.5%',
  cap_amount: 'Reward cap per period, in unit_label (元 or 點) — the reward, not the spend; omit/null = no cap',
  unit_label: '元 (cash, default) or 點 (points: valued by point_type_id, else 1 點 = 1 unit of currency)',
  currency: 'ISO 4217 the plan counts spend in, e.g. TWD (foreign spend is converted)',
  period_type:
    'When the cap resets: billing_cycle (the card statement), calendar_month, calendar_quarter, whole_validity (once for starts_on~ends_on)',
  starts_on: 'First valid day',
  ends_on: 'Last valid day',
  location_type: 'any (default), domestic (TW), overseas (non-TW) or countries (then give countries)',
  countries: 'ISO 3166-1 alpha-2 codes for location_type countries, e.g. ["JP","KR"]',
  min_single_amount: 'Minimum single transaction amount (in currency) to count',
  inclusion_mode:
    'auto (default: matching expenses count) or manual (nothing counts until marked — for accounts that mix e.g. card swipes and scan-to-pay)',
  note: 'Free-text note, e.g. the bank\'s conditions that cannot be modelled',
  account_ids:
    'Card plan: account UUIDs (list_accounts) sharing this plan\'s cap — usually a card\'s TWD and foreign accounts (≥ 1). ' +
    'Leave out for a 支付回饋方案',
  merchant_ids:
    '指定商家 merchant UUIDs (list_merchants). With designation_mode any (default) 指定商家/群組 OR 指定行動支付 counts',
  excluded_merchant_ids: '排除商家 merchant UUIDs',
  wallet_ids: '指定行動支付 wallet UUIDs (list_wallets) — card plans only (a bank\'s bonus for paying with that wallet)',
  excluded_wallet_ids: '排除行動支付 wallet UUIDs — card plans only',
  benefit_id:
    '所屬權益 UUID (list_benefit_sets): the plan only counts while that 權益 is selected. account_ids must be within that 權益組\'s accounts. Omit/null = always applies (e.g. base reward)',
  day_condition: 'any (default), weekday (平日, non-holidays) or holiday (假日: weekends + national holidays; 補班日 are weekdays)',
  merchant_group_ids: '指定通路群組 UUIDs (list_merchant_groups), combined with merchant_ids',
  excluded_merchant_group_ids: '排除通路群組 UUIDs; a group cannot be both designated and excluded',
  owner_type:
    '歸屬：account（卡的方案，預設）或 wallet（支付回饋方案：行動支付自己給的回饋）。account (card plan, default) or ' +
    'wallet (支付回饋方案: the wallet\'s own reward). A wallet plan takes owner_wallet_ids, no account_ids, benefit_id, ' +
    'wallet_ids or excluded_wallet_ids',
  owner_wallet_ids: '歸屬行動支付 wallet UUIDs (list_wallets) of a 支付回饋方案 (≥ 1)',
  bound_account_ids:
    '限定綁定卡：支付回饋方案只在用這些帳戶綁該支付付款時計入；空＝綁哪張都算。帳單週期（billing_cycle）的支付回饋方案必須給，' +
    '且結帳日相同。Accounts the wallet must be paying from for a 支付回饋方案 to count; empty = any. Required when ' +
    'period_type is billing_cycle (the cards must share a closing day)',
  designation_mode:
    '指定條件：any（任一符合，預設）或 all（全部符合：指定商家／群組 且 指定行動支付都要命中，兩側都設定時才有差別）。' +
    'any (default: merchant side OR wallet side) or all (both must match)',
  point_type_id:
    '點數種類 UUID (list_point_types)：只能用在 unit_label 點 的方案，刷卡建議以它的每點價值折合。Only for unit_label 點; ' +
    'null/omitted = 1 點 counts as 1 unit of currency',
} as const

const OWNER_TYPES = ['account', 'wallet'] as const

const ACCEPTED_WALLETS_APP_ONLY =
  '收款支付（商家／群組收哪些行動支付）只能在 ZenBill App／Web 設定，這裡不會送。The 收款支付 (which wallets a ' +
  'merchant takes) is set in the app only; this tool never sends it. ' +
  CARD_SETTINGS_APP_ONLY
const DESIGNATION_MODES = ['any', 'all'] as const

/** Looks names up best-effort, so outputs show names instead of bare UUIDs. */
async function rewardNames(client: ZenBillClient) {
  const [accounts, merchants, groups, wallets, sets, plans, pointTypes] = await Promise.all([
    optional(() => client.listAccounts()),
    optional(() => client.listMerchants()),
    optional(() => client.listMerchantGroups()),
    optional(() => client.listWallets()),
    optional(() => client.listBenefitSets()),
    optional(() => client.listRewardPlans()),
    optional(() => client.listRewardPointTypes()),
  ])
  const toNames = (rows?: { id: string; name: string }[]): Names => new Map((rows ?? []).map((r) => [r.id, r.name]))
  return {
    accounts: toNames(accounts),
    merchants: toNames(merchants),
    groups: toNames(groups),
    wallets: toNames(wallets),
    banks: bankNamesFromAccounts(accounts),
    plans: toNames(plans),
    sets: sets ?? [],
    pointTypes: pointTypes ?? [],
    merchantList: merchants,
  }
}

/** Finds a 點數種類 by UUID or name (exact, then case-insensitive); an unknown one lists them all. */
function resolvePointType(types: RewardPointType[], ref: string): RewardPointType {
  const needle = ref.trim()
  const hit =
    types.find((t) => t.id === needle) ??
    types.find((t) => t.name === needle) ??
    types.find((t) => t.name.toLowerCase() === needle.toLowerCase())
  if (hit) return hit
  const all = types.map(formatPointType).join('\n') || '(none)'
  throw new Error(`No point type matches「${ref}」. 點數種類:\n${all}`)
}

/**
 * Finds a 權益組 by UUID or name: exact, then case-insensitive, then a unique
 * substring ("CUBE" → "CUBE 權益"). Ambiguity or no match is an error that
 * lists the sets.
 */
async function resolveBenefitSet(client: ZenBillClient, ref: string): Promise<BenefitSet> {
  const sets = await client.listBenefitSets()
  const needle = ref.trim().toLowerCase()
  const exact =
    sets.find((x) => x.id === ref.trim()) ??
    sets.find((x) => x.name === ref.trim()) ??
    sets.find((x) => x.name.toLowerCase() === needle)
  if (exact) return exact
  const partial = sets.filter((x) => x.name.toLowerCase().includes(needle))
  if (partial.length === 1) return partial[0]
  const all = sets.map((x) => `${x.id}  ${x.name}`).join('\n') || '(none)'
  throw new Error(
    partial.length > 1
      ? `「${ref}」matches several 權益組; pass benefit_set_id:\n${all}`
      : `No 權益組 matches「${ref}」. 權益組:\n${all}`,
  )
}

/**
 * Attaches each tool's entry from TOOL_ANNOTATIONS as it is registered, and
 * refuses a tool that has none, so hints are decided in one table instead of
 * at forty call sites and a new tool cannot ship without them.
 */
function requireAnnotations(server: McpServer): void {
  const register = server.tool.bind(server) as (...args: unknown[]) => RegisteredTool
  server.tool = ((...args: unknown[]) => {
    const name = args[0] as string
    const annotations = TOOL_ANNOTATIONS[name]
    if (!annotations) throw new Error(`tool ${name} has no entry in TOOL_ANNOTATIONS`)
    const tool = register(...args)
    tool.annotations = annotations
    return tool
  }) as McpServer['tool']
}

/** Builds an McpServer with every ZenBill tool, all calling through `client`. */
export function createZenBillServer(client: ZenBillClient, hooks: ToolHooks = {}): McpServer {
  const server = new McpServer({ name: 'zenbill', version: '0.0.1' }, { instructions: SERVER_INSTRUCTIONS })
  requireAnnotations(server)
  const reply = (produce: () => Promise<string>) => replyWith(hooks, produce)

  const ARCHIVED_LEDGER_RULE =
    'A ledger marked 已封存 in list_shared_ledgers is read-only: this is refused (409) and nothing is saved. ' +
    'Do not retry; ask the user to unarchive the ledger (取消封存) in the ZenBill app first.'

  server.tool(
    'list_shared_ledgers',
    'List the shared ledgers this user belongs to. Use it to find the ledger_id the other tools need. ' +
      'Ledgers marked [已封存] are archived: they can be read but not written to until the user unarchives them in the ZenBill app.',
    {},
    async () =>
      reply(async () => {
        const ledgers = await client.listLedgers()
        if (ledgers.length === 0) return 'No shared ledgers.'
        return ledgers
          .map((l) => `${l.id}  ${l.name} (${l.currency}, with ${l.partner_name})${l.archived_at ? ' [已封存]' : ''}`)
          .join('\n')
      }),
  )

  server.tool(
    'get_shared_ledger_summary',
    'Totals for a shared ledger: overall spend, each side’s share, and the outstanding receivable balance. Answers "how much do we owe each other".',
    { ledger_id: z.string().describe('Ledger UUID from list_shared_ledgers') },
    async ({ ledger_id }) =>
      reply(async () => {
        const s = await client.getSummary(ledger_id)
        return [
          `Total expenses: ${s.total_expenses}`,
          `Owner share: ${s.owner_share}`,
          `Partner share: ${s.partner_share}`,
          `Receivable balance: ${s.receivable_balance}`,
          `Expense count: ${s.expense_count}`,
        ].join('\n')
      }),
  )

  server.tool(
    'list_shared_expenses',
    'List expenses in a shared ledger, newest first. Supports a date range for reconciling a month. ' +
      'Each line ends with the image count and the first line of the 共同備註 (shared note) when there are any.',
    {
      ledger_id: z.string().describe('Ledger UUID'),
      from: z.string().optional().describe('Inclusive start date, YYYY-MM-DD'),
      to: z.string().optional().describe('Inclusive end date, YYYY-MM-DD'),
      limit: z.number().int().positive().max(200).optional().describe('Max rows (default 50)'),
    },
    async ({ ledger_id, from, to, limit }) =>
      reply(async () => {
        const { expenses, timedOut } = await client.listExpenses(ledger_id, { from, to, limit })
        const note = timedOut
          ? '\n⚠ 已截斷（truncated）：查詢超過 30 秒時間上限，只列出已取得的明細；請縮小日期區間再查。'
          : ''
        if (expenses.length === 0) return (timedOut ? 'No expenses found before the time limit.' : 'No expenses matched.') + note
        return expenses.map(formatSharedExpenseLine).join('\n') + note
      }),
  )

  server.tool(
    'create_shared_expense',
    'Record a shared expense. The result restates the split so the user can catch a miscalculation immediately. ' +
      'This never touches personal accounts or balances — it only writes to the shared ledger. ' +
      ARCHIVED_LEDGER_RULE,
    {
      ledger_id: z.string().describe('Ledger UUID'),
      date: z.string().describe('Date of the expense, YYYY-MM-DD'),
      category: z.string().describe('Category, e.g. food, transport, accommodation, supplies, other'),
      description: z.string().describe('What it was for'),
      payer_name: z.string().describe('Display name of whoever paid'),
      paid_by_owner: z
        .boolean()
        .optional()
        .describe('True if the ledger owner paid, false if the partner did'),
      total_amount: z.number().positive().describe('Total amount paid'),
      split_method: z
        .enum(['EQUAL', 'FULL_OWNER', 'FULL_PARTNER', 'CUSTOM'])
        .describe('EQUAL splits in half; FULL_OWNER/FULL_PARTNER assign the whole cost; CUSTOM needs both amounts'),
      owner_amount: z.number().optional().describe('Owner share, CUSTOM only'),
      partner_amount: z.number().optional().describe('Partner share, CUSTOM only'),
      // Deliberately no list of valid values here: the options live on the
      // user's Google Sheet and change without this description changing. Only
      // what the user actually said belongs in this field.
      partner_payment_method: z
        .string()
        .optional()
        .describe(
          'Which instrument the PARTNER paid with, only if the user said so explicitly. ' +
            'Applies only when the partner paid (paid_by_owner false); leave it out for expenses the owner paid. ' +
            'Never infer or guess one; leave it out when unmentioned.',
        ),
      note: z
        .string()
        .optional()
        .describe(
          '共同備註 (shared note): free text both ledger members see, at most 1000 characters. ' +
            'This is NOT the note on a personal transaction. Leave it out when the user gave none.',
        ),
    },
    async (args) =>
      reply(async () => {
        const created = await client.createExpense({
          ...args,
          split_method: args.split_method as SplitMethod,
        })
        return (
          `Recorded ${created.id}: ${created.description} on ${dayOf(created.date)}\n` +
          formatSplit('owner', 'partner', created) +
          (created.note ? `\nNote: ${created.note}` : '')
        )
      }),
  )

  server.tool(
    'update_shared_expense_note',
    'Replace the 共同備註 (shared note) on a shared expense — the free text both ledger members see. ' +
      'Changes only the note: amounts, split, payer, date and any linked personal account or transaction stay as they are, ' +
      'so it also works on expenses already recorded to an account. Pass an empty string to clear the note. ' +
      'This is not the note on a personal transaction. Images cannot be changed here. ' +
      ARCHIVED_LEDGER_RULE,
    {
      ledger_id: z.string().describe('Ledger UUID'),
      expense_id: z.string().describe('Expense UUID from list_shared_expenses'),
      note: z
        .string()
        .describe('The full new note, at most 1000 characters; replaces the old one. Empty string clears it.'),
    },
    async ({ ledger_id, expense_id, note }) =>
      reply(async () => {
        const updated = await client.updateExpenseNote(ledger_id, expense_id, note)
        return updated.note
          ? `Updated the shared note on ${expense_id}:\n${updated.note}`
          : `Cleared the shared note on ${expense_id}.`
      }),
  )

  server.tool(
    'delete_shared_expense',
    'Remove a shared expense — for undoing one just recorded in error. ' +
      'Expenses linked to a personal transaction are refused; those must be deleted from the ZenBill app. ' +
      ARCHIVED_LEDGER_RULE,
    {
      ledger_id: z.string().describe('Ledger UUID'),
      expense_id: z.string().describe('Expense UUID from list_shared_expenses'),
    },
    async ({ ledger_id, expense_id }) =>
      reply(async () => {
        await client.deleteExpense(ledger_id, expense_id)
        return `Deleted ${expense_id}.`
      }),
  )

  // --- Personal expenses (ADR 0005) ---

  server.tool(
    'list_accounts',
    '列出帳戶（id、類型、幣別、目前餘額、銀行、卡別）。List the user\'s accounts with id, type, currency, current ' +
      'balance, bank and 卡別 (Visa, JCB …; 「不知道」 when a card has none) — use it to find the account_id for ' +
      'create_expense (a card may have separate TWD and JPY accounts), and to tell which cards a merchant\'s 不收的卡 ' +
      '(list_merchants) rules out. STOCK accounts also show shares held and average cost; they are only for ' +
      'buy_stock / sell_stock. Read-only; ' + CARD_SETTINGS_APP_ONLY,
    {
      include_archived: z.boolean().optional().describe('Also list archived accounts (default false)'),
    },
    async ({ include_archived }) =>
      reply(async () => {
        const accounts = (await client.listAccounts()).filter((a) => include_archived || !a.archived_at)
        if (accounts.length === 0) return 'No accounts.'
        return accounts
          .map((a) => {
            const closing = a.closing_day ? `, closes day ${a.closing_day}` : ''
            const archived = a.archived_at ? ' [archived]' : ''
            const holding = formatStockAccountHolding(a)
            const bankName = a.bank?.short_name || a.bank?.name
            const card = [bankName ? `bank ${bankName}` : '', accountCardNetwork(a)].filter(Boolean).join(', ')
            return (
              `${a.id}  ${a.name}  ${a.type} ${a.currency}  balance ${a.balance}${closing}` +
              `${card ? `, ${card}` : ''}${holding ? `, ${holding}` : ''}${archived}`
            )
          })
          .join('\n')
      }),
  )

  server.tool(
    'list_merchants',
    '列出／搜尋商家。List or search the user\'s merchants (case-insensitive name match), with their default ' +
      'category, account, country, 行動支付 (wallet) and 預設權益 (default benefit, shown by name with reward:read), ' +
      'plus its 不收的卡 (cards the shop does not take, by bank and 卡別; a merchant without its own setting uses its ' +
      '通路群組\' — those need reward:read to be read). The 預設權益 is applied by the app only — create_expense never ' +
      'fills it in. Reuse an existing merchant before creating one. ' + CARD_SETTINGS_APP_ONLY,
    {
      query: z.string().optional().describe('Substring of the merchant name to match'),
      limit: z.number().int().positive().max(500).optional().describe('Max rows (default 50)'),
    },
    async ({ query, limit }) =>
      reply(async () => {
        const [merchants, categories, accounts, wallets, sets, groups] = await Promise.all([
          client.listMerchants(),
          optional(() => client.listCategories()),
          optional(() => client.listAccounts()),
          optional(() => client.listWallets()),
          optional(() => client.listBenefitSets()),
          optional(() => client.listMerchantGroups()),
        ])
        const needle = query?.trim().toLowerCase()
        const matched = needle ? merchants.filter((m) => m.name.toLowerCase().includes(needle)) : merchants
        if (matched.length === 0) return needle ? `No merchant matches "${query}".` : 'No merchants.'

        const categoryName = new Map<string, string>()
        const walk = (nodes: Category[]) =>
          nodes.forEach((c) => {
            categoryName.set(c.id, c.name)
            walk(c.children ?? [])
          })
        walk(categories ?? [])
        const names = {
          categories: categoryName,
          accounts: new Map((accounts ?? []).map((a) => [a.id, a.name])),
          wallets: new Map((wallets ?? []).map((w) => [w.id, w.name])),
          benefits: benefitNames(sets),
        }

        const cardNames = { banks: bankNamesFromAccounts(accounts), wallets: names.wallets }
        const max = limit ?? 50
        const lines = matched.slice(0, max).map((m) => {
          const note = merchantCardExclusionsNote(m, groups, cardNames)
          return `${formatMerchant(m, names)}${note ? `  ${note}` : ''}`
        })
        if (matched.length > max) lines.push(`… ${matched.length - max} more; narrow with query.`)
        lines.push(
          groups
            ? '沒標「不收的卡」的商家：商家和它的通路群組都沒設定，所有卡都收。'
            : '沒標「不收的卡」的商家：商家自己沒設定；通路群組的設定要 reward:read 才讀得到，可能另有限制。',
        )
        return lines.join('\n')
      }),
  )

  server.tool(
    'list_wallets',
    '列出行動支付（Apple Pay、全支付・PayPay…）。List the user\'s 行動支付 (wallets): the payment instruments a ' +
      'transaction can go through, for wallet_id on create_expense / update_transaction. A "〇〇・PayPay" entry ' +
      'is that app scanning a PayPay code and is separate from the app itself. Each shows its kind: 感應支付 ' +
      '(contactless, the bound card is what the shop sees, so the merchant\'s 不收的卡 applies) or 掃碼支付 (scan). ' +
      'The list is managed by the user; agents cannot add or delete wallets. Read-only; ' + CARD_SETTINGS_APP_ONLY,
    {},
    async () =>
      reply(async () => {
        const wallets = await client.listWallets()
        if (wallets.length === 0) return 'No wallets.'
        return wallets.map((w) => `${w.id}  ${w.name}  ${walletKindLabel(w.kind)}`).join('\n')
      }),
  )

  server.tool(
    'create_merchant',
    '新建商家（同名已存在會被拒絕，先用 list_merchants 查）。Create a merchant. A duplicate name is refused, so ' +
      'search with list_merchants first. Optional defaults are applied by the app when the user records at this merchant. ' +
      CARD_SETTINGS_APP_ONLY,
    {
      name: z.string().min(1).describe('Merchant name as it should appear, e.g. the shop name on the receipt'),
      default_category_id: z.string().optional().describe('Category UUID from list_categories'),
      default_account_id: z.string().optional().describe('Account UUID from list_accounts'),
      default_country: z.string().optional().describe('ISO 3166-1 alpha-2, e.g. JP — the shop\'s country'),
      default_wallet_id: z
        .string()
        .optional()
        .describe('行動支付 UUID from list_wallets — how the user usually pays here; omit for card/cash'),
    },
    async (args) =>
      reply(async () => {
        const m = await client.createMerchant(args)
        const benefits = m.default_benefit_id ? benefitNames(await optional(() => client.listBenefitSets())) : new Map()
        return `Created merchant ${formatMerchant(m, { benefits })}`
      }),
  )

  server.tool(
    'list_categories',
    '列出支出分類樹。List the expense category tree (parent, then indented children). Prefer a child category; ' +
      'use the merchant\'s default category when it has one. include_income adds INCOME categories (for create_card_income).',
    {
      include_income: z.boolean().optional().describe('Also list INCOME categories (default false)'),
    },
    async ({ include_income }) =>
      reply(async () => {
        const tree = (await client.listCategories()).filter((c) => include_income || c.type === 'EXPENSE')
        if (tree.length === 0) return 'No categories.'
        return flattenCategories(tree).join('\n')
      }),
  )

  server.tool(
    'find_similar_transactions',
    '查重複：同帳戶、同一天、同金額的交易。Duplicate check before recording: transactions on the same account, ' +
      'same day, whose amount OR original_amount equals the given amount. Run it before create_expense; ' +
      'flag any hit to the user as a possible duplicate.',
    {
      account_id: z.string().describe('Account UUID'),
      date: dateParam('Day of the expense'),
      amount: z.number().positive().describe('Amount in the account currency, or the original foreign amount'),
    },
    async ({ account_id, date, amount }) =>
      reply(async () => {
        const txs = await client.findSimilarTransactions(account_id, date, amount)
        if (txs.length === 0) return 'No similar transactions — not a duplicate.'
        const benefits = await benefitNamesFor(client, txs)
        return `${txs.length} possible duplicate(s):\n` + txs.map((t) => formatTransaction(t, undefined, benefits)).join('\n')
      }),
  )

  server.tool(
    'create_expense',
    '新增一筆個人支出（記入後扣帳戶餘額）。' +
      AGENT_WRITE_LIMIT +
      ' Record one EXPENSE on an account; the balance moves with it. ' +
      STOCK_ACCOUNT_RULE +
      ' ' +
      AMOUNT_RULE +
      ' ' +
      WALLET_RULE +
      ' Optionally mark it as counted toward reward plans (reward_plan_ids); the result reports each mark and ' +
      'the plans\' progress after the write. Only call after the user has confirmed the entry.',
    {
      account_id: z.string().describe('Account UUID from list_accounts'),
      date: dateParam('Day of the expense'),
      amount: z.number().positive().describe('Stored amount in the account\'s currency'),
      category_id: z.string().optional().describe('Category UUID (merchant default if it has one)'),
      merchant_id: z.string().optional().describe('Merchant UUID from list_merchants / create_merchant'),
      wallet_id: z
        .string()
        .optional()
        .describe(
          '行動支付 UUID from list_wallets. PayPay scan → 「〇〇・PayPay」; physical card or cash → omit. ' +
            'Not filled from the account default.',
        ),
      note: z.string().optional().describe('Free text, e.g. an item summary from the receipt'),
      original_amount: z
        .number()
        .positive()
        .optional()
        .describe('Foreign amount when the account currency differs from what was paid'),
      original_currency: z.string().optional().describe('ISO 4217 of original_amount, e.g. JPY'),
      exchange_rate: z.number().positive().optional().describe('Rate used, if known (1 original = rate account currency)'),
      country_override: z
        .string()
        .optional()
        .describe('ISO 3166-1 alpha-2 where it was spent, only when the merchant/currency would not imply it'),
      reward_plan_ids: z
        .array(z.string())
        .optional()
        .describe('Reward plan UUIDs to mark this expense as counted in (needed for manual-inclusion plans)'),
    },
    async ({ date, reward_plan_ids, ...fields }) =>
      reply(async () => {
        const tx = await client.createPersonalExpense({ ...fields, type: 'EXPENSE', occurred_at: occurredAt(date) })
        const account = await optional(() => client.getAccount(tx.account_id))
        const lines = [
          `Recorded ${formatTransaction(tx, account?.currency)}`,
          account ? `Account ${account.name}: balance now ${account.balance} ${account.currency}` : '',
        ].filter(Boolean)

        const planIds = reward_plan_ids ?? []
        if (planIds.length > 0) {
          const failed: string[] = []
          lines.push('Reward marks:')
          for (const planId of planIds) {
            try {
              await client.setRewardMark(planId, tx.id, true)
              lines.push(`  ok      ${planId} marked as counted`)
            } catch (error) {
              failed.push(planId)
              lines.push(`  FAILED  ${planId}: ${(error as Error).message}`)
            }
          }
          if (failed.length > 0) {
            lines.push(
              `The expense WAS recorded (${tx.id}); only ${failed.length} mark(s) failed. ` +
                'Tell the user, and do not re-create the expense.',
            )
          }

          lines.push('Progress after write:')
          for (const planId of planIds) {
            try {
              const detail = await progressForDay(client, planId, dayOf(tx.occurred_at))
              if (!detail) {
                lines.push(`  ${planId}: this expense falls outside the plan's current and previous period`)
                continue
              }
              const counted = detail.included_transactions.some((r) => r.transaction.id === tx.id)
              lines.push(formatProgress(detail).replace(/^/gm, '  ') + `\n    this expense: ${counted ? 'counted' : 'NOT counted'}`)
            } catch (error) {
              lines.push(`  ${planId}: progress unavailable — ${(error as Error).message}`)
            }
          }
        }
        return lines.join('\n')
      }),
  )

  const updateShape = {
    transaction_id: z.string().describe('Transaction UUID (list_transactions / create_expense)'),
    account_id: z.string().optional().describe('Move it to another account'),
    date: dateParam('New day').optional(),
    amount: z.number().positive().optional().describe('New stored amount in the account\'s currency'),
    category_id: z.string().optional().describe('Category UUID'),
    merchant_id: z.string().optional().describe('Merchant UUID'),
    wallet_id: z
      .string()
      .nullable()
      .optional()
      .describe('行動支付 UUID from list_wallets; null clears it (paid by physical card / cash); omit to keep'),
    note: z.string().optional().describe('New note ("" empties it)'),
    original_amount: z.number().positive().optional(),
    original_currency: z.string().optional(),
    exchange_rate: z.number().positive().optional(),
    country_override: z
      .string()
      .nullable()
      .optional()
      .describe('ISO 3166-1 alpha-2; null or "" clears the override'),
    benefit_id: z
      .string()
      .nullable()
      .optional()
      .describe('指定權益 UUID (list_benefit_sets; 依消費當天 權益組 only); null clears it; omit to keep'),
  }

  const updateTransaction = async ({
    transaction_id,
    date,
    ...fields
  }: { transaction_id: string; date?: string } & UpdatePersonalExpenseBody) =>
    reply(async () => {
      const body: UpdatePersonalExpenseBody = { ...fields, ...(date ? { occurred_at: occurredAt(date) } : {}) }
      if (Object.keys(body).length === 0) return 'Nothing to change: pass at least one field.'
      const tx = await client.updateTransaction(transaction_id, body)
      const [account, benefits] = await Promise.all([
        optional(() => client.getAccount(tx.account_id)),
        benefitNamesFor(client, [tx]),
      ])
      return [
        `Updated ${formatTransaction(tx, account?.currency, benefits)}`,
        account ? `Account ${account.name}: balance now ${account.balance} ${account.currency}` : '',
        tx.billing_period_deferred ? DEFERRED_REMINDER : '',
      ]
        .filter(Boolean)
        .join('\n')
    })

  const UPDATE_DESCRIPTION =
    '修改交易（直接寫入，不需確認）。' +
    RECONCILE_LIMIT +
    ' Change a transaction; omitted fields stay as they are. Same side effects as the app: the balance follows, ' +
    'a 延到下期 mark is NOT cleared (the reply reminds you when the row is still deferred — clear it with ' +
    'set_billing_deferred), and changing the amount of a row that belongs to a shared expense does NOT change ' +
    'the shared split. Tell the user these before writing when they apply. ' +
    STOCK_ACCOUNT_RULE +
    ' ' +
    AMOUNT_RULE +
    ' ' +
    WALLET_RULE

  server.tool('update_transaction', UPDATE_DESCRIPTION, updateShape, updateTransaction)
  server.tool(
    'update_agent_expense',
    '舊名，請改用 update_transaction（同一個工具）。Deprecated alias of update_transaction — prefer update_transaction. ' +
      UPDATE_DESCRIPTION,
    updateShape,
    updateTransaction,
  )

  const deleteShape = {
    transaction_id: z.string().describe('Transaction UUID (list_transactions / create_expense)'),
    confirm: z
      .string()
      .optional()
      .describe(
        'impact_hash from a previous confirmation_required — ONLY after the user saw the impacts and agreed. Never set it on your own.',
      ),
  }

  const deleteTransaction = async ({ transaction_id, confirm }: { transaction_id: string; confirm?: string }) =>
    reply(() =>
      confirmable(`delete_transaction with transaction_id "${transaction_id}"`, async () => {
        await client.deleteTransaction(transaction_id, confirm)
        return `Deleted ${transaction_id}; the account balance is restored.` + (confirm ? ' The confirmed side effects were applied.' : '')
      }),
    )

  const STOCK_DELETE_RULE =
    '股票買賣紀錄（buy_stock／sell_stock 或 App 的買入／賣出）需要 stock:delete（高權限；transaction:write、' +
    'transaction:reconcile 都不夠），而且一律兩段式。Deleting a stock buy or sell needs stock:delete (elevated; ' +
    'transaction:write and transaction:reconcile do not cover it) and always comes back with confirmation_required ' +
    'first: the impacts list holdings X→Y, average cost A→B and the bank/cash account ±N, because the stock account ' +
    'is replayed from the remaining trades and the cash side is refunded or charged back. The backend refuses (422, ' +
    'with the reason) when the remaining trades cannot be replayed — e.g. a later sell would sell more than is held, ' +
    'or a trade note cannot be read; tell the user the reason, do not retry. '

  const DELETE_DESCRIPTION =
    '刪除交易（餘額還原）。' +
    RECONCILE_LIMIT +
    ' Delete a transaction; the balance is restored. Side effects are the same as in the app: a row that belongs ' +
    'to a shared expense deletes that shared expense too (settled or not; the Sheet row disappears and the partner ' +
    'is notified), a row used as a settlement payment clears that settled state, and a linked invoice stays and ' +
    'becomes unrecorded again. A row that belongs to a shared expense in an archived ledger (已封存) is refused ' +
    '(409): tell the user to unarchive that ledger in the ZenBill app first. ' +
    STOCK_DELETE_RULE +
    CONFIRM_RULE

  server.tool('delete_transaction', DELETE_DESCRIPTION, deleteShape, deleteTransaction)
  server.tool(
    'delete_agent_expense',
    '舊名，請改用 delete_transaction（同一個工具）。Deprecated alias of delete_transaction — prefer delete_transaction. ' +
      DELETE_DESCRIPTION,
    deleteShape,
    deleteTransaction,
  )

  // --- Reconcile (transaction:read / transaction:reconcile, ADR 0007) ---

  server.tool(
    'list_transactions',
    '列出一個帳戶的交易（對帳用）。List one account\'s transactions for reconciling: cycle_end (a credit card\'s ' +
      'billing cycle, the same rows as the app\'s 本期 — 延到下期 aware) or from + to (a plain date range, both ' +
      'required). Includes TRANSFERs into the account, shown as 轉入 (a card\'s payments). Each line marks 發票, ' +
      '共同支出〈帳本〉, 延到下期 and agent 建立／agent 修改; the reply ends with counts and totals per type. Fetches ' +
      'up to 20 pages of 100 and says so when truncated. Needs transaction:read. Read-only.',
    {
      account_id: z.string().describe('Account UUID from list_accounts'),
      cycle_end: dateParam('Billing cycle end (a closing date of this credit card); instead of from/to').optional(),
      from: dateParam('Range start (inclusive); requires to').optional(),
      to: dateParam('Range end (inclusive); requires from').optional(),
      type: z.enum(['EXPENSE', 'INCOME', 'TRANSFER']).optional().describe('Only this type'),
    },
    async ({ account_id, cycle_end, from, to, type }) =>
      reply(async () => {
        if (cycle_end && (from || to)) return 'Use either cycle_end or from + to, not both.'
        if ((from == null) !== (to == null)) return 'from and to must be given together (one alone is ignored by the API).'
        if (!cycle_end && !from) return 'Give cycle_end, or both from and to.'
        if (from && to && from > to) return 'from must not be after to.'
        const [result, names] = await Promise.all([
          client.listTransactions({ account_id, cycle_end, start_date: from, end_date: to, type }),
          transactionNames(client),
        ])
        const account = names.accountList.find((a) => a.id === account_id)
        const benefits = await benefitNamesFor(client, result.rows)
        return formatTransactionList(result, {
          accountId: account_id,
          currency: account?.currency ?? result.rows.find((r) => r.account?.currency)?.account?.currency,
          accounts: names.accounts,
          merchants: names.merchants,
          categories: names.categories,
          benefits,
          cycle: !!cycle_end,
          accountLabel: account ? `${account.name} (${account_id})` : account_id,
          rangeLabel: cycle_end ? `本期 cycle_end ${cycle_end}` : `${from}~${to}`,
          typeFilter: type,
        })
      }),
  )

  server.tool(
    'get_transaction',
    '讀一筆交易的完整資料，含權益判定來源與所屬共同支出。Read one transaction: amounts, merchant, category, 行動支付, ' +
      'the resolved 權益 with its source (手動指定 / 依切換紀錄 / 當月權益), the shared expense it belongs to (settled ' +
      'or not), invoice, 延到下期 and who created / last changed it. Needs transaction:read. Read-only.',
    { transaction_id: z.string().describe('Transaction UUID') },
    async ({ transaction_id }) =>
      reply(async () => {
        const [tx, names] = await Promise.all([client.getTransaction(transaction_id), transactionNames(client)])
        const account = names.accountList.find((a) => a.id === tx.account_id)
        const benefits = await benefitNamesFor(client, [tx])
        const lines = [
          formatReconcileRow(tx, {
            accountId: tx.account_id,
            currency: account?.currency,
            accounts: names.accounts,
            merchants: names.merchants,
            categories: names.categories,
            benefits,
          }),
          `  account: ${account ? `${account.name} (${tx.account_id})` : tx.account_id}`,
        ]
        const linked = tx.linked_shared_expense
        if (linked) {
          lines.push(
            `  共同支出：〈${linked.ledger_name}〉明細 ${linked.id}（${linked.settled ? '已結清' : '未結清'}）— ` +
              '刪除這筆會一併刪除該分帳明細；改金額不會同步分攤',
          )
        } else if (tx.shared_expense) {
          lines.push(`  共同支出：〈${tx.shared_expense.ledger_name}〉明細 ${tx.shared_expense.expense_id}`)
        }
        if (tx.invoice_id) lines.push(`  發票：${tx.invoice_id}（綁定發票只能在 App 改）`)
        lines.push(`  延到下期：${tx.billing_period_deferred ? '是' : '否'}`)
        lines.push(
          `  created_by ${tx.created_by_actor}` + (tx.updated_by_actor ? `, last updated_by ${tx.updated_by_actor}` : ''),
        )
        return lines.join('\n')
      }),
  )

  server.tool(
    'set_billing_deferred',
    '標記或清除「延到下期」。Mark transactions 延到下期 (counted in the next billing cycle) or clear the mark ' +
      '(deferred: false) — e.g. a charge the bank posted after the closing day. Only the user\'s own transactions ' +
      'change; other ids are skipped, and the reply says how many of the requested changed. Needs transaction:reconcile (elevated).',
    {
      transaction_ids: z.array(z.string()).min(1).max(200).describe('Transaction UUIDs'),
      deferred: z.boolean().describe('true = 延到下期; false = clear it'),
    },
    async ({ transaction_ids, deferred }) =>
      reply(async () => {
        const { updated_count } = await client.setBillingDeferred(transaction_ids, deferred)
        const what = deferred ? 'marked 延到下期' : 'cleared 延到下期'
        const skipped = transaction_ids.length - updated_count
        return (
          `${updated_count} of ${transaction_ids.length} transaction(s) ${what}.` +
          (skipped > 0 ? ` ${skipped} skipped: not found or not the user's (the API does not say which).` : '')
        )
      }),
  )

  server.tool(
    'create_card_income',
    '記一筆信用卡回饋收入（INCOME）。Record a credit card 回饋 / cashback as INCOME on a CREDIT account — the only ' +
      'INCOME an agent may create. category_id must be an INCOME category (list_categories include_income). Other ' +
      'account types are refused (403); wallet, transfer target and invoice cannot be set. The balance moves with ' +
      'it. Needs transaction:reconcile (elevated). Only call after the user confirmed the entry.',
    {
      account_id: z.string().describe('CREDIT account UUID from list_accounts'),
      date: dateParam('Day the 回饋 was credited'),
      amount: z.number().positive().describe('Stored amount in the account\'s currency'),
      category_id: z.string().describe('INCOME category UUID (list_categories include_income: true)'),
      merchant_id: z.string().optional().describe('Merchant UUID, if the 回饋 is tied to one'),
      note: z.string().optional().describe('e.g. 「11 月刷卡回饋」'),
    },
    async ({ date, ...fields }) =>
      reply(async () => {
        const tx = await client.createCardIncome({ ...fields, occurred_at: occurredAt(date) })
        const account = await optional(() => client.getAccount(tx.account_id))
        return [
          `Recorded ${formatReconcileRow(tx, { accountId: tx.account_id, currency: account?.currency })}`,
          account ? `Account ${account.name}: balance now ${account.balance} ${account.currency}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      }),
  )

  server.tool(
    'mark_reward_plan',
    '對交易做回饋方案「計入／不計入」標記，或清除標記。Mark a transaction as counted (included) or not counted ' +
      '(excluded) in a reward plan, or clear the mark so the plan\'s own rule decides again. reward:mark covers ' +
      'agent-created transactions; transaction:reconcile (elevated) also the user\'s own.',
    {
      plan_id: z.string().describe('Reward plan UUID from list_reward_plans / list_reward_progress'),
      transaction_id: z.string().describe('Transaction UUID'),
      mark: z.enum(['included', 'excluded', 'clear']).describe('included = 計入, excluded = 不計入, clear = 清除標記'),
    },
    async ({ plan_id, transaction_id, mark }) =>
      reply(async () => {
        if (mark === 'clear') {
          await client.clearRewardMark(plan_id, transaction_id)
          return `Cleared the mark (清除標記) on ${transaction_id} for plan ${plan_id}; the plan's own rule applies again.`
        }
        await client.setRewardMark(plan_id, transaction_id, mark === 'included')
        return `Marked ${transaction_id} as ${mark === 'included' ? 'counted (計入)' : 'not counted (不計入)'} in plan ${plan_id}.`
      }),
  )

  // --- Stocks (stock:write, elevated; search with account:read) ---

  const STOCK_TRADE_RULE =
    '需要 stock:write（高權限）。Needs stock:write (elevated). Trades today at the price given (no back-dating, no ' +
    'fees or tax). The cash account is required and must be a bank or cash account, not a STOCK account (422). ' +
    'The cash account moves by shares × price_per_share in its own currency without conversion, so use one in the ' +
    'stock\'s currency (TW → TWD, US → USD). Only call after the user confirmed shares, price and account.'

  /** The holding already open for this symbol, so a second buy goes into it instead of a new stock account. */
  const sameSymbol = (a: string, b: string) => {
    const norm = (s: string) => s.trim().toUpperCase().replace(/\.(TW|TWO)$/, '')
    return norm(a) === norm(b)
  }

  server.tool(
    'search_stocks',
    '查股票代號。Search stock symbols by code or name, for buy_stock. market TW (台股) or US; omitted searches ' +
      'both. Needs account:read. Read-only.',
    {
      q: z.string().min(1).describe('Code or name, e.g. 2330 or 台積電, AAPL or Apple'),
      market: z.enum(['TW', 'US']).optional().describe('TW or US; omit to search both'),
    },
    async ({ q, market }) =>
      reply(async () => {
        const markets: StockMarket[] = market ? [market] : ['TW', 'US']
        const settled = await Promise.allSettled(markets.map((m) => client.searchStocks(q, m)))
        const results: StockSearchResult[] = []
        for (const r of settled) if (r.status === 'fulfilled') results.push(...r.value)
        if (results.length === 0) {
          const failed = settled.find((r) => r.status === 'rejected')
          if (failed) throw failed.reason
        }
        return formatStockSearch(results, q)
      }),
  )

  server.tool(
    'buy_stock',
    '買股票：從銀行或現金帳戶扣款，增加持股並更新均價。Buy stock, paid from a bank or cash account ' +
      '(from_account_id). For a stock already held pass its STOCK account_id (list_accounts); for a new one pass ' +
      'stock_symbol + stock_market (+ stock_name) from search_stocks — a symbol already held without account_id is ' +
      'refused, so the holding is not split. ' +
      STOCK_TRADE_RULE +
      ' The reply gives the amount paid, the cash account balance, shares held, average cost and the stock account balance.',
    {
      account_id: z.string().optional().describe('STOCK account UUID from list_accounts, to add to that holding'),
      stock_symbol: z.string().max(20).optional().describe('Symbol from search_stocks, for a stock not held yet'),
      stock_market: z.enum(['TW', 'US']).optional().describe('TW or US, with stock_symbol'),
      stock_name: z.string().optional().describe('Name from search_stocks; becomes the new stock account\'s name'),
      shares: z.number().positive().describe('Shares bought (fractions allowed)'),
      price_per_share: z.number().positive().describe('Price per share in the stock\'s currency'),
      from_account_id: z.string().describe('Bank or cash account UUID the money comes from (required)'),
    },
    async ({ account_id, stock_symbol, stock_market, stock_name, shares, price_per_share, from_account_id }) =>
      reply(async () => {
        let symbol = stock_symbol
        let market = stock_market
        if (account_id) {
          if (!symbol || !market) {
            let held
            try {
              held = await client.getAccount(account_id)
            } catch (error) {
              throw new ToolInputError(
                `Could not read account ${account_id} to fill stock_symbol and stock_market ` +
                  `(${(error as Error).message}); call again with stock_symbol and stock_market as well.`,
              )
            }
            if (held.type !== 'STOCK' || !held.stock_symbol || (held.stock_market !== 'TW' && held.stock_market !== 'US')) {
              throw new ToolInputError(`${account_id} is not a stock account; pick a STOCK account from list_accounts.`)
            }
            symbol = symbol || held.stock_symbol
            market = market || (held.stock_market as StockMarket)
          }
        } else {
          if (!symbol || !market) {
            throw new ToolInputError(
              'Give account_id (a STOCK account already held) or stock_symbol + stock_market (from search_stocks).',
            )
          }
          const accounts = await optional(() => client.listAccounts())
          const existing = accounts?.find(
            (a) => a.type === 'STOCK' && !a.archived_at && a.stock_market === market && sameSymbol(a.stock_symbol ?? '', symbol!),
          )
          if (existing) {
            throw new ToolInputError(
              `The user already holds ${existing.stock_symbol} in ${existing.name} (${existing.id}); ` +
                'call again with account_id set to it so the shares join that holding.',
            )
          }
        }
        const stock = await client.buyStock({
          ...(account_id ? { account_id } : {}),
          stock_symbol: symbol!,
          stock_market: market!,
          ...(stock_name ? { stock_name } : {}),
          shares,
          price_per_share,
          from_account_id,
        })
        const cash = await optional(() => client.getAccount(from_account_id))
        return formatStockTrade({ side: 'buy', shares, price_per_share, stock, cash_account_id: from_account_id, cash })
      }),
  )

  server.tool(
    'sell_stock',
    '賣股票：減少持股，賣得的錢存入銀行或現金帳戶。Sell shares of a STOCK account (list_accounts shows shares held) ' +
      'into a bank or cash account (to_account_id). ' +
      STOCK_TRADE_RULE +
      ' The reply gives the amount received, the cash account balance, shares left, average cost and the stock account balance.',
    {
      account_id: z.string().describe('STOCK account UUID from list_accounts'),
      shares: z.number().positive().describe('Shares sold, at most the shares held'),
      price_per_share: z.number().positive().describe('Price per share in the stock\'s currency'),
      to_account_id: z.string().describe('Bank or cash account UUID the money goes to (required)'),
    },
    async ({ account_id, shares, price_per_share, to_account_id }) =>
      reply(async () => {
        const stock = await client.sellStock({ account_id, shares, price_per_share, to_account_id })
        const cash = await optional(() => client.getAccount(to_account_id))
        return formatStockTrade({ side: 'sell', shares, price_per_share, stock, cash_account_id: to_account_id, cash })
      }),
  )

  // --- Credit card statements (statement:read / statement:write, ADR 0007) ---

  const accountNameMap = async (): Promise<Names> =>
    new Map(((await optional(() => client.listAccounts())) ?? []).map((a) => [a.id, a.name]))

  server.tool(
    'get_statement',
    '查信用卡某一期帳單：應繳、預估、差額、已繳。Read a credit card billing cycle: dates, due date, amount_due ' +
      '(from the saved statement, else the estimate), estimated_amount_due = cycle_net + carryover, diff (statement − ' +
      'estimate), amount_paid, remaining, and the saved statement with its source (manual / skill / agent). Give ' +
      'cycle_end, or latest_closed: true for the most recent closed cycle. Needs statement:read. Read-only.',
    {
      account_id: z.string().describe('Credit card account UUID from list_accounts'),
      cycle_end: dateParam('Cycle end (a closing date of the card)').optional(),
      latest_closed: z.boolean().optional().describe('true = the most recent closed cycle'),
    },
    async ({ account_id, cycle_end, latest_closed }) =>
      reply(async () => {
        if (cycle_end && latest_closed) return 'Give either cycle_end or latest_closed, not both.'
        if (!cycle_end && !latest_closed) return 'Give cycle_end, or latest_closed: true.'
        const [view, names] = await Promise.all([
          cycle_end ? client.getStatement(account_id, cycle_end) : client.getLatestClosedStatement(account_id),
          accountNameMap(),
        ])
        return formatStatementView(view, names.get(view.account_id))
      }),
  )

  const statementRow = z.object({
    account_id: z.string().describe('Credit card account UUID'),
    cycle_end: dateParam('Cycle end: a closing date of that card'),
    amount_due: z.number().describe('本期應繳總額 from the bank statement'),
    minimum_due: z.number().optional().describe('最低應繳'),
    due_date: dateParam('繳款截止日; required when the card has no payment due day set').optional(),
    statement_date: dateParam('帳單日 printed on the statement').optional(),
    previous_balance: z.number().optional().describe('上期應繳'),
    payments_credited: z.number().optional().describe('已繳／入帳的繳款'),
    new_charges: z.number().optional().describe('本期新增消費'),
    note: z.string().optional(),
  })

  server.tool(
    'save_statements',
    '存一到多張信用卡帳單（全有或全無）。Save 1–50 credit card statements in one all-or-nothing write; each row ' +
      'REPLACES that card\'s statement for the cycle (omitted fields are cleared). Does not touch balances. A bad row ' +
      'fails the whole batch (400 names the row). Overwriting an agent / skill statement needs no confirmation; ' +
      'overwriting a MANUAL one does. ' +
      CONFIRM_RULE +
      ' dry_run: true validates everything (confirmation included) and writes nothing. idempotency_key (a UUID, new ' +
      'per import) creates one 「信用卡帳單已更新」notification for the batch, never twice for the same key. The ' +
      'reply shows each row\'s amount_due vs estimated_amount_due and the diff. Needs statement:write (elevated).',
    {
      statements: z.array(statementRow).min(1).max(50),
      dry_run: z.boolean().optional().describe('Validate only, write nothing'),
      confirm: z
        .string()
        .optional()
        .describe('impact_hash from a previous confirmation_required — ONLY after the user agreed. Never set it on your own.'),
      idempotency_key: z.string().uuid().optional().describe('UUID for this import; enables the notification'),
    },
    async ({ statements, dry_run, confirm, idempotency_key }) =>
      reply(() =>
        confirmable('save_statements with the same statements (and dry_run / idempotency_key)', async () => {
          const result = await client.saveStatements(statements as StatementRow[], { dry_run, confirm, idempotency_key })
          return formatSaveStatementsResult(result, await accountNameMap())
        }),
      ),
  )

  server.tool(
    'delete_statement',
    '刪除信用卡某一期帳單（不影響餘額）。Delete a card\'s statement for one cycle; balances are untouched and a cycle ' +
      'without a statement also succeeds. Deleting a MANUAL statement needs confirmation. ' +
      CONFIRM_RULE +
      ' Needs statement:write (elevated).',
    {
      account_id: z.string().describe('Credit card account UUID'),
      cycle_end: dateParam('Cycle end'),
      confirm: z
        .string()
        .optional()
        .describe('impact_hash from a previous confirmation_required — ONLY after the user agreed. Never set it on your own.'),
    },
    async ({ account_id, cycle_end, confirm }) =>
      reply(() =>
        confirmable(`delete_statement with account_id "${account_id}" and cycle_end "${cycle_end}"`, async () => {
          await client.deleteStatement(account_id, cycle_end, confirm)
          return `Deleted the statement of ${account_id} for cycle ${cycle_end} (a cycle without one also reports success).`
        }),
      ),
  )

  // --- Reward plans ---

  server.tool(
    'list_reward_progress',
    '回饋方案進度總覽：已刷、上限、還能刷多少、預估回饋。Reward-plan progress overview: qualifying spend, spend cap, ' +
      'remaining spend before the cap and estimated reward, per active plan. Answers "還能刷多少" / "哪些快封頂". ' +
      'Without account_id: every active plan, current period, capped first. With account_id: that account\'s plans, ' +
      'any period via offset. Spend figures are in the plan currency; refunds are not deducted.',
    {
      account_id: z.string().optional().describe('Only plans covering this account'),
      offset: z
        .number()
        .int()
        .min(-240)
        .max(0)
        .optional()
        .describe('Period: 0 = current (default), -1 = previous …; requires account_id'),
    },
    async ({ account_id, offset }) =>
      reply(async () => {
        if (offset && !account_id) {
          return 'offset needs account_id (or use get_reward_plan_progress for one plan).'
        }
        const rows = account_id
          ? await client.getAccountRewardProgress(account_id, offset ?? 0)
          : await client.listRewardProgress()
        if (rows.length === 0) return 'No active reward plans.'
        return rows.map(formatProgress).join('\n')
      }),
  )

  server.tool(
    'get_reward_plan_progress',
    '單一回饋方案某期的進度與明細。One reward plan\'s progress for a period, with counts of counted / not-counted ' +
      'expenses; optionally lists them. Spend figures are in the plan currency; refunds are not deducted.',
    {
      plan_id: z.string().describe('Reward plan UUID from list_reward_progress'),
      offset: z.number().int().min(-240).max(0).optional().describe('0 = current period (default), -1 = previous …'),
      transactions: z
        .enum(['none', 'included', 'all'])
        .optional()
        .describe('List transactions: none (default), included only, or included + excluded'),
      limit: z.number().int().positive().max(200).optional().describe('Max rows per list (default 20)'),
    },
    async ({ plan_id, offset, transactions, limit }) =>
      reply(async () => {
        const d = await client.getRewardPlanProgress(plan_id, offset ?? 0)
        const lines = [
          formatProgress(d),
          `  ${d.included_transactions.length} counted, ${d.excluded_transactions.length} not counted`,
        ]
        const max = limit ?? 20
        const shown = [
          ...(transactions === 'included' || transactions === 'all' ? d.included_transactions.slice(0, max) : []),
          ...(transactions === 'all' ? d.excluded_transactions.slice(0, max) : []),
        ]
        const benefits = await benefitNamesFor(client, shown.map((r) => r.transaction))
        const list = (title: string, rows: RewardProgressTransaction[]) => {
          if (rows.length === 0) return
          lines.push(`${title}:`)
          rows.slice(0, max).forEach((r) => lines.push(formatProgressTransaction(r, d.plan.currency, benefits)))
          if (rows.length > max) lines.push(`  … ${rows.length - max} more`)
        }
        if (transactions === 'included' || transactions === 'all') list('Counted', d.included_transactions)
        if (transactions === 'all') list('Not counted', d.excluded_transactions)
        return lines.join('\n')
      }),
  )

  server.tool(
    'get_reward_summary',
    '總回饋率：一張卡在一段日期的預估總回饋、消費、毛回饋率與扣國外交易服務費後的淨回饋率。' +
      'Total reward rate of one card over a date range — answers "這幾天回饋率多少". The card is every account ' +
      'linked to this one through shared reward plans (e.g. a card\'s TWD and JPY accounts), so any of them gives the ' +
      'same numbers. gross = total reward / spend; net = (total reward − foreign transaction fees) / spend. ' +
      'Range: from + to (inclusive, ≤ 366 days), or period current|previous, or neither for the current period (billing cycle for a credit card with a closing day, else calendar month); ' +
      'the reply states the range used. ' +
      'scope overseas counts only overseas spending (fees still count in full). Lists each plan\'s contribution. ' +
      'Refunds are not deducted. Read-only.',
    {
      account_id: z.string().describe('Account UUID from list_accounts'),
      from: dateParam('Range start (inclusive); requires to').optional(),
      to: dateParam('Range end (inclusive); requires from').optional(),
      period: z
        .enum(['current', 'previous'])
        .optional()
        .describe('Current or previous billing period / month instead of from + to'),
      scope: z.enum(['all', 'overseas']).optional().describe('all (default) or overseas spending only'),
    },
    async ({ account_id, from, to, period, scope }) =>
      reply(async () => {
        if ((from == null) !== (to == null)) return 'from and to must be given together.'
        if (period && from) return 'Use either from + to or period, not both.'
        if (from && to && from > to) return 'from must not be after to.'
        const [summary, accounts] = await Promise.all([
          client.getRewardSummary(account_id, { from, to, period, scope }),
          optional(() => client.listAccounts()),
        ])
        if (!summary) return 'This account has no reward plans in that range.'
        const accountName = new Map((accounts ?? []).map((a) => [a.id, a.name]))
        return formatRewardSummary(summary, accountName)
      }),
  )

  // --- Reward setup: plans, 通路群組, 權益組, 切換紀錄, 刷卡建議 ---

  server.tool(
    'list_reward_plans',
    '列出回饋方案設定（回饋率、上限、期間、帳戶或支付回饋歸屬、所屬權益、日期條件、指定／排除商家與群組、指定條件、點數種類）。' +
      'List reward plan settings — rate, cap, period, accounts (or, for a 支付回饋方案, the 行動支付 and 限定綁定卡), ' +
      '所屬權益, 日期條件, designated/excluded merchants, groups and wallets, 指定條件全部符合, 點數種類 — by name. ' +
      'For progress (spent / remaining) use list_reward_progress. Read-only (reward:read).',
    {
      account_id: z
        .string()
        .optional()
        .describe('Only plans covering this account (card plans on it, and 支付回饋方案 bound to it)'),
      query: z.string().optional().describe('Substring of the plan name'),
    },
    async ({ account_id, query }) =>
      reply(async () => {
        const [plans, names] = await Promise.all([client.listRewardPlans(), rewardNames(client)])
        const needle = query?.trim().toLowerCase()
        const rows = plans.filter(
          (p) =>
            (!account_id || p.account_ids.includes(account_id) || (p.bound_account_ids ?? []).includes(account_id)) &&
            (!needle || p.name.toLowerCase().includes(needle)),
        )
        if (rows.length === 0) return 'No reward plans matched.'
        return rows.map((p) => formatRewardPlan(p, names)).join('\n')
      }),
  )

  server.tool(
    'create_reward_plan',
    '新增回饋方案。' +
      REWARD_WRITE_LIMIT +
      ' Create a reward plan. A bank\'s "base + bonus" is two plans (they stack). Only call after the user confirmed ' +
      'the terms; the reply restates the plan.' +
      WALLET_PLAN_NOTE,
    {
      name: z.string().min(1).max(100).describe('Plan name, e.g. "CUBE 樂饗購 3%"'),
      rate: z.number().positive().max(1).describe(planFieldDocs.rate),
      cap_amount: z.number().positive().optional().describe(planFieldDocs.cap_amount),
      unit_label: z.enum(['元', '點']).optional().describe(planFieldDocs.unit_label),
      currency: z.string().length(3).describe(planFieldDocs.currency),
      period_type: z.enum(PERIOD_TYPES).describe(planFieldDocs.period_type),
      starts_on: dateParam(planFieldDocs.starts_on).optional(),
      ends_on: dateParam(planFieldDocs.ends_on).optional(),
      location_type: z.enum(['any', 'domestic', 'overseas', 'countries']).optional().describe(planFieldDocs.location_type),
      countries: z.array(z.string().length(2)).optional().describe(planFieldDocs.countries),
      min_single_amount: z.number().positive().optional().describe(planFieldDocs.min_single_amount),
      inclusion_mode: z.enum(['auto', 'manual']).optional().describe(planFieldDocs.inclusion_mode),
      note: z.string().optional().describe(planFieldDocs.note),
      account_ids: uuidList(planFieldDocs.account_ids).optional(),
      merchant_ids: uuidList(planFieldDocs.merchant_ids).optional(),
      excluded_merchant_ids: uuidList(planFieldDocs.excluded_merchant_ids).optional(),
      wallet_ids: uuidList(planFieldDocs.wallet_ids).optional(),
      excluded_wallet_ids: uuidList(planFieldDocs.excluded_wallet_ids).optional(),
      benefit_id: z.string().optional().describe(planFieldDocs.benefit_id),
      day_condition: z.enum(['any', 'weekday', 'holiday']).optional().describe(planFieldDocs.day_condition),
      merchant_group_ids: uuidList(planFieldDocs.merchant_group_ids).optional(),
      excluded_merchant_group_ids: uuidList(planFieldDocs.excluded_merchant_group_ids).optional(),
      owner_type: z.enum(OWNER_TYPES).optional().describe(planFieldDocs.owner_type),
      owner_wallet_ids: uuidList(planFieldDocs.owner_wallet_ids).optional(),
      bound_account_ids: uuidList(planFieldDocs.bound_account_ids).optional(),
      designation_mode: z.enum(DESIGNATION_MODES).optional().describe(planFieldDocs.designation_mode),
      point_type_id: z.string().optional().describe(planFieldDocs.point_type_id),
    },
    async (args) =>
      reply(async () => {
        const created = await client.createRewardPlan(args)
        return `Created reward plan:\n${formatRewardPlan(created, await rewardNames(client))}`
      }),
  )

  server.tool(
    'update_reward_plan',
    '修改回饋方案（任何方案，不限 agent 建的）。' +
      REWARD_WRITE_LIMIT +
      ' Change a reward plan — any plan, not only ones an agent created. Give only the fields to change: the API ' +
      'replaces the whole plan, so this tool first reads the plan and merges your fields into it, and every field you ' +
      'leave out stays as it is. A list you give (account_ids, merchant_ids …) REPLACES that list — include the ' +
      'existing entries you want to keep. null clears cap_amount, starts_on, ends_on, min_single_amount, note, benefit_id ' +
      'or point_type_id. Turning a card plan into a 支付回饋方案 means owner_type wallet plus owner_wallet_ids and ' +
      'account_ids: [] in the same call.' +
      WALLET_PLAN_NOTE,
    {
      plan_id: z.string().describe('Reward plan UUID from list_reward_plans'),
      name: z.string().min(1).max(100).optional(),
      rate: z.number().positive().max(1).optional().describe(planFieldDocs.rate),
      cap_amount: z.number().positive().nullable().optional().describe(planFieldDocs.cap_amount),
      unit_label: z.enum(['元', '點']).optional().describe(planFieldDocs.unit_label),
      currency: z.string().length(3).optional().describe(planFieldDocs.currency),
      period_type: z.enum(PERIOD_TYPES).optional().describe(planFieldDocs.period_type),
      starts_on: dateParam(planFieldDocs.starts_on).nullable().optional(),
      ends_on: dateParam(planFieldDocs.ends_on).nullable().optional(),
      location_type: z.enum(['any', 'domestic', 'overseas', 'countries']).optional().describe(planFieldDocs.location_type),
      countries: z.array(z.string().length(2)).optional().describe(planFieldDocs.countries),
      min_single_amount: z.number().positive().nullable().optional().describe(planFieldDocs.min_single_amount),
      inclusion_mode: z.enum(['auto', 'manual']).optional().describe(planFieldDocs.inclusion_mode),
      note: z.string().nullable().optional().describe(planFieldDocs.note),
      account_ids: uuidList(planFieldDocs.account_ids).optional(),
      merchant_ids: uuidList(planFieldDocs.merchant_ids).optional(),
      excluded_merchant_ids: uuidList(planFieldDocs.excluded_merchant_ids).optional(),
      wallet_ids: uuidList(planFieldDocs.wallet_ids).optional(),
      excluded_wallet_ids: uuidList(planFieldDocs.excluded_wallet_ids).optional(),
      benefit_id: z.string().nullable().optional().describe(planFieldDocs.benefit_id),
      day_condition: z.enum(['any', 'weekday', 'holiday']).optional().describe(planFieldDocs.day_condition),
      merchant_group_ids: uuidList(planFieldDocs.merchant_group_ids).optional(),
      excluded_merchant_group_ids: uuidList(planFieldDocs.excluded_merchant_group_ids).optional(),
      owner_type: z.enum(OWNER_TYPES).optional().describe(planFieldDocs.owner_type),
      owner_wallet_ids: uuidList(planFieldDocs.owner_wallet_ids).optional(),
      bound_account_ids: uuidList(planFieldDocs.bound_account_ids).optional(),
      designation_mode: z.enum(DESIGNATION_MODES).optional().describe(planFieldDocs.designation_mode),
      point_type_id: z.string().nullable().optional().describe(planFieldDocs.point_type_id),
    },
    async ({ plan_id, ...patch }) =>
      reply(async () => {
        if (Object.values(patch).every((v) => v === undefined)) return 'Nothing to change: pass at least one field.'
        const current = await client.getRewardPlan(plan_id)
        const updated = await client.updateRewardPlan(plan_id, mergePlanUpdate(current, patch as Partial<RewardPlanBody>))
        return `Updated reward plan:\n${formatRewardPlan(updated, await rewardNames(client))}`
      }),
  )

  server.tool(
    'list_point_types',
    '列出點數種類（每種點數 1 點值多少）與使用的方案。List 點數種類 — what 1 點 of each kind is worth (1 點 = value ' +
      'currency) — with the plans using it. 刷卡建議 ranks 點 plans by this value; a 點 plan without one counts ' +
      '1 點 = 1 unit of its currency. Read-only (reward:read).',
    {},
    async () =>
      reply(async () => {
        const [types, plans] = await Promise.all([client.listRewardPointTypes(), optional(() => client.listRewardPlans())])
        if (types.length === 0) return 'No point types.'
        return types
          .map((t) => {
            const using = (plans ?? []).filter((p) => p.point_type_id === t.id).map((p) => p.name)
            return formatPointType(t) + (using.length ? `\n  used by plans: ${using.join('、')}` : '')
          })
          .join('\n')
      }),
  )

  server.tool(
    'create_point_type',
    '新增點數種類（例如「X 點數，1 點 = 0.5 元」）。' +
      REWARD_WRITE_LIMIT +
      ' Create a 點數種類 (name unique per user, ≤ 50 chars): 1 點 = value currency. Then point 點 plans at it with ' +
      'point_type_id. Only call after the user confirmed the value.',
    {
      name: z.string().min(1).max(50).describe('e.g. 「X 點數」'),
      value: z.number().positive().describe('What 1 點 is worth in currency, e.g. 0.5'),
      currency: z.string().length(3).optional().describe('ISO 4217 of value; default TWD'),
    },
    async ({ name, value, currency }) =>
      reply(async () => {
        const pt = await client.createRewardPointType({ name, value, currency: (currency ?? 'TWD').toUpperCase() })
        return `Created point type:\n${formatPointType(pt)}`
      }),
  )

  server.tool(
    'update_point_type',
    '修改點數種類：改名、每點價值、幣別。' +
      REWARD_WRITE_LIMIT +
      ' Change a 點數種類. The API replaces all three fields, so this tool reads the list first and keeps what you ' +
      'leave out. A new value re-ranks 刷卡建議 for every plan using it.',
    {
      point_type_id: z.string().describe('Point type UUID or name from list_point_types'),
      name: z.string().min(1).max(50).optional(),
      value: z.number().positive().optional().describe('What 1 點 is worth in currency'),
      currency: z.string().length(3).optional().describe('ISO 4217 of value'),
    },
    async ({ point_type_id, name, value, currency }) =>
      reply(async () => {
        if (name === undefined && value === undefined && currency === undefined) {
          return 'Nothing to change: pass name, value or currency.'
        }
        const types = await client.listRewardPointTypes()
        let current: RewardPointType
        try {
          current = resolvePointType(types, point_type_id)
        } catch (error) {
          return (error as Error).message
        }
        const pt = await client.updateRewardPointType(current.id, {
          name: name ?? current.name,
          value: value ?? current.value,
          currency: (currency ?? current.currency).toUpperCase(),
        })
        return `Updated point type:\n${formatPointType(pt)}`
      }),
  )

  server.tool(
    'list_merchant_groups',
    '列出通路群組（成員商家、被哪些方案使用、不收的卡）。List 通路群組 — user-defined sets of merchants (e.g. 「統一集團」) ' +
      'that plans designate or exclude — with members, the plans using them and the group\'s 不收的卡 (members without ' +
      'their own setting use it). Read-only (reward:read); ' + CARD_SETTINGS_APP_ONLY,
    { query: z.string().optional().describe('Substring of the group name') },
    async ({ query }) =>
      reply(async () => {
        const [groups, names] = await Promise.all([client.listMerchantGroups(), rewardNames(client)])
        const needle = query?.trim().toLowerCase()
        const rows = needle ? groups.filter((g) => g.name.toLowerCase().includes(needle)) : groups
        if (rows.length === 0) return needle ? `No merchant group matches "${query}".` : 'No merchant groups.'
        return rows.map((g) => formatMerchantGroup(g, names.merchants, names.plans, names)).join('\n')
      }),
  )

  server.tool(
    'create_merchant_group',
    '新增通路群組。' +
      REWARD_WRITE_LIMIT +
      ' Create a 通路群組 (name unique per user, ≤ 50 chars). A merchant may be in several groups. Plans then ' +
      'designate or exclude the group via merchant_group_ids / excluded_merchant_group_ids. ' +
      ACCEPTED_WALLETS_APP_ONLY,
    {
      name: z.string().min(1).max(50).describe('Group name, e.g. 「統一集團」「Unicard 百大」'),
      merchant_ids: uuidList('Member merchant UUIDs from list_merchants').optional(),
    },
    async ({ name, merchant_ids }) =>
      reply(async () => {
        const g = await client.createMerchantGroup({ name, merchant_ids: merchant_ids ?? [] })
        const names = await rewardNames(client)
        return `Created merchant group:\n${formatMerchantGroup(g, names.merchants, names.plans, names)}`
      }),
  )

  server.tool(
    'update_merchant_group',
    '修改通路群組：改名、加入／移除商家。' +
      REWARD_WRITE_LIMIT +
      ' Rename a 通路群組 and/or add or remove members. The API replaces the whole member list, so this tool reads ' +
      'the group first and applies add_merchant_ids / remove_merchant_ids to the current members; merchant_ids ' +
      'instead replaces the list outright. Every plan using the group changes with it, past progress included. ' +
      ACCEPTED_WALLETS_APP_ONLY,
    {
      group_id: z.string().describe('Group UUID from list_merchant_groups'),
      name: z.string().min(1).max(50).optional().describe('New name'),
      add_merchant_ids: uuidList('Merchant UUIDs to add').optional(),
      remove_merchant_ids: uuidList('Merchant UUIDs to remove').optional(),
      merchant_ids: uuidList('Replace all members with exactly these (not with add/remove)').optional(),
    },
    async ({ group_id, name, add_merchant_ids, remove_merchant_ids, merchant_ids }) =>
      reply(async () => {
        if (merchant_ids && (add_merchant_ids || remove_merchant_ids)) {
          return 'Give either merchant_ids (replace) or add_merchant_ids / remove_merchant_ids, not both.'
        }
        if (!name && !merchant_ids && !add_merchant_ids && !remove_merchant_ids) {
          return 'Nothing to change: pass name or members.'
        }
        const current = await client.getMerchantGroup(group_id)
        const g = await client.updateMerchantGroup(group_id, {
          name: name ?? current.name,
          merchant_ids: mergeGroupMembers(current.merchant_ids, { merchant_ids, add_merchant_ids, remove_merchant_ids }),
        })
        const names = await rewardNames(client)
        return `Updated merchant group:\n${formatMerchantGroup(g, names.merchants, names.plans, names)}`
      }),
  )

  server.tool(
    'list_benefit_sets',
    '列出權益組（可切換權益的卡，例如 CUBE）與目前權益。List 權益組 — cards with switchable 權益 (CUBE 樂饗購／玩數位, ' +
      'Unicard 任意選 …) — with their accounts, 權益 (ids), 判定方式 and the 目前權益 today. include_switches adds the ' +
      '切換紀錄 (who recorded each). Read-only (reward:read).',
    {
      include_switches: z.boolean().optional().describe('Also list each set\'s 切換紀錄, newest first (default false)'),
      switches_limit: z.number().int().positive().max(50).optional().describe('Max switches per set (default 5)'),
    },
    async ({ include_switches, switches_limit }) =>
      reply(async () => {
        const [sets, names] = await Promise.all([client.listBenefitSets(), rewardNames(client)])
        if (sets.length === 0) return 'No 權益組.'
        const blocks = await Promise.all(
          sets.map(async (set) => {
            const switches = include_switches
              ? (await client.listBenefitSwitches(set.id)).slice(0, switches_limit ?? 5)
              : undefined
            return formatBenefitSet(set, names.accounts, switches)
          }),
        )
        return blocks.join('\n')
      }),
  )

  server.tool(
    'create_benefit_set',
    '新增權益組。' +
      REWARD_WRITE_LIMIT +
      ' Create a 權益組 for a card with switchable 權益. resolution: transaction_date (依消費當天 — CUBE, Richart) ' +
      'or month_end (依月底: the whole month follows the 權益 selected on its last day — Unicard). An account can ' +
      'belong to only one 權益組. Afterwards record the 目前權益 with record_benefit_switch, and point plans at a ' +
      '權益 via benefit_id.',
    {
      name: z.string().min(1).max(100).describe('e.g. 「CUBE 權益」'),
      resolution: z.enum(['transaction_date', 'month_end']).optional().describe('Default transaction_date'),
      account_ids: uuidList('Account UUIDs of the card (≥ 1), e.g. its TWD and JPY accounts').min(1),
      benefits: z.array(z.string().min(1).max(50)).min(1).describe('權益 names in display order, unique, e.g. ["玩數位","樂饗購"]'),
    },
    async ({ name, resolution, account_ids, benefits }) =>
      reply(async () => {
        const set = await client.createBenefitSet({
          name,
          resolution: resolution ?? 'transaction_date',
          account_ids,
          benefits: benefits.map((b) => ({ name: b })),
        })
        const names = await rewardNames(client)
        return `Created 權益組:\n${formatBenefitSet(set, names.accounts)}`
      }),
  )

  server.tool(
    'update_benefit_set',
    '修改權益組：改名、判定方式、帳戶、新增／改名／移除權益。' +
      REWARD_WRITE_LIMIT +
      ' Change a 權益組. The API replaces the whole set and deletes any 權益 missing from it, so this tool reads ' +
      'the set first and keeps every 權益 you do not mention (renames keep the 權益\'s id, so plans stay attached). ' +
      'Removing a 權益 deletes its 切換紀錄 and is refused (409) while a plan uses it. account_ids replaces the ' +
      'account list.',
    {
      benefit_set_id: z.string().describe('權益組 UUID or name from list_benefit_sets'),
      name: z.string().min(1).max(100).optional(),
      resolution: z.enum(['transaction_date', 'month_end']).optional(),
      account_ids: uuidList('Replace the accounts with exactly these').min(1).optional(),
      add_benefits: z.array(z.string().min(1).max(50)).optional().describe('New 權益 names, appended'),
      rename_benefits: z
        .array(z.object({ benefit: z.string().describe('權益 UUID or current name'), new_name: z.string().min(1).max(50) }))
        .optional(),
      remove_benefits: z.array(z.string()).optional().describe('權益 UUIDs or names to remove'),
    },
    async ({ benefit_set_id, ...change }) =>
      reply(async () => {
        if (Object.values(change).every((v) => v === undefined)) return 'Nothing to change.'
        const current = await resolveBenefitSet(client, benefit_set_id)
        const set = await client.updateBenefitSet(current.id, mergeBenefitSetUpdate(current, change))
        const names = await rewardNames(client)
        return `Updated 權益組:\n${formatBenefitSet(set, names.accounts)}`
      }),
  )

  server.tool(
    'record_benefit_switch',
    '記錄切換權益（例如「CUBE 切到樂饗購」）。Record a 切換紀錄: from effective_on (default today, Taipei) the ' +
      '權益組 uses this 權益. A past day is fine (補記) — progress for plans of that 權益 is recomputed from then; a ' +
      'future day is refused. One switch per set per day: if that day already has one the API answers 409 — delete ' +
      'it first (only ones this agent recorded; ask the user otherwise). For month_end (依月底) cards the whole ' +
      'month follows the 權益 on its last day. Needs reward:write.',
    {
      benefit_set_id: z.string().describe('權益組 UUID, or its name (e.g. "CUBE") from list_benefit_sets'),
      benefit: z.string().describe('權益 UUID or name in that set, e.g. 「樂饗購」'),
      effective_on: dateParam('First day the 權益 applies; omit for today').optional(),
    },
    async ({ benefit_set_id, benefit, effective_on }) =>
      reply(async () => {
        const set = await resolveBenefitSet(client, benefit_set_id)
        const target = findBenefit(set, benefit)
        if (!target) {
          return `權益「${benefit}」is not in ${set.name}. Its 權益: ${set.benefits.map((b) => b.name).join('、')}`
        }
        let sw
        try {
          sw = await client.createBenefitSwitch(set.id, target.id, effective_on)
        } catch (error) {
          if (error instanceof ZenBillApiError && error.status === 409) {
            const existing = (await optional(() => client.listBenefitSwitches(set.id))) ?? []
            const day = effective_on ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' })
            const clash = existing.filter((x) => x.effective_on === day)
            throw new ZenBillApiError(
              409,
              `${set.name} already has a switch on ${day}; delete it with delete_benefit_switch first` +
                (clash.length ? `:\n${clash.map(formatBenefitSwitch).join('\n')}` : '.'),
            )
          }
          throw error
        }
        const after = await optional(() => client.getBenefitSet(set.id))
        const names = await rewardNames(client)
        return (
          `Recorded ${formatBenefitSwitch(sw)} for ${set.name}.` +
          (after ? `\n${formatBenefitSet(after, names.accounts)}` : '')
        )
      }),
  )

  server.tool(
    'delete_benefit_switch',
    '刪除切換紀錄（只能刪 agent 自己記的）。Delete a 切換紀錄 — only one recorded with this agent token; one the user ' +
      'or another agent recorded is refused (403), so ask the user to delete it in the app. Find ids with ' +
      'list_benefit_sets include_switches. Needs reward:write.',
    {
      benefit_set_id: z.string().describe('權益組 UUID or name'),
      switch_id: z.string().describe('Switch UUID'),
    },
    async ({ benefit_set_id, switch_id }) =>
      reply(async () => {
        const set = await resolveBenefitSet(client, benefit_set_id)
        await client.deleteBenefitSwitch(set.id, switch_id)
        const after = await optional(() => client.getBenefitSet(set.id))
        const names = await rewardNames(client)
        return `Deleted switch ${switch_id}.` + (after ? `\n${formatBenefitSet(after, names.accounts)}` : '')
      }),
  )

  server.tool(
    'get_reward_recommendations',
    '刷卡建議：這筆刷哪張卡（例如「全聯刷哪張」）。Which card × 行動支付 to pay with, ranked by the estimated reward ' +
      'for this purchase from the user\'s own reward plans: today\'s valid plans and current period, caps and ' +
      'remaining spend applied, 權益 cards ranked by their best 權益 (flagged when a switch is needed), manual-mark ' +
      'plans flagged, and a foreign-fee reminder abroad. 支付回饋方案 (the wallet\'s own reward) stack on the card ' +
      'and are marked [支付回饋]; 點 plans show their ≈ value in the query currency (點數種類) and rank by it; ' +
      'combos the merchant\'s 收款支付 or 不收的卡 rule out are hidden and counted (已隱藏 N 個這家不能用的支付 / ' +
      '已隱藏 N 張商家不收的卡). Give merchant_id, or q (a shop name: matched against ' +
      'list_merchants; with no merchant only plans not limited to merchants count). Without amount only rates are ' +
      'compared. Only advice — never records anything. Needs reward:read (q lookup also uses merchant:write).',
    {
      merchant_id: z.string().optional().describe('Merchant UUID from list_merchants'),
      q: z.string().optional().describe('Shop name when merchant_id is unknown, e.g. 「全聯」'),
      country: z
        .string()
        .length(2)
        .optional()
        .describe('ISO 3166-1 alpha-2 where it is spent; default the merchant\'s country, else TW'),
      amount: z.number().positive().optional().describe('Purchase amount; requires currency'),
      currency: z.string().length(3).optional().describe('ISO 4217 of amount, e.g. TWD, JPY'),
      limit: z.number().int().positive().max(20).optional().describe('Max ranked rows (default 5)'),
    },
    async ({ merchant_id, q, country, amount, currency, limit }) =>
      reply(async () => {
        if (amount != null && !currency) return 'amount needs currency (e.g. TWD).'
        let merchantId = merchant_id
        let place = q?.trim() || undefined
        if (!merchantId && place) {
          const merchants = await optional(() => client.listMerchants())
          const needle = place.toLowerCase()
          const exact = merchants?.filter((m) => m.name.toLowerCase() === needle) ?? []
          const partial = merchants?.filter((m) => m.name.toLowerCase().includes(needle)) ?? []
          const hit = exact.length === 1 ? exact[0] : exact.length === 0 && partial.length === 1 ? partial[0] : undefined
          if (hit) {
            merchantId = hit.id
            place = hit.name
          } else if (partial.length > 1) {
            return (
              `「${place}」matches several merchants; call again with merchant_id:\n` +
              partial.slice(0, 10).map((m) => `${m.id}  ${m.name}`).join('\n')
            )
          } else {
            place = `${place}（不是已建立的商家：只計不限商家的方案）`
          }
        }
        const r = await client.getRewardRecommendations({
          merchant_id: merchantId,
          q: merchantId ? undefined : q,
          country: country?.toUpperCase(),
          amount,
          currency: currency?.toUpperCase(),
        })
        if (merchantId && !place) {
          const merchants = await optional(() => client.listMerchants())
          place = merchants?.find((m) => m.id === merchantId)?.name
        }
        return formatRecommendation(r, { place, limit })
      }),
  )

  return server
}
