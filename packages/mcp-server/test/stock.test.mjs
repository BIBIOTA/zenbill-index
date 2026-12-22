// Stock tools: search_stocks, buy_stock, sell_stock — the API client's request
// shapes, the stockFormat output, and the tools driven through a real MCP
// client against a stubbed API. Every name, symbol and amount is made up.
// Runs against .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ZenBillClient } from '../.test-build/client.js'
import { createZenBillServer } from '../.test-build/tools.js'
import { formatStockAccountHolding, formatStockSearch, formatStockTrade } from '../.test-build/stockFormat.js'

const BASE = 'http://zenbill.test/api/v1'
const realFetch = globalThis.fetch
let calls
let routes

const ok = (data, message = 'ok') => ({ status: 200, body: { code: 200, message, data } })
const refuse = (status, message) => ({ status, body: { code: status, message, data: null } })

const bank = { id: 'acc-bank', name: 'Demo Bank', type: 'BANK', currency: 'TWD', balance: 9000, closing_day: null, archived_at: null }
const usd = { id: 'acc-usd', name: 'Demo USD', type: 'BANK', currency: 'USD', balance: 500, closing_day: null, archived_at: null }
const held = {
  id: 'acc-stock',
  name: '示範科技',
  type: 'STOCK',
  currency: 'TWD',
  balance: 1200,
  closing_day: null,
  archived_at: null,
  stock_symbol: '9999',
  stock_market: 'TW',
  shares_held: 12,
  avg_cost_price: 95,
  last_price: 100,
}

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
        'GET /accounts': () => ok([bank, usd, held]),
        'GET /accounts/acc-bank': () => ok(bank),
        'GET /accounts/acc-usd': () => ok(usd),
        'GET /accounts/acc-stock': () => ok(held),
      }[`${call.method} ${call.path}`]
    const { status, body } = handler ? handler(call) : refuse(404, 'not found')
    return new Response(JSON.stringify(body), { status })
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
})

const apiCalls = (method, path) => calls.filter((c) => c.method === method && c.path === path)

async function call(name, args) {
  const server = createZenBillServer(new ZenBillClient(BASE, 'zbat_test'))
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0.0.0' })
  await Promise.all([server.connect(serverSide), client.connect(clientSide)])
  try {
    const result = await client.callTool({ name, arguments: args })
    return { text: result.content.map((c) => c.text).join('\n'), isError: result.isError === true }
  } finally {
    await client.close()
  }
}

// --- API client ---

test('searchStocks reads GET /accounts/stocks/search with q and market', async () => {
  routes['GET /accounts/stocks/search'] = () => ok([{ symbol: '9999', name: '示範科技', market: 'TW' }])
  const results = await new ZenBillClient(BASE, 'zbat_test').searchStocks('示範', 'TW')
  assert.equal(calls[0].query.get('q'), '示範')
  assert.equal(calls[0].query.get('market'), 'TW')
  assert.deepEqual(results, [{ symbol: '9999', name: '示範科技', market: 'TW' }])
})

test('buyStock and sellStock POST the body as given', async () => {
  routes['POST /accounts/stocks/buy'] = () => ok(held, 'stock purchased')
  routes['POST /accounts/stocks/sell'] = () => ok(held, 'stock sold')
  const c = new ZenBillClient(BASE, 'zbat_test')
  const buy = { stock_symbol: '9999', stock_market: 'TW', shares: 2, price_per_share: 100, from_account_id: 'acc-bank' }
  const sell = { account_id: 'acc-stock', shares: 2, price_per_share: 100, to_account_id: 'acc-bank' }
  assert.equal((await c.buyStock(buy)).id, 'acc-stock')
  assert.equal((await c.sellStock(sell)).id, 'acc-stock')
  assert.deepEqual(calls[0].body, buy)
  assert.deepEqual(calls[1].body, sell)
})

// --- stockFormat ---

test('formatStockSearch lists symbol, name and market, or says nothing matched', () => {
  assert.equal(
    formatStockSearch([
      { symbol: '9999', name: '示範科技', market: 'TW' },
      { symbol: 'DEMO', name: 'Demo Corp', market: 'US' },
    ], '示範'),
    '9999  示範科技  TW\nDEMO  Demo Corp  US',
  )
  assert.equal(formatStockSearch([], 'zzz'), 'No stock matches "zzz".')
})

test('formatStockTrade for a buy shows the cash account, amount, holding, average cost and balance', () => {
  const stock = { ...held, shares_held: 14, avg_cost_price: 95.714285714, balance: 1400, last_price: 100 }
  const text = formatStockTrade({
    side: 'buy',
    shares: 2,
    price_per_share: 100,
    stock,
    cash_account_id: 'acc-bank',
    cash: { ...bank, balance: 8800 },
  })
  assert.equal(
    text,
    'Bought 2 shares of 9999 示範科技 @ 100 = 200 TWD.\n' +
      'Paid from Demo Bank (acc-bank): -200, balance now 8800 TWD\n' +
      'Stock account 示範科技 (acc-stock): 14 shares held, avg cost 95.7143, balance 1400 TWD (valued at 100)',
  )
})

test('formatStockTrade for a sell shows the money received and what is left', () => {
  const text = formatStockTrade({
    side: 'sell',
    shares: 0.5,
    price_per_share: 100.1,
    stock: { ...held, shares_held: 11.5, balance: 1151.15, last_price: 100.1 },
    cash_account_id: 'acc-bank',
    cash: { ...bank, balance: 9050.05 },
  })
  assert.match(text, /^Sold 0\.5 shares of 9999 示範科技 @ 100\.1 = 50\.05 TWD\./)
  assert.match(text, /Received into Demo Bank \(acc-bank\): \+50\.05, balance now 9050\.05 TWD/)
  assert.match(text, /11\.5 shares held, avg cost 95, balance 1151\.15 TWD/)
})

test('formatStockTrade without the cash account still names its id and the amount', () => {
  const text = formatStockTrade({ side: 'buy', shares: 2, price_per_share: 100, stock: held, cash_account_id: 'acc-bank' })
  assert.match(text, /Paid from acc-bank: -200 \(balance not read; list_accounts shows it\)/)
})

test('formatStockTrade says a sold-out holding is closed', () => {
  const text = formatStockTrade({
    side: 'sell',
    shares: 12,
    price_per_share: 100,
    stock: { ...held, shares_held: 0, balance: 0 },
    cash_account_id: 'acc-bank',
    cash: bank,
  })
  assert.match(text, /0 shares held \(position closed\)/)
})

test('formatStockTrade warns when the cash account is in another currency', () => {
  const text = formatStockTrade({
    side: 'buy',
    shares: 1,
    price_per_share: 10,
    stock: { ...held, currency: 'USD', stock_symbol: 'DEMO', stock_market: 'US', name: 'Demo Corp' },
    cash_account_id: 'acc-bank',
    cash: bank,
  })
  assert.match(text, /in TWD but the trade is in USD/)
})

test('formatStockAccountHolding describes a stock account and nothing for others', () => {
  assert.equal(formatStockAccountHolding(held), '12 shares of 9999 (TW), avg cost 95')
  assert.equal(formatStockAccountHolding(bank), '')
})

// --- search_stocks ---

test('search_stocks with a market asks that market only', async () => {
  routes['GET /accounts/stocks/search'] = () => ok([{ symbol: 'DEMO', name: 'Demo Corp', market: 'US' }])
  const r = await call('search_stocks', { q: 'demo', market: 'US' })
  assert.equal(r.isError, false)
  assert.equal(r.text, 'DEMO  Demo Corp  US')
  assert.deepEqual(calls.map((c) => c.query.get('market')), ['US'])
})

test('search_stocks without a market searches TW and US', async () => {
  routes['GET /accounts/stocks/search'] = (c) =>
    ok(c.query.get('market') === 'TW' ? [{ symbol: '9999', name: '示範科技', market: 'TW' }] : [])
  const r = await call('search_stocks', { q: '示範' })
  assert.equal(r.text, '9999  示範科技  TW')
  assert.deepEqual(calls.map((c) => c.query.get('market')).sort(), ['TW', 'US'])
})

// --- buy_stock ---

test('buy_stock into a held stock fills symbol and market from the account and reports the result', async () => {
  routes['POST /accounts/stocks/buy'] = () =>
    ok({ ...held, shares_held: 14, avg_cost_price: 95.714285714, balance: 1400 }, 'stock purchased')
  routes['GET /accounts/acc-bank'] = () => ok({ ...bank, balance: 8800 })
  const r = await call('buy_stock', { account_id: 'acc-stock', shares: 2, price_per_share: 100, from_account_id: 'acc-bank' })
  assert.equal(r.isError, false, r.text)
  assert.deepEqual(apiCalls('POST', '/accounts/stocks/buy')[0].body, {
    account_id: 'acc-stock',
    stock_symbol: '9999',
    stock_market: 'TW',
    shares: 2,
    price_per_share: 100,
    from_account_id: 'acc-bank',
  })
  assert.match(r.text, /Bought 2 shares of 9999 示範科技 @ 100 = 200 TWD/)
  assert.match(r.text, /Paid from Demo Bank \(acc-bank\): -200, balance now 8800 TWD/)
  assert.match(r.text, /14 shares held, avg cost 95\.7143, balance 1400 TWD/)
})

test('buy_stock of a new symbol sends symbol, market and name without account_id', async () => {
  routes['POST /accounts/stocks/buy'] = () =>
    ok({ ...held, id: 'acc-new', name: 'Demo Corp', currency: 'USD', stock_symbol: 'DEMO', stock_market: 'US', shares_held: 1, avg_cost_price: 10, balance: 10 })
  const r = await call('buy_stock', {
    stock_symbol: 'DEMO',
    stock_market: 'US',
    stock_name: 'Demo Corp',
    shares: 1,
    price_per_share: 10,
    from_account_id: 'acc-usd',
  })
  assert.equal(r.isError, false, r.text)
  assert.deepEqual(apiCalls('POST', '/accounts/stocks/buy')[0].body, {
    stock_symbol: 'DEMO',
    stock_market: 'US',
    stock_name: 'Demo Corp',
    shares: 1,
    price_per_share: 10,
    from_account_id: 'acc-usd',
  })
  assert.match(r.text, /Stock account Demo Corp \(acc-new\): 1 shares held/)
})

test('buy_stock of a symbol already held without account_id is refused before writing', async () => {
  const r = await call('buy_stock', { stock_symbol: '9999.TW', stock_market: 'TW', shares: 1, price_per_share: 100, from_account_id: 'acc-bank' })
  assert.equal(r.isError, true)
  assert.match(r.text, /already holds 9999 in 示範科技 \(acc-stock\).*account_id/)
  assert.equal(apiCalls('POST', '/accounts/stocks/buy').length, 0)
})

test('buy_stock without account_id or symbol + market is refused before calling the API', async () => {
  const r = await call('buy_stock', { stock_symbol: '9999', shares: 1, price_per_share: 100, from_account_id: 'acc-bank' })
  assert.equal(r.isError, true)
  assert.match(r.text, /account_id.*or stock_symbol \+ stock_market/)
  assert.equal(calls.length, 0)
})

test('buy_stock without from_account_id is a parameter error', async () => {
  const r = await call('buy_stock', { account_id: 'acc-stock', shares: 1, price_per_share: 100 })
  assert.equal(r.isError, true)
  assert.match(r.text, /from_account_id/)
  assert.equal(apiCalls('POST', '/accounts/stocks/buy').length, 0)
})

test('buy_stock passes the backend refusal of a stock cash account through', async () => {
  routes['POST /accounts/stocks/buy'] = () => refuse(422, 'stock accounts can only change through stock buy/sell')
  const r = await call('buy_stock', { account_id: 'acc-stock', shares: 1, price_per_share: 100, from_account_id: 'acc-stock' })
  assert.equal(r.isError, true)
  assert.equal(r.text, 'ZenBill returned 422: stock accounts can only change through stock buy/sell')
})

test('buy_stock without stock:write relays insufficient_scope', async () => {
  routes['POST /accounts/stocks/buy'] = () => refuse(403, 'missing required scope: stock:write')
  const r = await call('buy_stock', { stock_symbol: 'DEMO', stock_market: 'US', shares: 1, price_per_share: 10, from_account_id: 'acc-usd' })
  assert.equal(r.isError, true)
  assert.match(r.text, /stock:write/)
})

// --- sell_stock ---

test('sell_stock posts account, shares, price and to_account_id and reports what is left', async () => {
  routes['POST /accounts/stocks/sell'] = () => ok({ ...held, shares_held: 10, balance: 1100, last_price: 110 }, 'stock sold')
  routes['GET /accounts/acc-bank'] = () => ok({ ...bank, balance: 9220 })
  const r = await call('sell_stock', { account_id: 'acc-stock', shares: 2, price_per_share: 110, to_account_id: 'acc-bank' })
  assert.equal(r.isError, false, r.text)
  assert.deepEqual(apiCalls('POST', '/accounts/stocks/sell')[0].body, {
    account_id: 'acc-stock',
    shares: 2,
    price_per_share: 110,
    to_account_id: 'acc-bank',
  })
  assert.match(r.text, /Sold 2 shares of 9999 示範科技 @ 110 = 220 TWD/)
  assert.match(r.text, /Received into Demo Bank \(acc-bank\): \+220, balance now 9220 TWD/)
  assert.match(r.text, /10 shares held, avg cost 95, balance 1100 TWD \(valued at 110\)/)
})

test('sell_stock without to_account_id is a parameter error', async () => {
  const r = await call('sell_stock', { account_id: 'acc-stock', shares: 1, price_per_share: 100 })
  assert.equal(r.isError, true)
  assert.match(r.text, /to_account_id/)
  assert.equal(calls.length, 0)
})

// --- other tools and stock accounts ---

test('create_expense on a stock account relays the backend message naming buy_stock / sell_stock', async () => {
  const message = 'stock accounts can only change through stock buy/sell — 股票帳戶只能用 buy_stock／sell_stock 變動；請換一個帳戶'
  routes['POST /transactions'] = () => refuse(422, message)
  const r = await call('create_expense', { account_id: 'acc-stock', date: '2026-12-01', amount: 10 })
  assert.equal(r.isError, true)
  assert.equal(r.text, `ZenBill returned 422: ${message}`)
})

test('list_accounts shows the holding of a stock account', async () => {
  const r = await call('list_accounts', {})
  assert.match(r.text, /acc-stock  示範科技  STOCK TWD  balance 1200, 12 shares of 9999 \(TW\), avg cost 95/)
  assert.match(r.text, /acc-bank  Demo Bank  BANK TWD  balance 9000$/m)
})

// --- deleting a stock trade (stock:delete, delete_transaction) ---

test('delete_transaction says a stock trade needs stock:delete and is always confirmed first', async () => {
  const server = createZenBillServer(new ZenBillClient(BASE, 'zbat_test'))
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0.0.0' })
  await Promise.all([server.connect(serverSide), client.connect(clientSide)])
  try {
    const { tools } = await client.listTools()
    const del = tools.find((t) => t.name === 'delete_transaction')
    assert.match(del.description, /stock:delete/)
    assert.match(del.description, /transaction:reconcile do not cover it/)
    assert.match(del.description, /holdings X→Y, average cost A→B/)
    assert.match(del.description, /422/)
  } finally {
    await client.close()
  }
})

test('delete_transaction on a stock trade relays the holdings impact and never resends', async () => {
  routes['DELETE /transactions/tx-buy'] = () => ({
    status: 409,
    body: {
      code: 409,
      message: 'confirmation_required: this write has side effects',
      data: {
        code: 'confirmation_required',
        impact_hash: 'feedc0de',
        impacts: [{ kind: 'stock_holding', message: '示範科技 持股 12→10、均價 95→94，Demo Bank +200' }],
      },
    },
  })
  const r = await call('delete_transaction', { transaction_id: 'tx-buy' })
  assert.equal(r.isError, false)
  assert.equal(apiCalls('DELETE', '/transactions/tx-buy').length, 1)
  assert.match(r.text, /持股 12→10、均價 95→94，Demo Bank \+200/)
  assert.match(r.text, /feedc0de/)
})

test('delete_transaction passes the backend refusal to replay the remaining trades through', async () => {
  const message = '刪除後，2026-12-05 的賣出會賣超'
  routes['DELETE /transactions/tx-buy'] = () => refuse(422, message)
  const r = await call('delete_transaction', { transaction_id: 'tx-buy', confirm: 'feedc0de' })
  assert.equal(r.isError, true)
  assert.equal(r.text, `ZenBill returned 422: ${message}`)
})

test('delete_transaction on a stock trade without stock:delete relays insufficient_scope', async () => {
  routes['DELETE /transactions/tx-buy'] = () => refuse(403, 'missing required scope: stock:delete')
  const r = await call('delete_transaction', { transaction_id: 'tx-buy' })
  assert.equal(r.isError, true)
  assert.match(r.text, /stock:delete/)
})
