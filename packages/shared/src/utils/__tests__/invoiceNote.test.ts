import { describe, expect, it } from 'vitest'
import { formatInvoiceNote } from '../invoiceNote'
import type { Invoice, InvoiceItem } from '../../types'

const item = (overrides: Partial<InvoiceItem>): InvoiceItem =>
  ({ item: '鮮乳', quantity: '1', unitPrice: '89', amount: '89', sequenceNumber: '1', ...overrides }) as InvoiceItem

const invoice = (details: InvoiceItem[] | undefined | null): Pick<Invoice, 'invoice_number' | 'raw_details'> => ({
  invoice_number: 'AB12345678',
  raw_details: details === null ? null : { Details: details },
})

describe('formatInvoiceNote', () => {
  it.each([
    ['no raw_details falls back to the invoice number', invoice(null), 'AB12345678'],
    ['no Details falls back to the invoice number', invoice(undefined), 'AB12345678'],
    ['empty Details falls back to the invoice number', invoice([]), 'AB12345678'],
    ['quantity 1 omits the multiplier', invoice([item({})]), '鮮乳 $89'],
    ['quantity > 1 shows the raw quantity', invoice([item({ quantity: '3' })]), '鮮乳 x3 $89'],
    ['unit price is locale-formatted', invoice([item({ item: '電視', unitPrice: '12990' })]), '電視 $12,990'],
    [
      'one line per item',
      invoice([item({}), item({ item: '吐司', quantity: '2', unitPrice: '45' })]),
      '鮮乳 $89\n吐司 x2 $45',
    ],
  ])('%s', (_name, inv, expected) => {
    expect(formatInvoiceNote(inv)).toBe(expected)
  })
})
