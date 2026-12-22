import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/client'
import type { SharedLedger } from '../../types'
import {
  activeSharedLedgers,
  archivedSharedLedgers,
  getLedgerArchiveConfirm,
  getLedgerArchivedByName,
  isLedgerArchivedError,
  isSharedLedgerArchived,
} from '../sharedLedgerArchive'

const AT = '2026-12-01T00:00:00Z'
const ledger: SharedLedger = {
  id: 'L1',
  name: '示範旅行',
  currency: 'TWD',
  owner_id: 'u-owner',
  partner_id: 'u-partner',
  partner_name: 'Momo',
  owner_aliases: ['小安'],
  partner_aliases: ['Momo'],
  google_sheet_id: '',
  sync_enabled: false,
  has_google_credential: false,
  created_at: AT,
  updated_at: AT,
}

describe('active / archived partition', () => {
  it('keeps the server order and treats a missing field as active', () => {
    const ledgers = [{ id: 'a' }, { id: 'x', archived_at: AT }, { id: 'b', archived_at: null }, { id: 'y', archived_at: AT }]
    expect(activeSharedLedgers(ledgers).map((l) => l.id)).toEqual(['a', 'b'])
    expect(archivedSharedLedgers(ledgers).map((l) => l.id)).toEqual(['x', 'y'])
    expect(activeSharedLedgers(undefined)).toEqual([])
    expect(isSharedLedgerArchived(undefined)).toBe(false)
  })
})

describe('isLedgerArchivedError', () => {
  it('recognizes only a 409 whose error code is ledger_archived', () => {
    const body = { code: 409, message: '這本帳本已封存，無法儲存。', error: 'ledger_archived' }
    expect(isLedgerArchivedError(new ApiError(409, body.message, undefined, body))).toBe(true)
    expect(isLedgerArchivedError(new ApiError(409, 'x', undefined, { error: 'locked', locked_fields: [] }))).toBe(false)
    expect(isLedgerArchivedError(new ApiError(409, 'x'))).toBe(false)
    expect(isLedgerArchivedError(new Error('ledger_archived'))).toBe(false)
  })
})

describe('getLedgerArchivedByName', () => {
  it('reads 你 for the viewer and the other side by name', () => {
    const byOwner = { ...ledger, archived_at: AT, archived_by: 'u-owner' }
    const byPartner = { ...ledger, archived_at: AT, archived_by: 'u-partner' }
    expect(getLedgerArchivedByName(byOwner, 'u-owner')).toBe('你')
    expect(getLedgerArchivedByName(byOwner, 'u-partner')).toBe('小安')
    expect(getLedgerArchivedByName(byPartner, 'u-owner')).toBe('Momo')
    expect(getLedgerArchivedByName(ledger, 'u-owner')).toBeNull()
  })
})

describe('getLedgerArchiveConfirm', () => {
  const formatMoney = (amount: number, currency: string) => `${currency} ${amount}`
  const base = { ledger, currentUserId: 'u-owner', receivableBalance: 0, formatMoney }

  it('settled, no Sheet', () => {
    expect(getLedgerArchiveConfirm(base)).toEqual({
      title: '封存「示範旅行」？',
      paragraphs: ['你和Momo都只能查看和結清，不能新增或修改支出。Momo會收到通知。'],
    })
  })

  it('mentions what is unsettled from the viewer\'s side', () => {
    expect(getLedgerArchiveConfirm({ ...base, receivableBalance: 300 }).paragraphs[0])
      .toBe('還有未結清：Momo待付你 TWD 300。封存後仍然可以結清。')
    expect(getLedgerArchiveConfirm({ ...base, receivableBalance: 300, currentUserId: 'u-partner' }).paragraphs[0])
      .toBe('還有未結清：你待付小安 TWD 300。封存後仍然可以結清。')
    expect(getLedgerArchiveConfirm({ ...base, receivableBalance: undefined }).paragraphs).toHaveLength(1)
  })

  it('mentions the Sheet only when bound, and the notification only when the partner joined', () => {
    expect(getLedgerArchiveConfirm({ ...base, ledger: { ...ledger, google_sheet_id: 'sheet' } }).paragraphs)
      .toEqual(['你和Momo都只能查看和結清，不能新增或修改支出，也會停止和 Google Sheet 同步。Momo會收到通知。'])
    expect(getLedgerArchiveConfirm({ ...base, ledger: { ...ledger, partner_id: null } }).paragraphs)
      .toEqual(['你和Momo都只能查看和結清，不能新增或修改支出。'])
  })

  it('leads with the failed last sync', () => {
    const confirm = getLedgerArchiveConfirm({
      ...base, ledger: { ...ledger, google_sheet_id: 'sheet' }, receivableBalance: 300, syncFailed: true,
    })
    expect(confirm.title).toBe('最後一次同步失敗')
    expect(confirm.paragraphs).toEqual([
      '無法連線到 Google Sheet。如果現在封存，Sheet 上還沒匯入的支出要等取消封存後才會出現。',
      '還有未結清：Momo待付你 TWD 300。封存後仍然可以結清。',
      '你和Momo都只能查看和結清，不能新增或修改支出，也會停止和 Google Sheet 同步。Momo會收到通知。',
    ])
  })
})
