// Tool-level behaviour of the reconcile and statement tools (ADR 0007), driven
// through a real MCP client over an in-memory transport against a stubbed API.
// Runs against .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ZenBillClient } from '../.test-build/client.js'
import { createZenBillServer } from '../.test-build/tools.js'

const BASE = 'http://zenbill.test/api/v1'
const realFetch = globalThis.fetch
let calls
let routes

const ok = (data, extra = {}) => ({ status: 200, body: { code: 200, message: 'ok', data, ...extra } })

const accounts = [
  { id: 'acc-card', name: 'Test Card', type: 'CREDIT', currency: 'TWD', balance: -1250, closing_day: 16, archived_at: null },
  { id: 'acc-bank', name: 'Test Bank', type: 'BANK', currency: 'TWD', balance: 9000, closing_day: null, archived_at: null },
]
const categories = [
  { id: 'cat-food', name: '餐飲', type: 'EXPENSE', icon: '', parent_id: null },
  { id: 'cat-cashback', name: '回饋', type: 'INCOME', icon: '', parent_id: null },
]
const merchants = [{ id: 'm-1', name: '鼎泰豐', default_category_id: null, default_account_id: null, default_country: null }]

const base = {
  account_id: 'acc-card',
  target_account_id: null,
  category_id: null,
  merchant_id: null,
  invoice_id: null,
  note: '',
  original_amount: null,
  original_currency: null,
  exchange_rate: null,
  country_override: null,
  spending_country: null,
  billing_period_deferred: false,
  wallet: null,
  benefit_id: null,
  created_by_actor: 'user',
  updated_by_actor: '',
  created_by_agent: null,
  has_invoice: false,
  shared_expense: null,
  running_balance: 0,
}

const cycleRows = [
  {
    ...base,
    id: 'tx-dinner',
    type: 'EXPENSE',
    amount: 800,
    occurred_at: '2026-11-03T00:00:00Z',
    merchant_id: 'm-1',
    category_id: 'cat-food',
    invoice_id: 'inv-1',
    has_invoice: true,
    wallet: { id: 'w-1', name: 'Apple Pay' },
    shared_expense: { ledger_id: 'l-1', ledger_name: '生活費', expense_id: 'se-1' },
    updated_by_actor: 'agent',
  },
  {
    ...base,
    id: 'tx-agent',
    type: 'EXPENSE',
    amount: 500,
    occurred_at: '2026-10-15T00:00:00Z',
    billing_period_deferred: true,
    created_by_actor: 'agent',
    updated_by_actor: 'agent',
    note: '補記',
  },
  {
    ...base,
    id: 'tx-cashback',
    type: 'INCOME',
    amount: 50,
    occurred_at: '2026-11-05T00:00:00Z',
    category_id: 'cat-cashback',
  },
  {
    ...base,
    id: 'tx-payment',
    account_id: 'acc-bank',
    target_account_id: 'acc-card',
    type: 'TRANSFER',
    amount: 5000,
    occurred_at: '2026-11-10T00:00:00Z',
  },
]

const confirmation = (hash, ...messages) => ({
  status: 409,
  body: {
    code: 409,
    message: 'confirmation_required: this write has side effects',
    data: {
      code: 'confirmation_required',
      impact_hash: hash,
      impacts: messages.map((message, i) => ({ kind: `kind_${i}`, message })),
    },
  },
})

const view = (overrides = {}) => ({
  account_id: 'acc-card',
  currency: 'TWD',
  cycle_start: '2026-10-17',
  cycle_end: '2026-11-16',
  is_closed: true,
  due_date: '2026-12-01',
  cycle_net: 1250,
  carryover: 0,
  estimated_amount_due: 1250,
  amount_due: 1300,
  amount_due_source: 'statement',
  amount_paid: 0,
  remaining: 1300,
  diff: 50,
  statement: {
    id: 'st-1',
    cycle_end: '2026-11-16',
    amount_due: 1300,
    minimum_due: 130,
    due_date: '2026-12-01',
    statement_date: '2026-11-18',
    previous_balance: null,
    payments_credited: null,
    new_charges: null,
    source: 'agent',
    note: null,
  },
  ...overrides,
})

beforeEach(() => {
  calls = []
  routes = {}
  globalThis.fetch = async (url, init) => {
    const u = new URL(url)
    const call = {
      method: init.method,
      path: u.pathname.replace('/api/v1', ''),
      query: u.searchParams,
      body: init.body === undefined ? undefined : JSON.parse(init.body),
    }
    calls.push(call)
    const handler =
      routes[`${call.method} ${call.path}`] ??
      {
        'GET /accounts': () => ok(accounts),
        'GET /categories': () => ok(categories),
        'GET /merchants': () => ok(merchants),
        'GET /reward-benefit-sets': () => ok([]),
      }[`${call.method} ${call.path}`]
    const { status, body } = handler ? handler(call) : { status: 404, body: { code: 404, message: 'not found', data: null } }
    return new Response(JSON.stringify(body), { status })
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
})

async function connect() {
  const server = createZenBillServer(new ZenBillClient(BASE, 'zbat_test'))
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0.0.0' })
  await Promise.all([server.connect(serverSide), client.connect(clientSide)])
  return client
}

async function call(name, args) {
  const client = await connect()
  try {
    const result = await client.callTool({ name, arguments: args })
    return { text: result.content.map((c) => c.text).join('\n'), isError: result.isError === true }
  } finally {
    await client.close()
  }
}

const apiCalls = (method, path) => calls.filter((c) => c.method === method && c.path === path)

// --- registration ---

test('every reconcile and statement tool is registered, and the old names stay as aliases', async () => {
  const client = await connect()
  const { tools } = await client.listTools()
  await client.close()
  const byName = new Map(tools.map((t) => [t.name, t]))
  for (const name of [
    'list_transactions',
    'get_transaction',
    'update_transaction',
    'delete_transaction',
    'set_billing_deferred',
    'create_card_income',
    'mark_reward_plan',
    'get_statement',
    'save_statements',
    'delete_statement',
    'update_agent_expense',
    'delete_agent_expense',
  ]) {
    assert.ok(byName.has(name), `${name} is registered`)
  }
  assert.match(byName.get('update_agent_expense').description, /update_transaction/)
  assert.match(byName.get('delete_agent_expense').description, /delete_transaction/)
  for (const name of ['delete_transaction', 'save_statements', 'delete_statement']) {
    assert.match(byName.get(name).description, /confirm/)
    assert.match(byName.get(name).description, /never|禁止|不可/i)
  }
})

// --- list_transactions ---

test('list_transactions by cycle_end marks invoice, shared expense, deferral, agent rows and incoming transfers, then totals', async () => {
  routes['GET /transactions'] = () =>
    ok(cycleRows, { pagination: { page: 1, page_size: 100, total: 4, total_pages: 1 } })
  const { text, isError } = await call('list_transactions', { account_id: 'acc-card', cycle_end: '2026-11-16' })
  assert.equal(isError, false)
  assert.equal(apiCalls('GET', '/transactions')[0].query.get('cycle_end'), '2026-11-16')

  const line = (id) => text.split('\n').find((l) => l.startsWith(id))
  assert.match(line('tx-dinner'), /2026-11-03/)
  assert.match(line('tx-dinner'), /800 TWD/)
  assert.match(line('tx-dinner'), /鼎泰豐/)
  assert.match(line('tx-dinner'), /餐飲/)
  assert.match(line('tx-dinner'), /Apple Pay/)
  assert.match(line('tx-dinner'), /發票/)
  assert.match(line('tx-dinner'), /共同支出〈生活費〉/)
  assert.match(line('tx-dinner'), /agent 修改/)
  assert.doesNotMatch(line('tx-dinner'), /agent 建立/)
  assert.match(line('tx-agent'), /延到下期/)
  assert.match(line('tx-agent'), /agent 建立/)
  assert.match(line('tx-payment'), /轉入/)
  assert.match(line('tx-payment'), /Test Bank/)

  assert.match(text, /EXPENSE\s+2 筆\s+1300 TWD/)
  assert.match(text, /INCOME\s+1 筆\s+50 TWD/)
  assert.match(text, /轉入\s+1 筆\s+5000 TWD/)
  assert.match(text, /EXPENSE − INCOME = 1250 TWD/)
  assert.doesNotMatch(text, /截斷|truncated/i)
})

test('list_transactions by from/to sends start_date and end_date', async () => {
  routes['GET /transactions'] = () => ok([], { pagination: { page: 1, page_size: 100, total: 0, total_pages: 0 } })
  const { text } = await call('list_transactions', { account_id: 'acc-card', from: '2026-10-01', to: '2026-10-31', type: 'INCOME' })
  const q = apiCalls('GET', '/transactions')[0].query
  assert.equal(q.get('start_date'), '2026-10-01')
  assert.equal(q.get('end_date'), '2026-10-31')
  assert.equal(q.get('type'), 'INCOME')
  assert.match(text, /No transactions|沒有交易/)
})

test('list_transactions says when it truncated', async () => {
  routes['GET /transactions'] = (c) => {
    const page = Number(c.query.get('page'))
    const rows = Array.from({ length: 100 }, (_, i) => ({ ...base, id: `t-${page}-${i}`, type: 'EXPENSE', amount: 1, occurred_at: '2026-11-01T00:00:00Z' }))
    return ok(rows, { pagination: { page, page_size: 100, total: 2345, total_pages: 24 } })
  }
  const { text } = await call('list_transactions', { account_id: 'acc-card', cycle_end: '2026-11-16' })
  assert.equal(apiCalls('GET', '/transactions').length, 20)
  assert.match(text, /截斷/)
  assert.match(text, /2000 \/ 2345/)
})

test('list_transactions needs cycle_end or both from and to, not a mix', async () => {
  for (const args of [
    { account_id: 'acc-card' },
    { account_id: 'acc-card', from: '2026-10-01' },
    { account_id: 'acc-card', cycle_end: '2026-11-16', from: '2026-10-01', to: '2026-10-31' },
    { account_id: 'acc-card', from: '2026-11-01', to: '2026-10-01' },
  ]) {
    const { text } = await call('list_transactions', args)
    assert.match(text, /cycle_end|from/)
  }
  assert.equal(apiCalls('GET', '/transactions').length, 0)
})

// --- get / update / delete ---

test('get_transaction shows the benefit source and the linked shared expense', async () => {
  routes['GET /transactions/tx-dinner'] = () =>
    ok({
      ...cycleRows[0],
      benefit: { id: 'b-1', name: '樂饗購', benefit_set_id: 's-1', source: 'switch' },
      linked_shared_expense: { id: 'se-1', ledger_name: '生活費', settled: true },
    })
  const { text } = await call('get_transaction', { transaction_id: 'tx-dinner' })
  assert.match(text, /權益：樂饗購（依切換紀錄）/)
  assert.match(text, /生活費/)
  assert.match(text, /已結清/)
  assert.match(text, /發票/)
})

test('update_transaction reminds that the row is still deferred', async () => {
  routes['PUT /transactions/tx-agent'] = () => ok({ ...cycleRows[1], occurred_at: '2026-10-20T00:00:00Z' })
  const { text } = await call('update_transaction', { transaction_id: 'tx-agent', date: '2026-10-20' })
  assert.deepEqual(apiCalls('PUT', '/transactions/tx-agent')[0].body, { occurred_at: '2026-10-20T00:00:00Z' })
  assert.match(text, /Updated/)
  assert.match(text, /延到下期/)
  assert.match(text, /set_billing_deferred/)
})

test('update_transaction without deferral has no reminder, and sends benefit_id null to clear', async () => {
  routes['PUT /transactions/tx-dinner'] = () => ok({ ...cycleRows[0], amount: 900 })
  const { text } = await call('update_transaction', { transaction_id: 'tx-dinner', amount: 900, benefit_id: null })
  assert.deepEqual(apiCalls('PUT', '/transactions/tx-dinner')[0].body, { amount: 900, benefit_id: null })
  assert.doesNotMatch(text, /set_billing_deferred/)
})

test('update_agent_expense still works as an alias', async () => {
  routes['PUT /transactions/tx-agent'] = () => ok({ ...cycleRows[1], amount: 600 })
  const { text } = await call('update_agent_expense', { transaction_id: 'tx-agent', amount: 600 })
  assert.match(text, /Updated/)
})

test('delete_transaction on confirmation_required lists every impact and the hash, and never resends', async () => {
  routes['DELETE /transactions/tx-dinner'] = () =>
    confirmation('f00dfeed', '會一併刪除共同帳本〈生活費〉的分帳明細〈晚餐 800〉（已結清），Momo 會收到通知', '發票會留下，變回未記帳')
  const { text, isError } = await call('delete_transaction', { transaction_id: 'tx-dinner' })
  assert.equal(isError, false)
  assert.equal(apiCalls('DELETE', '/transactions/tx-dinner').length, 1)
  assert.match(text, /會一併刪除共同帳本〈生活費〉的分帳明細〈晚餐 800〉（已結清），Momo 會收到通知/)
  assert.match(text, /發票會留下，變回未記帳/)
  assert.match(text, /f00dfeed/)
  assert.match(text, /尚未變更|nothing was changed/i)
  assert.match(text, /confirm/)
})

test('delete_transaction with confirm passes it through and reports the deletion', async () => {
  routes['DELETE /transactions/tx-dinner'] = () => ok(null)
  const { text } = await call('delete_transaction', { transaction_id: 'tx-dinner', confirm: 'f00dfeed' })
  assert.equal(apiCalls('DELETE', '/transactions/tx-dinner')[0].query.get('confirm'), 'f00dfeed')
  assert.match(text, /Deleted tx-dinner/)
})

test('delete_agent_expense still works as an alias', async () => {
  routes['DELETE /transactions/tx-agent'] = () => ok(null)
  const { text } = await call('delete_agent_expense', { transaction_id: 'tx-agent' })
  assert.match(text, /Deleted tx-agent/)
})

// --- defer, income, marks ---

test('set_billing_deferred reports how many of the requested rows changed', async () => {
  routes['PATCH /transactions/batch-defer'] = () => ok({ updated_count: 1 })
  const { text } = await call('set_billing_deferred', { transaction_ids: ['tx-1', 'tx-2'], deferred: false })
  assert.deepEqual(apiCalls('PATCH', '/transactions/batch-defer')[0].body, { transaction_ids: ['tx-1', 'tx-2'], deferred: false })
  assert.match(text, /1 of 2/)
  assert.match(text, /skipped/)
})

test('create_card_income posts an INCOME on the card and shows the new balance', async () => {
  routes['POST /transactions'] = (c) => ok({ ...base, ...c.body, id: 'tx-new', created_by_actor: 'agent' })
  routes['GET /accounts/acc-card'] = () => ok(accounts[0])
  const { text } = await call('create_card_income', {
    account_id: 'acc-card',
    date: '2026-11-20',
    amount: 50,
    category_id: 'cat-cashback',
    note: '11 月回饋',
  })
  assert.deepEqual(apiCalls('POST', '/transactions')[0].body, {
    type: 'INCOME',
    account_id: 'acc-card',
    amount: 50,
    occurred_at: '2026-11-20T00:00:00Z',
    category_id: 'cat-cashback',
    note: '11 月回饋',
  })
  assert.match(text, /INCOME 50 TWD/)
  assert.match(text, /balance now -1250 TWD/)
})

test('mark_reward_plan puts included / excluded and deletes on clear', async () => {
  routes['PUT /reward-plans/plan-1/marks/tx-1'] = () => ok(null)
  routes['DELETE /reward-plans/plan-1/marks/tx-1'] = () => ok(null)
  await call('mark_reward_plan', { plan_id: 'plan-1', transaction_id: 'tx-1', mark: 'included' })
  await call('mark_reward_plan', { plan_id: 'plan-1', transaction_id: 'tx-1', mark: 'excluded' })
  const { text } = await call('mark_reward_plan', { plan_id: 'plan-1', transaction_id: 'tx-1', mark: 'clear' })
  const puts = apiCalls('PUT', '/reward-plans/plan-1/marks/tx-1')
  assert.deepEqual(puts.map((c) => c.body), [{ included: true }, { included: false }])
  assert.equal(apiCalls('DELETE', '/reward-plans/plan-1/marks/tx-1').length, 1)
  assert.match(text, /clear|清除/i)
})

// --- statements ---

test('get_statement reads latest-closed or a cycle, and needs exactly one', async () => {
  routes['GET /accounts/acc-card/statements/latest-closed'] = () => ok(view())
  routes['GET /accounts/acc-card/statements/2026-11-16'] = () => ok(view({ statement: null, amount_due_source: 'estimate', amount_due: 1250, diff: null }))
  const latest = await call('get_statement', { account_id: 'acc-card', latest_closed: true })
  assert.match(latest.text, /Test Card/)
  assert.match(latest.text, /2026-10-17~2026-11-16/)
  assert.match(latest.text, /1300/)
  assert.match(latest.text, /1250/)
  assert.match(latest.text, /diff 50/)
  assert.match(latest.text, /agent/)
  const cycle = await call('get_statement', { account_id: 'acc-card', cycle_end: '2026-11-16' })
  assert.match(cycle.text, /沒有帳單|no statement/i)
  const neither = await call('get_statement', { account_id: 'acc-card' })
  const both = await call('get_statement', { account_id: 'acc-card', cycle_end: '2026-11-16', latest_closed: true })
  assert.match(neither.text, /cycle_end|latest_closed/)
  assert.match(both.text, /cycle_end|latest_closed/)
  assert.equal(calls.filter((c) => c.path.includes('/statements/')).length, 2)
})

test('save_statements reports amount_due vs estimate, diff and the notification', async () => {
  routes['PUT /statements/batch'] = () =>
    ok({ statements: [view()], notification: { status: 'created', id: 'n-1' }, dry_run: false })
  const { text } = await call('save_statements', {
    statements: [{ account_id: 'acc-card', cycle_end: '2026-11-16', amount_due: 1300, minimum_due: 130 }],
    idempotency_key: '00000000-0000-4000-8000-000000000001',
  })
  const put = apiCalls('PUT', '/statements/batch')[0]
  assert.equal(put.query.has('dry_run'), false)
  assert.deepEqual(put.body, {
    statements: [{ account_id: 'acc-card', cycle_end: '2026-11-16', amount_due: 1300, minimum_due: 130 }],
    idempotency_key: '00000000-0000-4000-8000-000000000001',
  })
  assert.match(text, /Test Card/)
  assert.match(text, /amount_due 1300/)
  assert.match(text, /estimated 1250/)
  assert.match(text, /diff 50/)
  assert.match(text, /notification: created/)
})

test('save_statements dry_run says nothing was written', async () => {
  routes['PUT /statements/batch'] = () =>
    ok({ statements: [view()], notification: { status: 'skipped_dry_run' }, dry_run: true })
  const { text } = await call('save_statements', {
    statements: [{ account_id: 'acc-card', cycle_end: '2026-11-16', amount_due: 1300 }],
    dry_run: true,
  })
  assert.equal(apiCalls('PUT', '/statements/batch')[0].query.get('dry_run'), 'true')
  assert.match(text, /DRY RUN/)
})

test('save_statements on confirmation_required lists the overwrites and never resends', async () => {
  routes['PUT /statements/batch'] = () => confirmation('beefcafe', 'Test Card 2026-11-16 的手動帳單應繳 1200 會被改成 1300')
  const { text, isError } = await call('save_statements', {
    statements: [{ account_id: 'acc-card', cycle_end: '2026-11-16', amount_due: 1300 }],
  })
  assert.equal(isError, false)
  assert.equal(apiCalls('PUT', '/statements/batch').length, 1)
  assert.match(text, /手動帳單應繳 1200 會被改成 1300/)
  assert.match(text, /beefcafe/)
  assert.match(text, /尚未變更|nothing was changed/i)
})

test('delete_statement on confirmation_required lists the impact; with confirm it deletes', async () => {
  routes['DELETE /accounts/acc-card/statements/2026-11-16'] = (c) =>
    c.query.get('confirm') === 'h-1' ? ok(null) : confirmation('h-1', '會刪除 Test Card 2026-11-16 的手動帳單')
  const first = await call('delete_statement', { account_id: 'acc-card', cycle_end: '2026-11-16' })
  assert.equal(first.isError, false)
  assert.match(first.text, /會刪除 Test Card 2026-11-16 的手動帳單/)
  assert.match(first.text, /h-1/)
  const second = await call('delete_statement', { account_id: 'acc-card', cycle_end: '2026-11-16', confirm: 'h-1' })
  assert.match(second.text, /Deleted/)
  assert.equal(apiCalls('DELETE', '/accounts/acc-card/statements/2026-11-16').length, 2)
})

test('a missing scope on a new tool is still an error the agent sees', async () => {
  routes['GET /transactions'] = () => ({ status: 403, body: { code: 403, message: 'missing required scope: transaction:read', data: null } })
  const { text, isError } = await call('list_transactions', { account_id: 'acc-card', cycle_end: '2026-11-16' })
  assert.equal(isError, true)
  assert.match(text, /missing required scope: transaction:read/)
})
