import type { Invoice } from '../types'

/**
 * 發票明細轉成文字，當作個人交易備註與共同備註的預設值（Web、App 共用）。
 * 每個品項一行：`品名[ x數量] $單價`；沒有明細時回傳發票號碼。
 */
export function formatInvoiceNote(invoice: Pick<Invoice, 'invoice_number' | 'raw_details'>): string {
  const items = invoice.raw_details?.Details
  if (!items || items.length === 0) return invoice.invoice_number
  return items
    .map((item) => {
      const qty = Number(item.quantity) > 1 ? ` x${item.quantity}` : ''
      return `${item.item}${qty} $${Number(item.unitPrice).toLocaleString()}`
    })
    .join('\n')
}
