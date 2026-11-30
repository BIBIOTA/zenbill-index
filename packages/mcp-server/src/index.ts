#!/usr/bin/env node
/**
 * ZenBill MCP server.
 *
 * Exposes two surfaces to an AI agent over stdio.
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
 * created. There is no tool for INCOME, TRANSFER, invoices or anything a
 * person recorded.
 *
 * Reward setup (reward:read / reward:write): list, create and update reward
 * plans (any plan, not only the agent's), 權益組 and 通路群組; record a
 * 切換紀錄 (also for a past day) and delete only the switches this token
 * recorded; 刷卡建議 (which card to use). Nothing here deletes a plan, a
 * 權益組 or a 通路群組 — those stay in the app.
 *
 * What is absent here is defence in depth, not the defence itself: the server
 * enforces every one of these limits independently, so nothing in this file is
 * load-bearing for safety.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import {
  dayOf,
  ZenBillApiError,
  ZenBillClient,
  type BenefitSet,
  type Category,
  type RewardPlanBody,
  type RewardProgress,
  type RewardProgressTransaction,
  type RewardSummary,
  type SplitMethod,
  type Transaction,
} from './client.js'
import {
  findBenefit,
  formatBenefitSet,
  formatBenefitSwitch,
  formatMerchantGroup,
  formatRecommendation,
  formatRewardPlan,
  mergeBenefitSetUpdate,
  mergeGroupMembers,
  mergePlanUpdate,
  type Names,
} from './rewardFormat.js'
import { formatSharedExpenseLine } from './sharedExpenseFormat.js'

const DEFAULT_API_URL = 'http://localhost:8080/api/v1'

function readConfig(): { baseUrl: string; token: string } {
  const token = process.env.ZENBILL_AGENT_TOKEN
  if (!token) {
    console.error(
      'ZENBILL_AGENT_TOKEN is not set. Issue one with:\n' +
        '  docker exec -it zenbill_api /app/agent_token issue --user <uuid> --name claude-code --scopes shared_ledger:read,shared_expense:write\n' +
        '  (personal expenses & reward progress: add transaction:write,account:read,merchant:write,reward:read,reward:mark)\n' +
        '  (reward plans, 權益組, 切換紀錄, 通路群組: add reward:read,reward:write)',
    )
    process.exit(1)
  }

  const baseUrl = (process.env.ZENBILL_API_URL ?? DEFAULT_API_URL).replace(/\/$/, '')
  return { baseUrl, token }
}

/** Renders a tool result, turning a refusal into a readable explanation. */
async function reply(produce: () => Promise<string>) {
  try {
    return { content: [{ type: 'text' as const, text: await produce() }] }
  } catch (error) {
    const text =
      error instanceof ZenBillApiError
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
  '只能新增支出；不能碰人建的交易。Only creates EXPENSE transactions and can only change, delete or mark ' +
  'transactions this agent created — anything a person recorded is refused (403).'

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

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const dateParam = (what: string) =>
  z.string().regex(ISO_DATE, 'expected YYYY-MM-DD').describe(`${what}, YYYY-MM-DD`)

/** A calendar day as the RFC3339 timestamp the transaction API expects. */
function occurredAt(date: string): string {
  return `${date}T00:00:00Z`
}

function formatTransaction(t: Transaction, currency?: string): string {
  const cur = currency ?? t.account?.currency
  const amount = cur ? `${t.amount} ${cur}` : `${t.amount}`
  const original =
    t.original_amount != null && t.original_currency ? ` (orig ${t.original_amount} ${t.original_currency})` : ''
  const merchant = t.merchant?.name ? `  ${t.merchant.name}` : t.merchant_id ? `  merchant ${t.merchant_id}` : ''
  const wallet = t.wallet?.name ? `  via ${t.wallet.name}` : t.wallet_id ? `  via wallet ${t.wallet_id}` : ''
  const note = t.note ? `  "${t.note}"` : ''
  const country = t.spending_country ? `  [${t.spending_country}]` : ''
  const actor = t.created_by_actor === 'agent' ? '  [by agent]' : '  [by person — read-only]'
  return `${t.id}  ${dayOf(t.occurred_at)}  ${t.type} ${amount}${original}${merchant}${wallet}${note}${country}${actor}`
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

function formatProgressTransaction(row: RewardProgressTransaction, planCurrency: string): string {
  const mark = row.mark_included === true ? '  [marked in]' : row.mark_included === false ? '  [marked out]' : ''
  const converted = row.converted ? `  ≈${row.converted_amount} ${planCurrency}` : ''
  return `  ${formatTransaction(row.transaction)}${converted}${mark}`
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
  '需要 reward:write。不能刪除方案、權益組或通路群組（到 App 刪）。Needs reward:write; plans, 權益組 and 通路群組 ' +
  'cannot be deleted by an agent — that stays in the app.'

const PERIOD_TYPES = ['billing_cycle', 'calendar_month', 'calendar_quarter', 'whole_validity'] as const
const uuidList = (what: string) => z.array(z.string()).describe(what)

/** Plan fields shared by create_reward_plan and update_reward_plan. */
const planFieldDocs = {
  rate: 'Reward rate as a decimal: 0.03 = 3%, 0.005 = 0.5%',
  cap_amount: 'Reward cap per period, in unit_label (元 or 點) — the reward, not the spend; omit/null = no cap',
  unit_label: '元 (cash, default) or 點 (points, counted 1:1)',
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
  account_ids: 'Account UUIDs (list_accounts) sharing this plan\'s cap — usually a card\'s TWD and foreign accounts',
  merchant_ids: '指定商家 merchant UUIDs (list_merchants). 指定商家/群組 OR 指定行動支付: either matching counts',
  excluded_merchant_ids: '排除商家 merchant UUIDs',
  wallet_ids: '指定行動支付 wallet UUIDs (list_wallets)',
  excluded_wallet_ids: '排除行動支付 wallet UUIDs',
  benefit_id:
    '所屬權益 UUID (list_benefit_sets): the plan only counts while that 權益 is selected. account_ids must be within that 權益組\'s accounts. Omit/null = always applies (e.g. base reward)',
  day_condition: 'any (default), weekday (平日, non-holidays) or holiday (假日: weekends + national holidays; 補班日 are weekdays)',
  merchant_group_ids: '指定通路群組 UUIDs (list_merchant_groups), combined with merchant_ids',
  excluded_merchant_group_ids: '排除通路群組 UUIDs; a group cannot be both designated and excluded',
} as const

/** Looks names up best-effort, so outputs show names instead of bare UUIDs. */
async function rewardNames(client: ZenBillClient) {
  const [accounts, merchants, groups, wallets, sets, plans] = await Promise.all([
    optional(() => client.listAccounts()),
    optional(() => client.listMerchants()),
    optional(() => client.listMerchantGroups()),
    optional(() => client.listWallets()),
    optional(() => client.listBenefitSets()),
    optional(() => client.listRewardPlans()),
  ])
  const toNames = (rows?: { id: string; name: string }[]): Names => new Map((rows ?? []).map((r) => [r.id, r.name]))
  return {
    accounts: toNames(accounts),
    merchants: toNames(merchants),
    groups: toNames(groups),
    wallets: toNames(wallets),
    plans: toNames(plans),
    sets: sets ?? [],
    merchantList: merchants,
  }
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

async function main() {
  const { baseUrl, token } = readConfig()
  const client = new ZenBillClient(baseUrl, token)
  const server = new McpServer({ name: 'zenbill', version: '0.0.1' })

  server.tool(
    'list_shared_ledgers',
    'List the shared ledgers this user belongs to. Use it to find the ledger_id the other tools need.',
    {},
    async () =>
      reply(async () => {
        const ledgers = await client.listLedgers()
        if (ledgers.length === 0) return 'No shared ledgers.'
        return ledgers
          .map((l) => `${l.id}  ${l.name} (${l.currency}, with ${l.partner_name})`)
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
        const expenses = await client.listExpenses(ledger_id, { from, to, limit })
        if (expenses.length === 0) return 'No expenses matched.'
        return expenses.map(formatSharedExpenseLine).join('\n')
      }),
  )

  server.tool(
    'create_shared_expense',
    'Record a shared expense. The result restates the split so the user can catch a miscalculation immediately. ' +
      'This never touches personal accounts or balances — it only writes to the shared ledger.',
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
      'This is not the note on a personal transaction. Images cannot be changed here.',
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
      'Expenses linked to a personal transaction are refused; those must be deleted from the ZenBill app.',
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
    '列出帳戶（id、類型、幣別、目前餘額）。List the user\'s accounts with id, type, currency and current balance — ' +
      'use it to find the account_id for create_expense (a card may have separate TWD and JPY accounts). Read-only.',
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
            return `${a.id}  ${a.name}  ${a.type} ${a.currency}  balance ${a.balance}${closing}${archived}`
          })
          .join('\n')
      }),
  )

  server.tool(
    'list_merchants',
    '列出／搜尋商家。List or search the user\'s merchants (case-insensitive name match), with their default ' +
      'category, account, country and 行動支付 (wallet). Reuse an existing merchant before creating one.',
    {
      query: z.string().optional().describe('Substring of the merchant name to match'),
      limit: z.number().int().positive().max(500).optional().describe('Max rows (default 50)'),
    },
    async ({ query, limit }) =>
      reply(async () => {
        const [merchants, categories, accounts, wallets] = await Promise.all([
          client.listMerchants(),
          optional(() => client.listCategories()),
          optional(() => client.listAccounts()),
          optional(() => client.listWallets()),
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
        const accountName = new Map((accounts ?? []).map((a) => [a.id, a.name]))
        const walletName = new Map((wallets ?? []).map((w) => [w.id, w.name]))

        const max = limit ?? 50
        const lines = matched.slice(0, max).map((m) => {
          const parts = [
            m.default_category_id ? `category ${categoryName.get(m.default_category_id) ?? ''} ${m.default_category_id}` : '',
            m.default_account_id ? `account ${accountName.get(m.default_account_id) ?? ''} ${m.default_account_id}` : '',
            m.default_country ? `country ${m.default_country}` : '',
            m.default_wallet_id ? `wallet ${walletName.get(m.default_wallet_id) ?? ''} ${m.default_wallet_id}` : '',
          ].filter(Boolean)
          return `${m.id}  ${m.name}${parts.length ? `  (default ${parts.join('; ').replace(/  +/g, ' ')})` : ''}`
        })
        if (matched.length > max) lines.push(`… ${matched.length - max} more; narrow with query.`)
        return lines.join('\n')
      }),
  )

  server.tool(
    'list_wallets',
    '列出行動支付（Apple Pay、全支付・PayPay…）。List the user\'s 行動支付 (wallets): the payment instruments a ' +
      'transaction can go through, for wallet_id on create_expense / update_agent_expense. A "〇〇・PayPay" entry ' +
      'is that app scanning a PayPay code and is separate from the app itself. The list is managed by the user; ' +
      'agents cannot add or delete wallets. Read-only.',
    {},
    async () =>
      reply(async () => {
        const wallets = await client.listWallets()
        if (wallets.length === 0) return 'No wallets.'
        return wallets.map((w) => `${w.id}  ${w.name}`).join('\n')
      }),
  )

  server.tool(
    'create_merchant',
    '新建商家（同名已存在會被拒絕，先用 list_merchants 查）。Create a merchant. A duplicate name is refused, so ' +
      'search with list_merchants first. Optional defaults are applied by the app when the user records at this merchant.',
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
        return `Created merchant ${m.id}: ${m.name}${m.default_country ? ` (${m.default_country})` : ''}`
      }),
  )

  server.tool(
    'list_categories',
    '列出支出分類樹。List the expense category tree (parent, then indented children). Prefer a child category; ' +
      'use the merchant\'s default category when it has one.',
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
        return `${txs.length} possible duplicate(s):\n` + txs.map((t) => formatTransaction(t)).join('\n')
      }),
  )

  server.tool(
    'create_expense',
    '新增一筆個人支出（記入後扣帳戶餘額）。' +
      AGENT_WRITE_LIMIT +
      ' Record one EXPENSE on an account; the balance moves with it. ' +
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

  server.tool(
    'update_agent_expense',
    '修改 agent 自己建的支出。' +
      AGENT_WRITE_LIMIT +
      ' Change an expense this agent created; omitted fields stay as they are. The type cannot change. ' +
      AMOUNT_RULE +
      ' ' +
      WALLET_RULE,
    {
      transaction_id: z.string().describe('Transaction UUID returned by create_expense'),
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
    },
    async ({ transaction_id, date, ...fields }) =>
      reply(async () => {
        const body = { ...fields, ...(date ? { occurred_at: occurredAt(date) } : {}) }
        if (Object.keys(body).length === 0) return 'Nothing to change: pass at least one field.'
        const tx = await client.updatePersonalExpense(transaction_id, body)
        const account = await optional(() => client.getAccount(tx.account_id))
        return (
          `Updated ${formatTransaction(tx, account?.currency)}` +
          (account ? `\nAccount ${account.name}: balance now ${account.balance} ${account.currency}` : '')
        )
      }),
  )

  server.tool(
    'delete_agent_expense',
    '刪除 agent 自己建的支出（餘額會還原）。' +
      AGENT_WRITE_LIMIT +
      ' Delete an expense this agent created — for undoing a mistaken entry; the balance is restored. ' +
      'Expenses that are part of a shared expense are refused.',
    { transaction_id: z.string().describe('Transaction UUID returned by create_expense') },
    async ({ transaction_id }) =>
      reply(async () => {
        await client.deletePersonalExpense(transaction_id)
        return `Deleted ${transaction_id}.`
      }),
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
        const list = (title: string, rows: RewardProgressTransaction[]) => {
          if (rows.length === 0) return
          lines.push(`${title}:`)
          rows.slice(0, max).forEach((r) => lines.push(formatProgressTransaction(r, d.plan.currency)))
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
    '列出回饋方案設定（回饋率、上限、期間、帳戶、所屬權益、日期條件、指定／排除商家與群組）。List reward plan ' +
      'settings — rate, cap, period, accounts, 所屬權益, 日期條件, designated/excluded merchants, groups and wallets — ' +
      'by name. For progress (spent / remaining) use list_reward_progress. Read-only (reward:read).',
    {
      account_id: z.string().optional().describe('Only plans covering this account'),
      query: z.string().optional().describe('Substring of the plan name'),
    },
    async ({ account_id, query }) =>
      reply(async () => {
        const [plans, names] = await Promise.all([client.listRewardPlans(), rewardNames(client)])
        const needle = query?.trim().toLowerCase()
        const rows = plans.filter(
          (p) => (!account_id || p.account_ids.includes(account_id)) && (!needle || p.name.toLowerCase().includes(needle)),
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
      'the terms; the reply restates the plan.',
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
      account_ids: uuidList(planFieldDocs.account_ids).min(1),
      merchant_ids: uuidList(planFieldDocs.merchant_ids).optional(),
      excluded_merchant_ids: uuidList(planFieldDocs.excluded_merchant_ids).optional(),
      wallet_ids: uuidList(planFieldDocs.wallet_ids).optional(),
      excluded_wallet_ids: uuidList(planFieldDocs.excluded_wallet_ids).optional(),
      benefit_id: z.string().optional().describe(planFieldDocs.benefit_id),
      day_condition: z.enum(['any', 'weekday', 'holiday']).optional().describe(planFieldDocs.day_condition),
      merchant_group_ids: uuidList(planFieldDocs.merchant_group_ids).optional(),
      excluded_merchant_group_ids: uuidList(planFieldDocs.excluded_merchant_group_ids).optional(),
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
      'existing entries you want to keep. null clears cap_amount, starts_on, ends_on, min_single_amount, note or benefit_id.',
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
      account_ids: uuidList(planFieldDocs.account_ids).min(1).optional(),
      merchant_ids: uuidList(planFieldDocs.merchant_ids).optional(),
      excluded_merchant_ids: uuidList(planFieldDocs.excluded_merchant_ids).optional(),
      wallet_ids: uuidList(planFieldDocs.wallet_ids).optional(),
      excluded_wallet_ids: uuidList(planFieldDocs.excluded_wallet_ids).optional(),
      benefit_id: z.string().nullable().optional().describe(planFieldDocs.benefit_id),
      day_condition: z.enum(['any', 'weekday', 'holiday']).optional().describe(planFieldDocs.day_condition),
      merchant_group_ids: uuidList(planFieldDocs.merchant_group_ids).optional(),
      excluded_merchant_group_ids: uuidList(planFieldDocs.excluded_merchant_group_ids).optional(),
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
    'list_merchant_groups',
    '列出通路群組（成員商家、被哪些方案使用）。List 通路群組 — user-defined sets of merchants (e.g. 「統一集團」) that ' +
      'plans designate or exclude — with members and the plans using them. Read-only (reward:read).',
    { query: z.string().optional().describe('Substring of the group name') },
    async ({ query }) =>
      reply(async () => {
        const [groups, names] = await Promise.all([client.listMerchantGroups(), rewardNames(client)])
        const needle = query?.trim().toLowerCase()
        const rows = needle ? groups.filter((g) => g.name.toLowerCase().includes(needle)) : groups
        if (rows.length === 0) return needle ? `No merchant group matches "${query}".` : 'No merchant groups.'
        return rows.map((g) => formatMerchantGroup(g, names.merchants, names.plans)).join('\n')
      }),
  )

  server.tool(
    'create_merchant_group',
    '新增通路群組。' +
      REWARD_WRITE_LIMIT +
      ' Create a 通路群組 (name unique per user, ≤ 50 chars). A merchant may be in several groups. Plans then ' +
      'designate or exclude the group via merchant_group_ids / excluded_merchant_group_ids.',
    {
      name: z.string().min(1).max(50).describe('Group name, e.g. 「統一集團」「Unicard 百大」'),
      merchant_ids: uuidList('Member merchant UUIDs from list_merchants').optional(),
    },
    async ({ name, merchant_ids }) =>
      reply(async () => {
        const g = await client.createMerchantGroup({ name, merchant_ids: merchant_ids ?? [] })
        const names = await rewardNames(client)
        return `Created merchant group:\n${formatMerchantGroup(g, names.merchants, names.plans)}`
      }),
  )

  server.tool(
    'update_merchant_group',
    '修改通路群組：改名、加入／移除商家。' +
      REWARD_WRITE_LIMIT +
      ' Rename a 通路群組 and/or add or remove members. The API replaces the whole member list, so this tool reads ' +
      'the group first and applies add_merchant_ids / remove_merchant_ids to the current members; merchant_ids ' +
      'instead replaces the list outright. Every plan using the group changes with it, past progress included.',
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
        return `Updated merchant group:\n${formatMerchantGroup(g, names.merchants, names.plans)}`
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
      'plans flagged, and a foreign-fee reminder abroad. Give merchant_id, or q (a shop name: matched against ' +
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

  await server.connect(new StdioServerTransport())
}

main().catch((error: unknown) => {
  console.error('zenbill-mcp failed to start:', error)
  process.exit(1)
})
