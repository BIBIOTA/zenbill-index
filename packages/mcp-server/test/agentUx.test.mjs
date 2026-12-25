// What a client learns before calling anything (instructions, annotations),
// and how the API client behaves when the API is slow. Runs against
// .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ZenBillApiError, ZenBillClient } from '../.test-build/client.js'
import { createZenBillServer } from '../.test-build/tools.js'
import { TOOL_ANNOTATIONS } from '../.test-build/toolAnnotations.js'

const BASE = 'http://zenbill.test/api/v1'
const realFetch = globalThis.fetch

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

// --- instructions & annotations ---

test('initialize carries server instructions covering scopes and the confirmation rule', async () => {
  const client = await connect()
  try {
    const instructions = client.getInstructions()
    assert.ok(instructions, 'instructions are sent')
    assert.ok(instructions.length < 6000, 'kept short')
    for (const needle of ['insufficient_scope', 'confirmation_required', 'impact_hash', 'YYYY-MM-DD', 'statement:write', 'stock:write', 'buy_stock', 'stock:delete']) {
      assert.ok(instructions.includes(needle), `mentions ${needle}`)
    }
  } finally {
    await client.close()
  }
})

test('every tool carries annotations, and exactly the 20 read tools are read-only', async () => {
  const client = await connect()
  try {
    const { tools } = await client.listTools()
    assert.equal(tools.length, Object.keys(TOOL_ANNOTATIONS).length, 'annotation table matches the tool set')
    for (const t of tools) {
      assert.ok(t.annotations, `${t.name} has annotations`)
      assert.equal(t.annotations.openWorldHint, false, `${t.name} is closed-world`)
      assert.ok(t.annotations.title, `${t.name} has a title`)
    }
    const readOnly = tools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name)
    assert.equal(readOnly.length, 20)
    for (const name of readOnly) assert.match(name, /^(list_|get_|find_similar_transactions$|search_stocks$)/)

    const destructive = tools.filter((t) => t.annotations.destructiveHint).map((t) => t.name).sort()
    assert.deepEqual(destructive, [
      'delete_agent_expense',
      'delete_benefit_switch',
      'delete_shared_expense',
      'delete_statement',
      'delete_transaction',
      'save_statements',
    ])
    for (const name of ['buy_stock', 'sell_stock']) {
      const a = tools.find((t) => t.name === name)?.annotations
      assert.ok(a, `${name} is registered`)
      assert.equal(a.readOnlyHint, false, `${name} writes`)
      assert.equal(a.destructiveHint, false, `${name} is not destructive`)
      assert.equal(a.idempotentHint, false, `${name} trades again when called twice`)
    }
    for (const t of tools) {
      if (/^(list_|get_)/.test(t.name)) assert.equal(t.annotations.readOnlyHint, true, `${t.name} reads`)
      if (/^(create_|update_|delete_)/.test(t.name)) assert.equal(t.annotations.readOnlyHint, false, `${t.name} writes`)
    }
  } finally {
    await client.close()
  }
})

// --- timeouts ---

/** A fetch that never answers until its signal aborts. */
function hangingFetch() {
  globalThis.fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
    })
}

test('a read that runs out of time says so and suggests narrowing', async () => {
  hangingFetch()
  const client = new ZenBillClient(BASE, 'zbat_test', { requestTimeoutMs: 30 })
  await assert.rejects(client.listAccounts(), (err) => {
    assert.ok(err instanceof ZenBillApiError)
    assert.equal(err.timedOut, true)
    assert.match(err.message, /did not answer GET \/accounts within/)
    assert.match(err.message, /narrow the request/)
    return true
  })
})

test('a write that runs out of time warns that it may have been saved', async () => {
  hangingFetch()
  const client = new ZenBillClient(BASE, 'zbat_test', { requestTimeoutMs: 30 })
  await assert.rejects(client.deleteTransaction('tx-1'), (err) => {
    assert.equal(err.timedOut, true)
    assert.match(err.message, /may or may not have been saved/)
    assert.doesNotMatch(err.message, /tx-1\?/, 'no query string leaks into the message')
    return true
  })
})

const tx = (i) => ({ id: `tx-${i}`, account_id: 'acc-1', type: 'EXPENSE', amount: 1, occurred_at: '2026-11-01T00:00:00Z' })

test('listTransactions stops starting pages after the walk budget and reports truncation by time', async () => {
  let pagesServed = 0
  globalThis.fetch = async () => {
    pagesServed++
    await new Promise((r) => setTimeout(r, 25))
    const data = Array.from({ length: 100 }, (_, i) => tx(pagesServed * 100 + i))
    return new Response(
      JSON.stringify({ code: 200, message: 'ok', data, pagination: { page: pagesServed, page_size: 100, total: 1000, total_pages: 10 } }),
      { status: 200 },
    )
  }
  const client = new ZenBillClient(BASE, 'zbat_test', { walkBudgetMs: 60, walkHardLimitMs: 1000 })
  const result = await client.listTransactions({ account_id: 'acc-1', cycle_end: '2026-11-16' })
  assert.ok(pagesServed >= 2 && pagesServed < 10, `stopped early (served ${pagesServed})`)
  assert.equal(result.truncated, true)
  assert.equal(result.timedOut, true)
  assert.equal(result.rows.length, pagesServed * 100)
})

test('a later page that times out keeps the earlier pages instead of failing', async () => {
  let pagesServed = 0
  globalThis.fetch = (_url, init) => {
    pagesServed++
    if (pagesServed === 1) {
      const data = Array.from({ length: 100 }, (_, i) => tx(i))
      return Promise.resolve(
        new Response(
          JSON.stringify({ code: 200, message: 'ok', data, pagination: { page: 1, page_size: 100, total: 300, total_pages: 3 } }),
          { status: 200 },
        ),
      )
    }
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
    })
  }
  const client = new ZenBillClient(BASE, 'zbat_test', { requestTimeoutMs: 30 })
  const result = await client.listTransactions({ account_id: 'acc-1', cycle_end: '2026-11-16' })
  assert.equal(result.rows.length, 100)
  assert.equal(result.truncated, true)
  assert.equal(result.timedOut, true)
})

test('listExpenses reports a walk cut short by the time budget', async () => {
  let pagesServed = 0
  globalThis.fetch = async () => {
    pagesServed++
    await new Promise((r) => setTimeout(r, 25))
    const data = Array.from({ length: 100 }, (_, i) => ({ id: `e-${pagesServed}-${i}`, date: '2026-01-01T00:00:00Z' }))
    return new Response(JSON.stringify({ code: 200, message: 'ok', data }), { status: 200 })
  }
  const client = new ZenBillClient(BASE, 'zbat_test', { walkBudgetMs: 60, walkHardLimitMs: 1000 })
  // A range that matches nothing forces the walk to keep paging.
  const result = await client.listExpenses('ledger-1', { from: '2025-01-01', to: '2025-01-31' })
  assert.equal(result.timedOut, true)
  assert.ok(pagesServed < 20, `stopped early (served ${pagesServed})`)
})
