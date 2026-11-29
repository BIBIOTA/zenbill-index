// 共同備註 (shared note) surface: create_shared_expense's note, update_shared_expense_note's PATCH,
// and the list_shared_expenses line format. Runs against .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { ZenBillClient } from '../.test-build/client.js'
import { formatSharedExpenseLine, notePreview } from '../.test-build/sharedExpenseFormat.js'

const BASE = 'http://zenbill.test/api/v1'
let calls
const realFetch = globalThis.fetch

beforeEach(() => {
  calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body) })
    return new Response(JSON.stringify({ code: 0, message: 'ok', data: { id: 'exp-1', note: '' } }), { status: 200 })
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
})

const client = () => new ZenBillClient(BASE, 'zbat_test')

const baseExpense = {
  ledger_id: 'led-1',
  date: '2026-11-28',
  category: 'food',
  description: '晚餐',
  payer_name: 'Yuki',
  total_amount: 800,
  split_method: 'EQUAL',
}

// --- create_shared_expense ---

test('createExpense sends note in the POST body, not ledger_id', async () => {
  await client().createExpense({ ...baseExpense, note: '含服務費\n收據在 Yuki 那' })
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].url, `${BASE}/shared-ledgers/led-1/expenses`)
  assert.equal(calls[0].body.note, '含服務費\n收據在 Yuki 那')
  assert.equal('ledger_id' in calls[0].body, false)
})

test('createExpense without note sends no note key', async () => {
  await client().createExpense(baseExpense)
  assert.equal('note' in calls[0].body, false)
})

// --- update_shared_expense_note ---

test('updateExpenseNote PATCHes …/attachments with only the note', async () => {
  await client().updateExpenseNote('led-1', 'exp-1', '改成 9 折後的價格')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'PATCH')
  assert.equal(calls[0].url, `${BASE}/shared-ledgers/led-1/expenses/exp-1/attachments`)
  assert.deepEqual(calls[0].body, { note: '改成 9 折後的價格' })
})

test('updateExpenseNote with an empty string sends note "" to clear it', async () => {
  await client().updateExpenseNote('led-1', 'exp-1', '')
  assert.deepEqual(calls[0].body, { note: '' })
})

test('updateExpenseNote surfaces the server refusal for an over-long note', async () => {
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ code: 400, message: 'note must be at most 1000 characters' }), { status: 400 })
  await assert.rejects(client().updateExpenseNote('led-1', 'exp-1', 'x'.repeat(1001)), {
    message: 'ZenBill returned 400: note must be at most 1000 characters',
  })
})

// --- list_shared_expenses ---

const listed = {
  id: 'exp-1',
  ledger_id: 'led-1',
  date: '2026-11-28T00:00:00Z',
  category: 'food',
  description: '晚餐',
  payer_name: 'Yuki',
  total_amount: 800,
  split_method: 'EQUAL',
  owner_amount: 400,
  partner_amount: 400,
  owner_paid_amount: 800,
  partner_paid_amount: 0,
  settled_at: null,
  source_type: 'manual',
  created_by_actor: 'user',
  created_at: '2026-11-28T12:00:00Z',
  note: '',
}

test('list line without note or images is unchanged', () => {
  assert.equal(
    formatSharedExpenseLine(listed),
    'exp-1  2026-11-28  晚餐 (food)  800 paid by Yuki  split 400/400',
  )
})

test('list line shows image count and the first non-blank note line', () => {
  const line = formatSharedExpenseLine({ ...listed, note: '\n  含服務費  \n第二行', image_count: 2 })
  assert.equal(line, 'exp-1  2026-11-28  晚餐 (food)  800 paid by Yuki  split 400/400  images 2  note: 含服務費')
})

test('list line hides a zero or missing image count', () => {
  assert.doesNotMatch(formatSharedExpenseLine({ ...listed, image_count: 0 }), /images/)
  const { note: _n, ...withoutNote } = listed
  assert.doesNotMatch(formatSharedExpenseLine(withoutNote), /images|note:/)
})

test('notePreview cuts at 80 code points with an ellipsis', () => {
  assert.equal(notePreview('a'.repeat(80)), 'a'.repeat(80))
  assert.equal(notePreview('a'.repeat(81)), `${'a'.repeat(80)}…`)
  // Emoji count as one character each, matching the backend's code-point limit.
  assert.equal(notePreview('😀'.repeat(81)), `${'😀'.repeat(80)}…`)
  assert.equal(notePreview(undefined), '')
  assert.equal(notePreview('  \n \n'), '')
})
