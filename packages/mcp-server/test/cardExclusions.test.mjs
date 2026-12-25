// 不收的卡、卡別、行動支付種類 in the read tools: the formatting helpers, list_merchants /
// list_merchant_groups / list_accounts / list_wallets output, the hidden-card note of the 刷卡建議,
// and the write tools never sending these fields. Every name is made up.
// Runs against .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ZenBillClient } from '../.test-build/client.js'
import { createZenBillServer } from '../.test-build/tools.js'
import { SERVER_INSTRUCTIONS } from '../.test-build/instructions.js'
import { formatMerchantGroup, formatRecommendation } from '../.test-build/rewardFormat.js'
import {
  accountCardNetwork,
  bankNamesFromAccounts,
  cardNetworkLabel,
  formatCardExclusions,
  formatCardExclusionsStatus,
  resolveCardExclusions,
  walletKindLabel,
} from '../.test-build/cardExclusionFormat.js'

const BASE = 'http://zenbill.test/api/v1'
const realFetch = globalThis.fetch
let calls
let routes

const ok = (data) => ({ status: 200, body: { code: 200, message: 'ok', data } })
const forbidden = { status: 403, body: { code: 403, message: 'insufficient_scope: missing required scope: reward:read', data: null } }

const accounts = [
  { id: 'acc-a', name: 'A 卡', type: 'CREDIT', currency: 'TWD', balance: 0, closing_day: 5, archived_at: null, bank_id: 'bank-a', bank: { id: 'bank-a', name: '甲商業銀行', short_name: '甲銀行' }, card_network: 'jcb' },
  { id: 'acc-b', name: 'B 卡', type: 'CREDIT', currency: 'TWD', balance: 0, closing_day: null, archived_at: null, bank_id: 'bank-b', bank: { id: 'bank-b', name: '乙銀行', short_name: '' }, card_network: null },
  { id: 'acc-c', name: '錢包', type: 'CASH', currency: 'TWD', balance: 100, closing_day: null, archived_at: null, bank_id: null, card_network: null },
]
const wallets = [
  { id: 'w-x', name: 'X 支付', sort_order: 0, transaction_count: 0, plan_count: 0, kind: 'scan' },
  { id: 'w-y', name: 'Y Pay', sort_order: 1, transaction_count: 0, plan_count: 0, kind: 'contactless' },
  { id: 'w-old', name: '舊支付', sort_order: 2, transaction_count: 0, plan_count: 0 },
]
const merchant = (id, name, card_exclusions) => ({
  id,
  name,
  default_category_id: null,
  default_account_id: null,
  default_country: null,
  default_wallet_id: null,
  card_exclusions,
})
const merchants = [
  merchant('m-own', '某超商', { bank_ids: ['bank-a'], card_networks: ['amex'], wallets: [{ wallet_id: 'w-x', bank_ids: [], card_networks: ['jcb'] }] }),
  merchant('m-all', '某藥局', { bank_ids: [], card_networks: [], wallets: [] }),
  merchant('m-grp', '某超商分店', null),
  merchant('m-none', '某餐廳', null),
]
const group = (id, name, merchant_ids, card_exclusions) => ({
  id,
  name,
  merchant_ids,
  plan_ids: [],
  card_exclusions,
  created_at: '',
  updated_at: '',
})
const groups = [
  group('g-1', '超商群組', ['m-own', 'm-grp'], { bank_ids: ['bank-b'], card_networks: [], wallets: [] }),
  group('g-2', '另一群組', ['m-grp'], { bank_ids: [], card_networks: ['unionpay'], wallets: [] }),
  group('g-3', '沒設定群組', ['m-none'], null),
]

beforeEach(() => {
  calls = []
  routes = {}
  globalThis.fetch = async (url, init) => {
    const u = new URL(url)
    const call = {
      method: init.method,
      path: u.pathname.replace('/api/v1', ''),
      body: init.body === undefined ? undefined : JSON.parse(init.body),
    }
    calls.push(call)
    const handler =
      routes[`${call.method} ${call.path}`] ??
      {
        'GET /accounts': () => ok(accounts),
        'GET /wallets': () => ok(wallets),
        'GET /merchants': () => ok(merchants),
        'GET /merchant-groups': () => ok(groups),
        'GET /categories': () => ok([]),
        'GET /reward-benefit-sets': () => ok([]),
        'GET /reward-plans': () => ok([]),
        'GET /reward-point-types': () => ok([]),
      }[`${call.method} ${call.path}`]
    const { status, body } = handler ? handler(call) : { status: 404, body: { code: 404, message: 'not found', data: null } }
    return new Response(JSON.stringify(body), { status })
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
})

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

async function toolDescription(name) {
  const server = createZenBillServer(new ZenBillClient(BASE, 'zbat_test'))
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0.0.0' })
  await Promise.all([server.connect(serverSide), client.connect(clientSide)])
  try {
    const { tools } = await client.listTools()
    return tools.find((t) => t.name === name).description
  } finally {
    await client.close()
  }
}

// --- helpers ---

test('labels: 卡別 and 行動支付種類', () => {
  assert.equal(cardNetworkLabel('visa'), 'Visa')
  assert.equal(cardNetworkLabel('amex'), '美國運通')
  assert.equal(cardNetworkLabel('unionpay'), '銀聯')
  assert.equal(cardNetworkLabel(null), '不知道')
  assert.equal(cardNetworkLabel('VISA'), '不知道')
  assert.equal(walletKindLabel('contactless'), '感應支付')
  assert.equal(walletKindLabel('scan'), '掃碼支付')
  assert.equal(walletKindLabel(undefined), '掃碼支付')
})

test('bankNamesFromAccounts prefers the short name and skips accounts without a bank', () => {
  assert.deepEqual([...bankNamesFromAccounts(accounts)], [
    ['bank-a', '甲銀行'],
    ['bank-b', '乙銀行'],
  ])
  assert.equal(bankNamesFromAccounts(undefined).size, 0)
})

test('resolveCardExclusions: the merchant wins, else the union of its groups, else none', () => {
  const own = resolveCardExclusions(merchants[0], groups)
  assert.equal(own.source, 'merchant')
  assert.deepEqual(own.exclusions.bank_ids, ['bank-a'], 'the group setting is ignored')

  const all = resolveCardExclusions(merchants[1], groups)
  assert.equal(all.source, 'merchant', 'an empty object is still the merchant\'s own setting')

  const viaGroups = resolveCardExclusions(merchants[2], groups)
  assert.equal(viaGroups.source, 'group')
  assert.deepEqual(viaGroups.exclusions, { bank_ids: ['bank-b'], card_networks: ['unionpay'], wallets: [] })

  assert.equal(resolveCardExclusions(merchants[3], groups).source, 'none', 'a group with null does not count')
  assert.equal(resolveCardExclusions(merchants[2], []).source, 'none')
})

test('formatCardExclusions names banks and 卡別, counts banks no account uses, says 全部都收 when empty', () => {
  const banks = bankNamesFromAccounts(accounts)
  const walletNames = new Map(wallets.map((w) => [w.id, w.name]))
  assert.equal(
    formatCardExclusions(merchants[0].card_exclusions, { banks, wallets: walletNames }),
    '不收 甲銀行、美國運通；X 支付 不收 JCB',
  )
  assert.equal(formatCardExclusions({ bank_ids: [], card_networks: [], wallets: [] }), '全部都收')
  assert.equal(
    formatCardExclusions({ bank_ids: ['bank-a', 'bank-z', 'bank-q'], card_networks: ['visa'], wallets: [] }, { banks }),
    '不收 甲銀行、另 2 家你沒有帳戶的銀行、Visa',
  )
  assert.equal(
    formatCardExclusions({ bank_ids: [], card_networks: [], wallets: [{ wallet_id: 'w-gone', bank_ids: ['bank-z'], card_networks: [] }] }),
    '行動支付 w-gone 不收 1 家你沒有帳戶的銀行',
  )
  assert.equal(formatCardExclusionsStatus({ source: 'none', exclusions: { bank_ids: [], card_networks: [], wallets: [] } }), '未設定（全部都收）')
  assert.equal(
    formatCardExclusionsStatus({ source: 'group', exclusions: { bank_ids: [], card_networks: ['jcb'], wallets: [] } }),
    '沿用群組：不收 JCB',
  )
})

test('accountCardNetwork: 卡別 when set, 不知道 for a card without one, nothing otherwise', () => {
  assert.equal(accountCardNetwork(accounts[0]), '卡別 JCB')
  assert.equal(accountCardNetwork(accounts[1]), '卡別 不知道')
  assert.equal(accountCardNetwork(accounts[2]), '')
  assert.equal(accountCardNetwork({ ...accounts[2], type: 'BANK', card_network: 'visa' }), '卡別 Visa')
})

test('formatMerchantGroup shows 不收的卡: set, empty, null, and nothing for an older server', () => {
  const names = { banks: bankNamesFromAccounts(accounts) }
  assert.match(formatMerchantGroup(groups[0], new Map(), new Map(), names), /\n {2}不收的卡：不收 乙銀行$/)
  assert.match(formatMerchantGroup({ ...groups[0], card_exclusions: { bank_ids: [], card_networks: [], wallets: [] } }), /不收的卡：全部都收$/)
  assert.match(formatMerchantGroup(groups[2]), /不收的卡：未設定（全部都收）$/)
  const { card_exclusions: _omit, ...older } = groups[0]
  assert.doesNotMatch(formatMerchantGroup(older), /不收的卡/)
})

test('formatRecommendation counts hidden cards and wallets that cannot be used here', () => {
  const base = { country: 'TW', overseas: false, amount: null, currency: null, combos: [] }
  const text = formatRecommendation({ ...base, hidden_card_count: 2, hidden_wallet_count: 3 })
  assert.match(text, /\n已隱藏 2 張商家不收的卡\n已隱藏 3 個這家不能用的支付\n/)
  assert.doesNotMatch(formatRecommendation({ ...base, hidden_card_count: 0 }), /已隱藏/)
  assert.doesNotMatch(formatRecommendation(base), /已隱藏/)
})

// --- tools ---

test('list_merchants shows each merchant\'s 不收的卡 and what no note means', async () => {
  const { text, isError } = await call('list_merchants', {})
  assert.equal(isError, false)
  const lines = text.split('\n')
  assert.match(lines[0], /^m-own {2}某超商 {2}不收的卡：不收 甲銀行、美國運通；X 支付 不收 JCB$/)
  assert.match(lines[1], /^m-all {2}某藥局 {2}不收的卡：全部都收$/)
  assert.match(lines[2], /^m-grp {2}某超商分店 {2}不收的卡：沿用群組：不收 乙銀行、銀聯$/)
  assert.equal(lines[3], 'm-none  某餐廳')
  assert.equal(lines[4], '沒標「不收的卡」的商家：商家和它的通路群組都沒設定，所有卡都收。')
})

test('list_merchants without reward:read still shows the merchant\'s own setting and says groups are unknown', async () => {
  routes['GET /merchant-groups'] = () => forbidden
  const { text, isError } = await call('list_merchants', {})
  assert.equal(isError, false)
  assert.match(text, /^m-own {2}某超商 {2}不收的卡：不收 甲銀行/)
  assert.match(text, /\nm-grp {2}某超商分店\n/)
  assert.match(text, /通路群組的設定要 reward:read 才讀得到，可能另有限制。$/)
})

test('list_merchant_groups shows each group\'s 不收的卡 with bank names from the accounts', async () => {
  const { text } = await call('list_merchant_groups', {})
  assert.match(text, /g-1 {2}超商群組[^\n]*\n(?: {2}[^\n]*\n)* {2}不收的卡：不收 乙銀行\n/)
  assert.match(text, /g-2 {2}另一群組[\s\S]*不收的卡：不收 銀聯/)
  assert.match(text, /g-3 {2}沒設定群組[\s\S]*不收的卡：未設定（全部都收）$/)
})

test('list_accounts shows bank and 卡別', async () => {
  const { text } = await call('list_accounts', {})
  const lines = text.split('\n')
  assert.equal(lines[0], 'acc-a  A 卡  CREDIT TWD  balance 0, closes day 5, bank 甲銀行, 卡別 JCB')
  assert.equal(lines[1], 'acc-b  B 卡  CREDIT TWD  balance 0, bank 乙銀行, 卡別 不知道')
  assert.equal(lines[2], 'acc-c  錢包  CASH TWD  balance 100')
})

test('list_wallets shows 感應支付 or 掃碼支付 (an older wallet without kind is 掃碼支付)', async () => {
  const { text } = await call('list_wallets', {})
  assert.deepEqual(text.split('\n'), ['w-x  X 支付  掃碼支付', 'w-y  Y Pay  感應支付', 'w-old  舊支付  掃碼支付'])
})

test('write tools never send card_exclusions, card_network or kind', async () => {
  routes['POST /merchants'] = (c) => ok({ ...merchant('m-new', c.body.name, null) })
  const created = await call('create_merchant', { name: '新商家', card_exclusions: { bank_ids: ['bank-a'] } })
  assert.equal(created.isError, false)
  const post = calls.find((c) => c.method === 'POST' && c.path === '/merchants')
  assert.deepEqual(Object.keys(post.body), ['name'])

  routes['GET /merchant-groups/g-1'] = () => ok(groups[0])
  routes['PUT /merchant-groups/g-1'] = (c) => ok({ ...groups[0], ...c.body })
  const updated = await call('update_merchant_group', { group_id: 'g-1', name: '超商群組 2' })
  assert.equal(updated.isError, false)
  const put = calls.find((c) => c.method === 'PUT' && c.path === '/merchant-groups/g-1')
  assert.deepEqual(Object.keys(put.body).sort(), ['merchant_ids', 'name'], 'the current card_exclusions is not echoed back')
})

test('descriptions and server instructions say these are set in the app only', async () => {
  for (const name of ['create_merchant', 'create_merchant_group', 'update_merchant_group', 'list_merchants', 'list_accounts', 'list_wallets']) {
    assert.match(await toolDescription(name), /不收的卡[\s\S]*只能在 ZenBill App／Web 設定/, name)
  }
  assert.match(SERVER_INSTRUCTIONS, /which cards it does not take \(不收的卡[^)]*\)[\s\S]*set in the app only/)
})
