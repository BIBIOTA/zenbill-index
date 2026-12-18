/**
 * Plain-text rendering for the reconcile and statement tools (ADR 0007):
 * account transaction lists with their totals, confirmation_required replies,
 * and credit card statement views.
 *
 * Kept free of the MCP SDK so it can be tested on its own.
 */

import {
  dayOf,
  type ConfirmationRequiredError,
  type SaveStatementsResult,
  type StatementView,
  type Transaction,
} from './client.js'
import type { Names } from './rewardFormat.js'
import { transactionBenefitLabel } from './transactionFormat.js'

/** Rounds away float noise (amounts are stored with 4 decimals). */
export function amount(n: number): string {
  return String(Math.round(n * 10000) / 10000)
}

export interface RowContext {
  /** The account the list is for: decides 轉入 vs 轉出 and the currency. */
  accountId: string
  currency?: string
  accounts?: Names
  merchants?: Names
  categories?: Names
  benefits?: Names
  /**
   * True for a cycle_end listing, where every row marked 延到下期 is one
   * carried in from the previous cycle (this cycle's deferred rows are not
   * listed — they belong to the next one).
   */
  cycle?: boolean
}

/** True when the row is a TRANSFER into the account rather than out of it. */
export function isIncomingTransfer(t: Transaction, accountId: string): boolean {
  return t.type === 'TRANSFER' && t.account_id !== accountId && t.target_account_id === accountId
}

/** "agent 建立" / "agent 修改" / '' — who wrote the row, as the app's badges say it. */
export function actorLabel(t: Transaction): string {
  if (t.created_by_actor === 'agent') return 'agent 建立'
  if (t.updated_by_actor === 'agent') return 'agent 修改'
  return ''
}

/**
 * One transaction as a reconcile line:
 * id, day, type (轉入／轉出 for transfers), amount, original amount, merchant,
 * category, 行動支付, 權益, note, then the flags [發票] [共同支出〈帳本〉]
 * [延到下期] [agent 建立｜agent 修改].
 */
export function formatReconcileRow(t: Transaction, ctx: RowContext): string {
  const named = (id: string | null | undefined, map?: Names) => (id ? (map?.get(id) ?? id) : '')
  const cur = ctx.currency ?? t.account?.currency
  const money = `${amount(t.amount)}${cur ? ` ${cur}` : ''}`
  const original =
    t.original_amount != null && t.original_currency ? ` (orig ${amount(t.original_amount)} ${t.original_currency})` : ''

  let kind: string = t.type
  let counterpart = ''
  if (t.type === 'TRANSFER') {
    if (isIncomingTransfer(t, ctx.accountId)) {
      kind = 'TRANSFER 轉入'
      counterpart = `from ${named(t.account_id, ctx.accounts)}`
    } else {
      kind = 'TRANSFER 轉出'
      counterpart = t.target_account_id ? `to ${named(t.target_account_id, ctx.accounts)}` : ''
    }
  }

  const merchant = t.merchant?.name ?? named(t.merchant_id, ctx.merchants)
  const category = t.category?.name ?? named(t.category_id, ctx.categories)
  const wallet = t.wallet?.name ?? (t.wallet_id ? `wallet ${t.wallet_id}` : '')
  const flags = [
    t.has_invoice || t.invoice_id ? '[發票]' : '',
    t.shared_expense ? `[共同支出〈${t.shared_expense.ledger_name}〉]` : '',
    t.billing_period_deferred ? (ctx.cycle ? '[延到下期・上期延入]' : '[延到下期]') : '',
    actorLabel(t) ? `[${actorLabel(t)}]` : '',
  ].filter(Boolean)

  const parts = [
    t.id,
    dayOf(t.occurred_at),
    `${kind} ${money}${original}`,
    counterpart,
    merchant,
    category ? `〔${category}〕` : '',
    wallet ? `via ${wallet}` : '',
    transactionBenefitLabel(t, ctx.benefits),
    t.note ? `"${t.note}"` : '',
    flags.join(' '),
  ].filter(Boolean)
  return parts.join('  ')
}

interface Tally {
  count: number
  sum: number
}

/** Counts and sums per kind, from the listed account's point of view. */
export function tallyTransactions(rows: Transaction[], accountId: string) {
  const empty = (): Tally => ({ count: 0, sum: 0 })
  const t = { EXPENSE: empty(), INCOME: empty(), transferOut: empty(), transferIn: empty() }
  for (const r of rows) {
    const bucket =
      r.type === 'EXPENSE'
        ? t.EXPENSE
        : r.type === 'INCOME'
          ? t.INCOME
          : isIncomingTransfer(r, accountId)
            ? t.transferIn
            : t.transferOut
    bucket.count++
    bucket.sum += r.amount
  }
  return t
}

export interface ListContext extends RowContext {
  /** "Test Card (id)" or the bare id. */
  accountLabel: string
  /** "本期 cycle_end 2026-11-16" or "2026-10-01~2026-10-31". */
  rangeLabel: string
  /** A type filter was applied, so there is no EXPENSE − INCOME net. */
  typeFilter?: string
}

/** The whole list_transactions reply: header, one line per row, totals. */
export function formatTransactionList(
  result: { rows: Transaction[]; total: number; truncated: boolean; timedOut?: boolean },
  ctx: ListContext,
): string {
  const { rows } = result
  const filter = ctx.typeFilter ? `, type ${ctx.typeFilter}` : ''
  if (rows.length === 0) return `No transactions (沒有交易) for ${ctx.accountLabel} in ${ctx.rangeLabel}${filter}.`

  const lines = [`${ctx.accountLabel}  ${ctx.rangeLabel}${filter}  ${rows.length} 筆`]
  if (ctx.cycle) {
    lines.push('（本期 = App 帳戶頁的本期：標「延到下期・上期延入」的是上期延入本期的交易；本期延到下期的不在此列）')
  }
  lines.push(...rows.map((r) => formatReconcileRow(r, ctx)))

  if (result.truncated) {
    lines.push(
      `⚠ 已截斷（truncated）：只列出 ${rows.length} / ${result.total} 筆` +
        (result.timedOut ? '（查詢超過 30 秒時間上限）。' : '（每頁 100 筆、最多 20 頁）。') +
        '合計只涵蓋列出的交易；請縮小日期區間或加上 type 再查。',
    )
  }

  const cur = ctx.currency ? ` ${ctx.currency}` : ''
  const t = tallyTransactions(rows, ctx.accountId)
  const line = (label: string, x: Tally) => `  ${label}  ${x.count} 筆  ${amount(x.sum)}${cur}`
  lines.push('合計（totals）:')
  if (t.EXPENSE.count || !ctx.typeFilter) lines.push(line('EXPENSE', t.EXPENSE))
  if (t.INCOME.count || !ctx.typeFilter) lines.push(line('INCOME', t.INCOME))
  if (t.transferOut.count) lines.push(line('TRANSFER 轉出', t.transferOut))
  if (t.transferIn.count) lines.push(line('TRANSFER 轉入', t.transferIn))
  if (!ctx.typeFilter) lines.push(`  淨支出 EXPENSE − INCOME = ${amount(t.EXPENSE.sum - t.INCOME.sum)}${cur}（TRANSFER 不計）`)
  return lines.join('\n')
}

/**
 * The reply for a 409 confirmation_required. Returned as a normal result, not
 * an error: nothing failed, the write is waiting for the user. `retry` says
 * how to call again, e.g. 'delete_transaction with transaction_id "…"'.
 */
export function formatConfirmationRequired(error: ConfirmationRequiredError, retry: string): string {
  const impacts = error.impacts.length
    ? error.impacts.map((impact, i) => `  ${i + 1}. ${impact.message}`)
    : ['  (the server listed no details)']
  return [
    '⚠ confirmation_required — 尚未變更任何資料（nothing was changed）。',
    `Server: ${error.message}`,
    '這個動作會連帶造成（side effects）：',
    ...impacts,
    `impact_hash: ${error.impactHash}`,
    '',
    '你（agent）必須把上面每一項原樣告訴使用者，並等使用者明確同意。' +
      `使用者同意後，才可以用完全相同的參數再呼叫 ${retry}，並加上 confirm: "${error.impactHash}"。` +
      '不可自行帶 confirm 重送；使用者沒同意就停在這裡。' +
      ' You MUST show these to the user and only call again with confirm after the user agrees; never resend with confirm on your own.',
  ].join('\n')
}

const SOURCE_LABEL: Record<string, string> = { statement: '帳單', estimate: '預估' }

/** A billing cycle: dates, amount due vs estimate, payments and the stored statement. */
export function formatStatementView(v: StatementView, accountName?: string): string {
  const cur = v.currency
  const account = accountName ? `${accountName} (${v.account_id})` : v.account_id
  const s = v.statement
  const lines = [
    `${account}  週期 ${v.cycle_start}~${v.cycle_end}  ${v.is_closed ? '已結帳' : '未結帳'}  繳款截止 ${v.due_date}  ${cur}`,
    `  amount_due ${amount(v.amount_due)}（${SOURCE_LABEL[v.amount_due_source] ?? v.amount_due_source}）· ` +
      `estimated ${amount(v.estimated_amount_due)} · ` +
      (v.diff == null ? 'diff —（沒有帳單）' : `diff ${amount(v.diff)}`),
    `  本期淨額 cycle_net ${amount(v.cycle_net)} + 上期結轉 carryover ${amount(v.carryover)} = estimated ${amount(v.estimated_amount_due)}`,
    `  已繳 amount_paid ${amount(v.amount_paid)} · 剩餘 remaining ${amount(v.remaining)}`,
  ]
  if (!s) {
    lines.push('  沒有帳單（no statement saved）：amount_due 是預估值')
  } else {
    const opt = (label: string, value: number | string | null) =>
      value == null ? '' : `${label} ${typeof value === 'number' ? amount(value) : value}`
    const fields = [
      `source ${s.source}`,
      opt('minimum_due', s.minimum_due),
      opt('due_date', s.due_date),
      opt('statement_date', s.statement_date),
      opt('previous_balance', s.previous_balance),
      opt('payments_credited', s.payments_credited),
      opt('new_charges', s.new_charges),
      s.note ? `note "${s.note}"` : '',
    ].filter(Boolean)
    lines.push(`  帳單 ${s.id}: ${fields.join(' · ')}`)
  }
  return lines.join('\n')
}

const NOTIFICATION_LABEL: Record<string, string> = {
  created: '已建立「信用卡帳單已更新」通知',
  already_sent: '這個 idempotency_key 已通知過，未重複通知',
  failed: '通知失敗（帳單已寫入）',
  skipped_dry_run: 'dry run 不通知',
}

/** The save_statements reply: one block per row, then the notification. */
export function formatSaveStatementsResult(r: SaveStatementsResult, accountNames: Names = new Map()): string {
  const lines = [
    r.dry_run
      ? `DRY RUN — 已完整驗證，未寫入任何帳單（nothing was written）。${r.statements.length} 張：`
      : `Saved ${r.statements.length} statement(s)（已寫入）：`,
    ...r.statements.map((v) => formatStatementView(v, accountNames.get(v.account_id))),
  ]
  const n = r.notification
  if (n) {
    const label = NOTIFICATION_LABEL[n.status] ?? ''
    lines.push(`notification: ${n.status}${label ? `（${label}）` : ''}${n.error ? ` — ${n.error}` : ''}`)
  } else {
    lines.push('notification: none（沒有 idempotency_key，不通知）')
  }
  return lines.join('\n')
}
