export interface StockTransactionInfo {
  action: 'buy' | 'sell'
  shares: number
  symbol: string
  pricePerShare: number
  isExistingHolding: boolean
}

export function parseStockTransactionNote(note: string): StockTransactionInfo | null {
  const match = note.match(/^(Buy|Sell)\s+([\d.]+)\s+shares\s+of\s+(\S+)\s+@\s+([\d.]+)/)
  if (!match) return null
  const shares = Number(match[2])
  const pricePerShare = Number(match[4])
  if (isNaN(shares) || isNaN(pricePerShare)) return null
  return {
    action: match[1].toLowerCase() as 'buy' | 'sell',
    shares,
    symbol: match[3],
    pricePerShare,
    isExistingHolding: note.includes('計入既有持股'),
  }
}

/** 刪除股票買賣紀錄前的警告（App、Web 共用）：後端會用剩下的紀錄重算持股、均價，現金帳戶反向調整。 */
export const STOCK_TRADE_DELETE_WARNING = '會一併調整持股和均價，並退回或扣回扣款帳戶的金額。'

/**
 * 刪除股票買賣紀錄失敗時要顯示的文字。後端拒絕（422，例如刪掉後之後的賣出會賣超、
 * 備註解析不了）時原因照後端給的顯示；其他錯誤顯示「刪除失敗」加原始訊息。
 */
export function stockTradeDeleteErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  // 看 `code` 而不 import `ApiError`：這個檔被 App 的 tsc 以非 bundler 設定檢查，`.ts` 結尾的 import 會多一個錯誤。
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined
  if (code === 422) return `無法刪除：${message}`
  return `刪除失敗：${message}`
}
