// Request shapes for the reconcile and statement API surface (ADR 0007):
// transaction:read / transaction:reconcile / statement:read / statement:write.
// Runs against .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { ConfirmationRequiredError, ZenBillApiError, ZenBillClient } from '../.test-build/client.js'

const BASE = 'http://zenbill.test/api/v1'
let calls
let respond
const realFetch = globalThis.fetch

const ok = (data, extra = {}) => ({ status: 200, body: { code: 200, message: 'ok', data, ...extra } })

beforeEach(() => {
  calls = []
  respond = () => ok(null)
  globalThis.fetch = async (url, init) => {
    const call = { url, method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body) }
    calls.push(call)
    const { status, body } = respond(call)
    return new Response(JSON.stringify(body), { status })
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
})

const client = () => new ZenBillClient(BASE, 'zbat_test')
const row = (i) => ({ id: `tx-${i}`, account_id: 'acc-1', type: 'EXPENSE', amount: 1, occurred_at: '2026-11-01T00:00:00Z' })

test('listTransactions by cycle_end asks for pages of 100 with the type filter', async () => {
  respond = () => ok([row(1)], { pagination: { page: 1, page_size: 100, total: 1, total_pages: 1 } })
  const result = await client().listTransactions({ account_id: 'acc-1', cycle_end: '2026-11-16', type: 'EXPENSE' })
  assert.equal(calls.length, 1)
  const url = new URL(calls[0].url)
  assert.equal(url.pathname, '/api/v1/transactions')
  assert.equal(url.searchParams.get('account_id'), 'acc-1')
  assert.equal(url.searchParams.get('cycle_end'), '2026-11-16')
  assert.equal(url.searchParams.get('type'), 'EXPENSE')
  assert.equal(url.searchParams.get('page'), '1')
  assert.equal(url.searchParams.get('page_size'), '100')
  assert.equal(url.searchParams.has('start_date'), false)
  assert.deepEqual(result, { rows: [row(1)], total: 1, truncated: false })
})

test('listTransactions by date range sends start_date and end_date and walks every page', async () => {
  respond = (call) => {
    const page = Number(new URL(call.url).searchParams.get('page'))
    const rows = page < 3 ? Array.from({ length: 100 }, (_, i) => row(`${page}-${i}`)) : [row('3-0')]
    return ok(rows, { pagination: { page, page_size: 100, total: 201, total_pages: 3 } })
  }
  const result = await client().listTransactions({ account_id: 'acc-1', start_date: '2026-10-17', end_date: '2026-11-16' })
  assert.equal(calls.length, 3)
  const url = new URL(calls[2].url)
  assert.equal(url.searchParams.get('start_date'), '2026-10-17')
  assert.equal(url.searchParams.get('end_date'), '2026-11-16')
  assert.equal(url.searchParams.get('page'), '3')
  assert.equal(result.rows.length, 201)
  assert.equal(result.total, 201)
  assert.equal(result.truncated, false)
})

test('listTransactions stops after 20 pages and says it truncated', async () => {
  respond = (call) => {
    const page = Number(new URL(call.url).searchParams.get('page'))
    return ok(
      Array.from({ length: 100 }, (_, i) => row(`${page}-${i}`)),
      { pagination: { page, page_size: 100, total: 2345, total_pages: 24 } },
    )
  }
  const result = await client().listTransactions({ account_id: 'acc-1', cycle_end: '2026-11-16' })
  assert.equal(calls.length, 20)
  assert.equal(result.rows.length, 2000)
  assert.equal(result.total, 2345)
  assert.equal(result.truncated, true)
})

test('getTransaction, setBillingDeferred, createCardIncome and clearRewardMark hit the documented routes', async () => {
  respond = (call) => (call.url.endsWith('batch-defer') ? ok({ updated_count: 1 }) : ok({ id: 'tx-1' }))
  const c = client()
  await c.getTransaction('tx-1')
  const deferred = await c.setBillingDeferred(['tx-1', 'tx-2'], true)
  await c.createCardIncome({
    account_id: 'acc-1',
    amount: 50,
    occurred_at: '2026-11-20T00:00:00Z',
    category_id: 'cat-income',
    note: '回饋',
  })
  await c.clearRewardMark('plan-1', 'tx-1')
  assert.deepEqual(
    calls.map((x) => `${x.method} ${x.url.replace(BASE, '')}`),
    [
      'GET /transactions/tx-1',
      'PATCH /transactions/batch-defer',
      'POST /transactions',
      'DELETE /reward-plans/plan-1/marks/tx-1',
    ],
  )
  assert.deepEqual(calls[1].body, { transaction_ids: ['tx-1', 'tx-2'], deferred: true })
  assert.deepEqual(deferred, { updated_count: 1 })
  assert.deepEqual(calls[2].body, {
    type: 'INCOME',
    account_id: 'acc-1',
    amount: 50,
    occurred_at: '2026-11-20T00:00:00Z',
    category_id: 'cat-income',
    note: '回饋',
  })
})

test('deleteTransaction sends confirm only when given', async () => {
  await client().deleteTransaction('tx-1')
  await client().deleteTransaction('tx-1', 'abc123')
  assert.equal(calls[0].url, `${BASE}/transactions/tx-1`)
  assert.equal(calls[0].method, 'DELETE')
  assert.equal(calls[1].url, `${BASE}/transactions/tx-1?confirm=abc123`)
})

const confirmation = {
  status: 409,
  body: {
    code: 409,
    message: 'confirmation_required: deleting this transaction has side effects',
    data: {
      code: 'confirmation_required',
      impact_hash: 'f00dfeed',
      impacts: [
        { kind: 'shared_expense_deleted', message: '會一併刪除共同帳本〈生活費〉的分帳明細〈晚餐 800〉', ledger: '生活費' },
        { kind: 'invoice_unlinked', message: '發票會留下，變回未記帳' },
      ],
    },
  },
}

test('a 409 confirmation_required becomes a ConfirmationRequiredError carrying the hash and impacts', async () => {
  respond = () => confirmation
  await assert.rejects(client().deleteTransaction('tx-1'), (error) => {
    assert.ok(error instanceof ConfirmationRequiredError)
    assert.ok(error instanceof ZenBillApiError)
    assert.equal(error.status, 409)
    assert.equal(error.impactHash, 'f00dfeed')
    assert.deepEqual(
      error.impacts.map((i) => i.kind),
      ['shared_expense_deleted', 'invoice_unlinked'],
    )
    assert.match(error.message, /confirmation_required/)
    return true
  })
})

test('a plain 409 without confirmation data stays a ZenBillApiError', async () => {
  respond = () => ({ status: 409, body: { code: 409, message: 'already exists', data: null } })
  await assert.rejects(client().deleteTransaction('tx-1'), (error) => {
    assert.equal(error instanceof ConfirmationRequiredError, false)
    assert.equal(error.status, 409)
    return true
  })
})

test('statement reads use latest-closed or the cycle_end path', async () => {
  await client().getLatestClosedStatement('acc-1')
  await client().getStatement('acc-1', '2026-11-16')
  assert.deepEqual(
    calls.map((x) => `${x.method} ${x.url.replace(BASE, '')}`),
    ['GET /accounts/acc-1/statements/latest-closed', 'GET /accounts/acc-1/statements/2026-11-16'],
  )
})

test('saveStatements PUTs the batch with dry_run, confirm and idempotency_key', async () => {
  const rows = [{ account_id: 'acc-1', cycle_end: '2026-11-16', amount_due: 1200 }]
  await client().saveStatements(rows, {})
  await client().saveStatements(rows, { dry_run: true, confirm: 'h1', idempotency_key: '00000000-0000-4000-8000-000000000001' })
  assert.equal(calls[0].method, 'PUT')
  assert.equal(calls[0].url, `${BASE}/statements/batch`)
  assert.deepEqual(calls[0].body, { statements: rows })
  const url = new URL(calls[1].url)
  assert.equal(url.pathname, '/api/v1/statements/batch')
  assert.equal(url.searchParams.get('dry_run'), 'true')
  assert.equal(url.searchParams.get('confirm'), 'h1')
  assert.deepEqual(calls[1].body, { statements: rows, idempotency_key: '00000000-0000-4000-8000-000000000001' })
})

test('deleteStatement DELETEs the cycle, with confirm when given', async () => {
  await client().deleteStatement('acc-1', '2026-11-16')
  await client().deleteStatement('acc-1', '2026-11-16', 'h2')
  assert.equal(calls[0].method, 'DELETE')
  assert.equal(calls[0].url, `${BASE}/accounts/acc-1/statements/2026-11-16`)
  assert.equal(calls[1].url, `${BASE}/accounts/acc-1/statements/2026-11-16?confirm=h2`)
})
