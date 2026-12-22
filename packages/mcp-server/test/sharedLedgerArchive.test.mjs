// Archived shared ledgers: the 已封存 mark in list_shared_ledgers, and the API's
// refusal reaching the agent. Every name is made up. Runs against
// .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ZenBillClient } from '../.test-build/client.js'
import { createZenBillServer } from '../.test-build/tools.js'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

async function withClient(respond, run) {
  globalThis.fetch = async (url, init) => {
    const { status, body } = respond(new URL(url).pathname, init.method)
    return new Response(JSON.stringify(body), { status })
  }
  const server = createZenBillServer(new ZenBillClient('http://zenbill.test/api/v1', 'zbat_test'))
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0.0.0' })
  await Promise.all([server.connect(serverSide), client.connect(clientSide)])
  try {
    await run(client)
  } finally {
    await client.close()
  }
}

const ledger = (id, extra) => ({ id, name: `Demo ${id}`, currency: 'TWD', partner_name: 'Momo', ...extra })

test('list_shared_ledgers marks only the archived ledgers', async () => {
  const data = [
    ledger('old-server'),
    ledger('active', { archived_at: null }),
    ledger('trip', { archived_at: '2026-12-01T00:00:00Z' }),
  ]
  await withClient(() => ({ status: 200, body: { code: 200, message: 'ok', data } }), async (client) => {
    const res = await client.callTool({ name: 'list_shared_ledgers', arguments: {} })
    assert.deepEqual(res.content[0].text.split('\n'), [
      'old-server  Demo old-server (TWD, with Momo)',
      'active  Demo active (TWD, with Momo)',
      'trip  Demo trip (TWD, with Momo) [已封存]',
    ])
  })
})

test('the refusal to write to an archived ledger reaches the agent word for word', async () => {
  const message = '這本帳本已封存，無法儲存。'
  const refusal = { status: 409, body: { code: 409, message, error: 'ledger_archived' } }
  await withClient(() => refusal, async (client) => {
    const calls = [
      ['create_shared_expense', {
        ledger_id: 'trip', date: '2026-12-02', category: 'food', description: '晚餐',
        payer_name: 'Momo', total_amount: 100, split_method: 'EQUAL',
      }],
      ['update_shared_expense_note', { ledger_id: 'trip', expense_id: 'exp-1', note: 'x' }],
      ['delete_shared_expense', { ledger_id: 'trip', expense_id: 'exp-1' }],
    ]
    for (const [name, args] of calls) {
      const res = await client.callTool({ name, arguments: args })
      assert.equal(res.isError, true, name)
      assert.ok(res.content[0].text.includes(message), name)
    }
  })
})

test('delete_transaction relays why a row linked to an archived ledger stays', async () => {
  const message = '這筆交易連動到已封存的共同帳本「示範旅行」。要刪除，請先取消封存帳本。'
  const respond = (_path, method) =>
    method === 'DELETE'
      ? { status: 409, body: { code: 409, message, error: 'ledger_archived' } }
      : { status: 200, body: { code: 200, message: 'ok', data: {} } }
  await withClient(respond, async (client) => {
    const res = await client.callTool({ name: 'delete_transaction', arguments: { transaction_id: 'tx-1' } })
    assert.equal(res.isError, true)
    assert.ok(res.content[0].text.includes(message), res.content[0].text)
  })
})

test('every tool that writes to a shared ledger says archived ledgers refuse it', async () => {
  await withClient(() => ({ status: 200, body: {} }), async (client) => {
    const { tools } = await client.listTools()
    for (const name of [
      'create_shared_expense', 'update_shared_expense_note', 'delete_shared_expense', 'delete_transaction',
    ]) {
      assert.match(tools.find((t) => t.name === name).description, /已封存.*unarchive/s, name)
    }
  })
})
