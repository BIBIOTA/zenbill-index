import { describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import * as shared from '../../index'
import { getLedgerOrderController } from '../useSharedLedgerOrder'

const AT = '2026-12-01T00:00:00Z'
const make = (id: string, archived_at: string | null = null) =>
  ({ id, name: id, archived_at, archived_by: archived_at ? 'u1' : null, partner: { id: 'u2' } }) as shared.SharedLedger
const listIds = (qc: QueryClient) => qc.getQueryData<shared.SharedLedger[]>(['shared-ledgers'])?.map((l) => l.id)
const flush = () => new Promise<void>((r) => setTimeout(r, 0))

function stubApi(api: Record<string, (path: string, body?: unknown) => Promise<unknown>>) {
  shared.setApiClient(api as unknown as shared.ApiClient)
}

const LEDGER_DATA = [
  ['shared-ledgers', 'L1', 'expenses', { page: 1 }],
  ['shared-ledgers', 'L1', 'summary'],
  ['shared-ledgers', 'L1', 'receivables'],
]

describe('applySharedLedgerArchiveResult', () => {
  function seeded(ledgers: shared.SharedLedger[]) {
    const qc = new QueryClient()
    qc.setQueryData(['shared-ledgers'], ledgers)
    for (const l of ledgers) qc.setQueryData(['shared-ledgers', l.id], l)
    for (const k of LEDGER_DATA) qc.setQueryData(k, {})
    return qc
  }

  it('moves an archived ledger to the head of the archived ones and keeps loaded members', async () => {
    const qc = seeded([make('L1'), make('L2'), make('X', AT)])
    const { partner: _omitted, ...result } = make('L1', AT)
    await shared.applySharedLedgerArchiveResult(qc, result)
    expect(listIds(qc)).toEqual(['L2', 'L1', 'X'])
    expect(qc.getQueryData(['shared-ledgers', 'L1'])).toMatchObject({ archived_at: AT, partner: { id: 'u2' } })
  })

  it('puts an unarchived ledger first', async () => {
    const qc = seeded([make('L2'), make('X', AT), make('L1', AT)])
    await shared.applySharedLedgerArchiveResult(qc, make('L1'))
    expect(listIds(qc)).toEqual(['L1', 'L2', 'X'])
    expect(qc.getQueryData(['shared-ledgers', 'L1'])).toMatchObject({ archived_at: null, archived_by: null })
  })

  it('refetches only the list and that ledger, not its expenses or other ledgers', async () => {
    const qc = seeded([make('L1'), make('L2')])
    await shared.applySharedLedgerArchiveResult(qc, make('L1', AT))
    for (const k of [['shared-ledgers'], ['shared-ledgers', 'L1']]) {
      expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(true)
    }
    for (const k of [['shared-ledgers', 'L2'], ...LEDGER_DATA]) {
      expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(false)
    }
  })
})

describe('setSharedLedgerArchived', () => {
  it('POSTs archive / unarchive and unwraps the ledger', async () => {
    const calls: string[] = []
    stubApi({ post: async (path) => { calls.push(path); return { data: make('L1') } } })
    await expect(shared.setSharedLedgerArchived('L1', true)).resolves.toMatchObject({ id: 'L1' })
    await shared.setSharedLedgerArchived('L1', false)
    expect(calls).toEqual(['/shared-ledgers/L1/archive', '/shared-ledgers/L1/unarchive'])
  })
})

describe('refreshIfLedgerArchived', () => {
  const archivedError = new shared.ApiError(409, '這本帳本已封存，無法儲存。', undefined, { error: 'ledger_archived' })

  it('re-reads the list and the ledgers, leaving expenses and totals alone', () => {
    const qc = new QueryClient()
    const hit = [['shared-ledgers'], ['shared-ledgers', 'L1']]
    const miss = [...LEDGER_DATA, ['accounts'], ['transactions', 'T1']]
    for (const k of [...hit, ...miss]) qc.setQueryData(k, {})
    expect(shared.refreshIfLedgerArchived(qc, archivedError)).toBe(true)
    for (const k of hit) expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(true)
    for (const k of miss) expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(false)
  })

  it('ignores other errors', () => {
    const qc = new QueryClient()
    qc.setQueryData(['shared-ledgers'], [])
    expect(shared.refreshIfLedgerArchived(qc, new shared.ApiError(409, 'x'))).toBe(false)
    expect(qc.getQueryState(['shared-ledgers'])?.isInvalidated).toBe(false)
  })
})

describe('saving the order through the query cache', () => {
  it('PUTs /shared-ledgers/order and keeps the new order over an older list response', async () => {
    const qc = new QueryClient()
    qc.setQueryData(['shared-ledgers'], [make('a'), make('b'), make('x', AT)])
    const puts: unknown[] = []
    let answerList!: (v: unknown) => void
    stubApi({
      put: async (path, body) => { puts.push([path, body]); return { data: [] } },
      get: () => new Promise((resolve) => { answerList = resolve }),
    })

    const refetch = qc.fetchQuery({ queryKey: ['shared-ledgers'], queryFn: () => shared.fetchSharedLedgers(qc) })
    await flush()
    const { save, store, clearStatus } = getLedgerOrderController(qc)
    save(['b', 'a'])
    expect(listIds(qc)).toEqual(['b', 'a', 'x'])
    expect(store.getState().status).toBe('saving')
    clearStatus()
    expect(store.getState().status).toBe('saving')

    answerList({ data: [make('a'), make('b'), make('x', AT)] })
    await refetch
    expect(listIds(qc)).toEqual(['b', 'a', 'x'])
    await flush()
    expect(puts).toEqual([['/shared-ledgers/order', { ledger_ids: ['b', 'a'] }]])
    expect(store.getState().status).toBe('saved')
    clearStatus()
    expect(store.getState().status).toBe('idle')
  })
})
