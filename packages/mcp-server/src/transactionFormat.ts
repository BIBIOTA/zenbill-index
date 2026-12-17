/**
 * Plain-text rendering of personal transactions and merchants for tool output,
 * including 指定權益 / 當月權益 and 商家預設權益.
 *
 * Kept free of the MCP SDK so it can be tested on its own.
 */

import {
  dayOf,
  type BenefitSet,
  type Merchant,
  type Transaction,
  type TransactionBenefitSource,
} from './client.js'
import type { Names } from './rewardFormat.js'

/**
 * Wording for where a transaction's 權益 came from.
 *
 * Mirrors `TRANSACTION_BENEFIT_SOURCE_LABELS` in `@zenbill/shared`
 * (utils/transactionBenefit.ts), which a Node ESM build cannot import (see the
 * note on wire shapes in client.ts). Keep the two in step.
 */
export const TRANSACTION_BENEFIT_SOURCE_LABELS: Readonly<Record<TransactionBenefitSource, string>> = {
  manual: '手動指定',
  switch: '依切換紀錄',
  month: '當月權益',
}

/** 權益 id → name across every 權益組. */
export function benefitNames(sets: BenefitSet[] | undefined): Names {
  return new Map((sets ?? []).flatMap((s) => s.benefits.map((b) => [b.id, b.name] as [string, string])))
}

/**
 * "權益：樂饗購（手動指定）", or '' when the transaction has none.
 *
 * Prefers the resolved `benefit` (GET /transactions/:id, which carries the
 * source). Every other transaction response carries only `benefit_id`, which
 * is set exactly when the 權益 was 指定 by hand — so it reads as 手動指定, and
 * a 權益 that comes from 切換紀錄 or 當月權益 is not shown there. Without the
 * name (no reward:read) the id stands in.
 */
export function transactionBenefitLabel(t: Transaction, names: Names = new Map()): string {
  if (t.benefit) {
    const source = TRANSACTION_BENEFIT_SOURCE_LABELS[t.benefit.source] ?? t.benefit.source
    return `權益：${t.benefit.name}（${source}）`
  }
  if (t.benefit_id) {
    return `權益：${names.get(t.benefit_id) ?? t.benefit_id}（${TRANSACTION_BENEFIT_SOURCE_LABELS.manual}）`
  }
  return ''
}

/** True when rendering these transactions needs 權益 names looked up. */
export function needsBenefitNames(rows: { benefit_id?: string | null; benefit?: unknown }[]): boolean {
  return rows.some((t) => !t.benefit && !!t.benefit_id)
}

export function formatTransaction(t: Transaction, currency?: string, benefits: Names = new Map()): string {
  const cur = currency ?? t.account?.currency
  const amount = cur ? `${t.amount} ${cur}` : `${t.amount}`
  const original =
    t.original_amount != null && t.original_currency ? ` (orig ${t.original_amount} ${t.original_currency})` : ''
  const merchant = t.merchant?.name ? `  ${t.merchant.name}` : t.merchant_id ? `  merchant ${t.merchant_id}` : ''
  const wallet = t.wallet?.name ? `  via ${t.wallet.name}` : t.wallet_id ? `  via wallet ${t.wallet_id}` : ''
  const benefitLabel = transactionBenefitLabel(t, benefits)
  const benefit = benefitLabel ? `  ${benefitLabel}` : ''
  const note = t.note ? `  "${t.note}"` : ''
  const country = t.spending_country ? `  [${t.spending_country}]` : ''
  // A person's transaction is no longer read-only to every agent: transaction:reconcile may change it.
  const actor =
    t.created_by_actor === 'agent'
      ? '  [by agent]'
      : t.updated_by_actor === 'agent'
        ? '  [by person, agent 修改]'
        : '  [by person]'
  return `${t.id}  ${dayOf(t.occurred_at)}  ${t.type} ${amount}${original}${merchant}${wallet}${benefit}${note}${country}${actor}`
}

/** "benefit 樂饗購 <id>" for a merchant's 預設權益, or '' when unset. */
export function merchantDefaultBenefit(m: Merchant, benefits: Names = new Map()): string {
  if (!m.default_benefit_id) return ''
  const name = benefits.get(m.default_benefit_id)
  return `benefit ${name ? `${name} ` : ''}${m.default_benefit_id}`
}

export interface MerchantNames {
  categories?: Names
  accounts?: Names
  wallets?: Names
  benefits?: Names
}

/** One merchant with its defaults: category, account, country, 行動支付 and 預設權益. */
export function formatMerchant(m: Merchant, names: MerchantNames = {}): string {
  const named = (label: string, id: string | null | undefined, map?: Names) =>
    id ? `${label} ${map?.get(id) ? `${map.get(id)} ` : ''}${id}` : ''
  const parts = [
    named('category', m.default_category_id, names.categories),
    named('account', m.default_account_id, names.accounts),
    m.default_country ? `country ${m.default_country}` : '',
    named('wallet', m.default_wallet_id, names.wallets),
    merchantDefaultBenefit(m, names.benefits),
  ].filter(Boolean)
  return `${m.id}  ${m.name}${parts.length ? `  (default ${parts.join('; ')})` : ''}`
}
