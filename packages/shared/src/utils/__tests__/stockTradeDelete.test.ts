import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/client'
import { STOCK_TRADE_DELETE_WARNING, stockTradeDeleteErrorMessage } from '../stockTransaction'
import * as shared from '../../index'

describe('STOCK_TRADE_DELETE_WARNING', () => {
  it('says holdings, average cost and the cash account are adjusted', () => {
    expect(STOCK_TRADE_DELETE_WARNING).toBe('會一併調整持股和均價，並退回或扣回扣款帳戶的金額。')
  })
})

describe('stockTradeDeleteErrorMessage', () => {
  it('shows the backend reason as-is when the delete is refused (422)', () => {
    const err = new ApiError(422, '刪除後，2026-11-03 的賣出會賣超')
    expect(stockTradeDeleteErrorMessage(err)).toBe('無法刪除：刪除後，2026-11-03 的賣出會賣超')
  })

  it('falls back to a generic failure with the message for other errors', () => {
    expect(stockTradeDeleteErrorMessage(new ApiError(500, 'boom'))).toBe('刪除失敗：boom')
    expect(stockTradeDeleteErrorMessage(new Error('network'))).toBe('刪除失敗：network')
  })

  it('is exported from the package entry', () => {
    expect(shared).toHaveProperty('STOCK_TRADE_DELETE_WARNING')
    expect(shared).toHaveProperty('stockTradeDeleteErrorMessage')
  })
})
