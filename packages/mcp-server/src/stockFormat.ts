/**
 * Plain-text rendering of stock search results and trades for tool output.
 *
 * Kept free of the MCP SDK so it can be tested on its own.
 */

import type { Account, StockSearchResult } from './client.js'

/** A float shown with at most 4 decimals (the precision prices and costs are stored at). */
function num(x: number): string {
  return String(Number(x.toFixed(4)))
}

/** One line per search hit: symbol, name, market. */
export function formatStockSearch(results: StockSearchResult[], q: string): string {
  if (results.length === 0) return `No stock matches "${q}".`
  return results.map((r) => `${r.symbol}  ${r.name}  ${r.market}`).join('\n')
}

/** What list_accounts appends for a STOCK account; '' for every other type. */
export function formatStockAccountHolding(a: Account): string {
  if (a.type !== 'STOCK') return ''
  return `${num(a.shares_held ?? 0)} shares of ${a.stock_symbol ?? '?'} (${a.stock_market ?? '?'}), avg cost ${num(a.avg_cost_price ?? 0)}`
}

export interface StockTrade {
  side: 'buy' | 'sell'
  shares: number
  price_per_share: number
  /** The stock account as the API returned it after the trade. */
  stock: Account
  /** The bank or cash account the money left (buy) or went to (sell). */
  cash_account_id: string
  /** That account read after the trade; absent when it could not be read. */
  cash?: Account
}

/**
 * The result of buy_stock / sell_stock: the cash account and amount, then the
 * holding, average cost and stock account balance after the trade.
 */
export function formatStockTrade(t: StockTrade): string {
  const { stock, cash } = t
  const amount = num(t.shares * t.price_per_share)
  const label = stock.name && stock.name !== stock.stock_symbol ? `${stock.stock_symbol} ${stock.name}` : stock.stock_symbol
  const verb = t.side === 'buy' ? 'Bought' : 'Sold'
  const lines = [`${verb} ${num(t.shares)} shares of ${label} @ ${num(t.price_per_share)} = ${amount} ${stock.currency}.`]

  const how = t.side === 'buy' ? 'Paid from' : 'Received into'
  const signed = t.side === 'buy' ? `-${amount}` : `+${amount}`
  lines.push(
    cash
      ? `${how} ${cash.name} (${cash.id}): ${signed}, balance now ${num(cash.balance)} ${cash.currency}`
      : `${how} ${t.cash_account_id}: ${signed} (balance not read; list_accounts shows it)`,
  )

  const shares = stock.shares_held ?? 0
  lines.push(
    shares === 0
      ? `Stock account ${stock.name} (${stock.id}): 0 shares held (position closed), balance 0 ${stock.currency}`
      : `Stock account ${stock.name} (${stock.id}): ${num(shares)} shares held, avg cost ${num(stock.avg_cost_price ?? 0)}, ` +
          `balance ${num(stock.balance)} ${stock.currency} (valued at ${num(stock.last_price ?? t.price_per_share)})`,
  )

  if (cash && cash.currency !== stock.currency) {
    lines.push(
      `Note: ${cash.name} is in ${cash.currency} but the trade is in ${stock.currency}; ZenBill moved the same number ` +
        'without converting. Tell the user to check that account in the app.',
    )
  }
  return lines.join('\n')
}
