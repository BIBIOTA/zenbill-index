// 支付回饋方案、點數種類、收款支付 in the reward tools: plan fields reaching the API body,
// the point type tools, the 刷卡建議 output (支付回饋 label, ≈ value, hidden combos) and
// update_merchant_group never sending 收款支付. Every name and amount is made up.
// Runs against .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ZenBillClient } from '../.test-build/client.js'
import { createZenBillServer } from '../.test-build/tools.js'
import {
  formatPointType,
  formatRecommendation,
  formatRewardPlan,
  mergePlanUpdate,
  planBodyOf,
} from '../.test-build/rewardFormat.js'

const BASE = 'http://zenbill.test/api/v1'
const realFetch = globalThis.fetch
let calls
let routes

const ok = (data, message = 'ok') => ({ status: 200, body: { code: 200, message, data } })

const cardPlan = {
  id: 'plan-card',
  name: 'A 卡 指定支付 3%',
  rate: 0.03,
  cap_amount: null,
  unit_label: '元',
  currency: 'TWD',
  period_type: 'calendar_month',
  starts_on: null,
  ends_on: null,
  location_type: 'any',
  countries: [],
  min_single_amount: null,
  inclusion_mode: 'auto',
  note: null,
  account_ids: ['acc-a'],
  merchant_ids: [],
  excluded_merchant_ids: [],
  wallet_ids: ['w-x'],
  excluded_wallet_ids: [],
  benefit_id: null,
  day_condition: 'any',
  merchant_group_ids: ['g-1'],
  excluded_merchant_group_ids: [],
  holiday_calendar_missing: false,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

const walletPlan = {
  ...cardPlan,
  id: 'plan-wallet',
  name: 'X 支付 1%',
  rate: 0.01,
  unit_label: '點',
  account_ids: [],
  wallet_ids: [],
  merchant_group_ids: [],
  owner_type: 'wallet',
  owner_wallet_ids: ['w-x'],
  bound_account_ids: ['acc-a'],
  designation_mode: 'any',
  point_type_id: 'pt-x',
}

const pointType = { id: 'pt-x', name: 'X 點數', value: 0.5, currency: 'TWD', created_at: '', updated_at: '' }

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
        'GET /accounts': () => ok([{ id: 'acc-a', name: 'A 卡', type: 'CREDIT_CARD', currency: 'TWD', balance: 0 }]),
        'GET /wallets': () => ok([{ id: 'w-x', name: 'X 支付' }]),
        'GET /reward-point-types': () => ok([pointType]),
        'GET /reward-plans': () => ok([cardPlan, walletPlan]),
      }[`${call.method} ${call.path}`]
    const { status, body } = handler ? handler(call) : { status: 404, body: { code: 404, message: 'not found', data: null } }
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

test('point type calls hit /reward-point-types', async () => {
  routes['POST /reward-point-types'] = () => ok(pointType)
  routes['PUT /reward-point-types/pt-x'] = () => ok(pointType)
  const c = new ZenBillClient(BASE, 'zbat_test')
  await c.listRewardPointTypes()
  await c.createRewardPointType({ name: 'X 點數', value: 0.5, currency: 'TWD' })
  await c.updateRewardPointType('pt-x', { name: 'X 點數', value: 0.4, currency: 'TWD' })
  assert.deepEqual(
    calls.map((x) => `${x.method} ${x.path}`),
    ['GET /reward-point-types', 'POST /reward-point-types', 'PUT /reward-point-types/pt-x'],
  )
  assert.deepEqual(calls[2].body, { name: 'X 點數', value: 0.4, currency: 'TWD' })
})

// --- plan body ---

test('planBodyOf carries the wallet fields, and defaults them for an old response', () => {
  const body = planBodyOf(walletPlan)
  assert.equal(body.owner_type, 'wallet')
  assert.deepEqual(body.owner_wallet_ids, ['w-x'])
  assert.deepEqual(body.bound_account_ids, ['acc-a'])
  assert.equal(body.designation_mode, 'any')
  assert.equal(body.point_type_id, 'pt-x')

  const old = planBodyOf(cardPlan)
  assert.equal(old.owner_type, 'account')
  assert.deepEqual(old.owner_wallet_ids, [])
  assert.deepEqual(old.bound_account_ids, [])
  assert.equal(old.designation_mode, 'any')
  assert.equal(old.point_type_id, null)
})

test('mergePlanUpdate sets designation_mode and clears point_type_id with null', () => {
  const body = mergePlanUpdate(walletPlan, { designation_mode: 'all', point_type_id: null })
  assert.equal(body.designation_mode, 'all')
  assert.equal(body.point_type_id, null)
  assert.deepEqual(body.owner_wallet_ids, ['w-x'])
})

test('create_reward_plan sends the wallet owner fields to POST /reward-plans', async () => {
  routes['POST /reward-plans'] = () => ok(walletPlan)
  const { text, isError } = await call('create_reward_plan', {
    name: 'X 支付 1%',
    rate: 0.01,
    unit_label: '點',
    currency: 'TWD',
    period_type: 'billing_cycle',
    owner_type: 'wallet',
    owner_wallet_ids: ['w-x'],
    bound_account_ids: ['acc-a'],
    point_type_id: 'pt-x',
  })
  assert.equal(isError, false, text)
  const [post] = apiCalls('POST', '/reward-plans')
  assert.equal(post.body.owner_type, 'wallet')
  assert.deepEqual(post.body.owner_wallet_ids, ['w-x'])
  assert.deepEqual(post.body.bound_account_ids, ['acc-a'])
  assert.equal(post.body.point_type_id, 'pt-x')
  assert.equal(post.body.account_ids, undefined, 'a wallet plan needs no account_ids')
  assert.match(text, /支付回饋: X 支付 \(w-x\)・限 A 卡 \(acc-a\)/)
})

test('update_reward_plan merges designation_mode into the full PUT body', async () => {
  routes['GET /reward-plans/plan-card'] = () => ok(cardPlan)
  routes['PUT /reward-plans/plan-card'] = (c) => ok({ ...cardPlan, ...c.body })
  const { text, isError } = await call('update_reward_plan', { plan_id: 'plan-card', designation_mode: 'all' })
  assert.equal(isError, false, text)
  const [put] = apiCalls('PUT', '/reward-plans/plan-card')
  assert.equal(put.body.designation_mode, 'all')
  assert.equal(put.body.owner_type, 'account')
  assert.deepEqual(put.body.account_ids, ['acc-a'])
  assert.match(text, /指定條件: 全部符合/)
})

// --- plan output ---

test('formatRewardPlan shows the wallet owner, bound cards and the point type', () => {
  const text = formatRewardPlan(walletPlan, {
    accounts: new Map([['acc-a', 'A 卡']]),
    wallets: new Map([['w-x', 'X 支付']]),
    pointTypes: [pointType],
  })
  assert.match(text, /支付回饋: X 支付 \(w-x\)・限 A 卡 \(acc-a\)/)
  assert.doesNotMatch(text, /accounts:/)
  assert.match(text, /點數種類: X 點數（1 點 = 0\.5 TWD）/)
  const unbound = formatRewardPlan({ ...walletPlan, bound_account_ids: [] }, { wallets: new Map([['w-x', 'X 支付']]) })
  assert.match(unbound, /支付回饋: X 支付 \(w-x\)・不限綁定卡/)
})

test('formatRewardPlan states 指定條件全部符合 only when both sides are set', () => {
  assert.match(formatRewardPlan({ ...cardPlan, designation_mode: 'all' }), /指定條件: 全部符合/)
  assert.doesNotMatch(formatRewardPlan({ ...cardPlan, designation_mode: 'all', wallet_ids: [] }), /指定條件/)
  assert.doesNotMatch(formatRewardPlan({ ...cardPlan, designation_mode: 'any' }), /指定條件/)
})

test('formatRewardPlan output for an old card plan is unchanged', () => {
  const text = formatRewardPlan(cardPlan, { accounts: new Map([['acc-a', 'A 卡']]) })
  assert.equal(
    text,
    [
      'plan-card  A 卡 指定支付 3%  3% TWD, no cap, per 自然月, 自動計入',
      '  accounts: A 卡 (acc-a)',
      '  指定通路群組: g-1',
      '  指定行動支付: w-x',
    ].join('\n'),
  )
})

test('list_reward_plans with account_id also finds wallet plans bound to that card', async () => {
  const { text } = await call('list_reward_plans', { account_id: 'acc-a' })
  assert.match(text, /plan-card/)
  assert.match(text, /plan-wallet .*X 支付 1%/)
  assert.match(text, /點數種類: X 點數（1 點 = 0\.5 TWD）/)
})

// --- point type tools ---

test('formatPointType shows the name and 1 點 = value currency', () => {
  assert.equal(formatPointType(pointType), 'pt-x  X 點數  1 點 = 0.5 TWD')
  assert.equal(formatPointType({ ...pointType, value: 0.333333333 }), 'pt-x  X 點數  1 點 = 0.333333 TWD')
})

test('list_point_types lists each type with the plans using it', async () => {
  const { text } = await call('list_point_types', {})
  assert.match(text, /pt-x {2}X 點數 {2}1 點 = 0\.5 TWD/)
  assert.match(text, /used by plans: X 支付 1%/)
})

test('create_point_type POSTs name, value and currency (TWD by default)', async () => {
  routes['POST /reward-point-types'] = (c) => ok({ ...pointType, ...c.body })
  const { text } = await call('create_point_type', { name: 'X 點數', value: 0.5 })
  assert.deepEqual(apiCalls('POST', '/reward-point-types')[0].body, { name: 'X 點數', value: 0.5, currency: 'TWD' })
  assert.match(text, /Created point type:\npt-x {2}X 點數 {2}1 點 = 0\.5 TWD/)
})

test('update_point_type keeps the fields not given (PUT replaces all three)', async () => {
  routes['PUT /reward-point-types/pt-x'] = (c) => ok({ ...pointType, ...c.body })
  const { text } = await call('update_point_type', { point_type_id: 'pt-x', value: 0.4 })
  assert.deepEqual(apiCalls('PUT', '/reward-point-types/pt-x')[0].body, { name: 'X 點數', value: 0.4, currency: 'TWD' })
  assert.match(text, /1 點 = 0\.4 TWD/)
})

test('update_point_type finds a type by name and reports an unknown one', async () => {
  routes['PUT /reward-point-types/pt-x'] = (c) => ok({ ...pointType, ...c.body })
  await call('update_point_type', { point_type_id: 'X 點數', name: 'X Points' })
  assert.equal(apiCalls('PUT', '/reward-point-types/pt-x')[0].body.name, 'X Points')
  const { text } = await call('update_point_type', { point_type_id: 'nope', value: 1 })
  assert.match(text, /No point type matches/)
})

// --- 刷卡建議 ---

const basePlan = {
  rate: 0.01,
  currency: 'TWD',
  status: 'counted',
  remaining_spend: null,
  min_single_amount_note: null,
  needs_manual_mark: false,
}

const recommendation = {
  country: 'TW',
  overseas: false,
  amount: 2000,
  currency: 'TWD',
  hidden_wallet_count: 2,
  combos: [
    {
      account_ids: ['acc-a'],
      card_label: 'A 卡',
      wallet: { id: 'w-x', name: 'X 支付' },
      equivalent_wallets: [],
      reward_amount: 40,
      reward_rate: 0.02,
      plans: [
        { ...basePlan, plan_id: 'p-card', name: 'A 卡 1%', unit_label: '元', reward: 20, source: 'card', point_type: null, reward_value: 20 },
        {
          ...basePlan,
          plan_id: 'p-wallet',
          name: 'X 支付 2%',
          rate: 0.02,
          unit_label: '點',
          reward: 40,
          source: 'wallet',
          point_type: { id: 'pt-x', name: 'X 點數', value: 0.5, currency: 'TWD' },
          reward_value: 20,
          status: 'partially_capped',
          remaining_spend: 300,
        },
      ],
      benefit: null,
      benefit_alternatives: [],
    },
  ],
}

test('formatRecommendation labels 支付回饋 and shows the ≈ value of points', () => {
  const text = formatRecommendation(recommendation, { place: '某超市' })
  assert.match(text, /\n {3}- A 卡 1%：20 TWD\n/, 'a cash plan in the query currency gets no ≈')
  assert.match(text, /- \[支付回饋\] X 支付 2%：40 點（≈ 20 TWD；部分封頂、剩餘可刷 300 TWD）/)
  assert.match(text, /\n已隱藏 2 個這家不能用的支付\n/)
})

test('formatRecommendation shows ≈ for a plan without notes and a foreign cash plan', () => {
  const plans = [
    { ...recommendation.combos[0].plans[1], status: 'counted', remaining_spend: null },
    { ...basePlan, plan_id: 'p-jpy', name: 'JPY 2%', unit_label: '元', currency: 'JPY', reward: 90, reward_value: 19 },
  ]
  const text = formatRecommendation({ ...recommendation, hidden_wallet_count: 0, combos: [{ ...recommendation.combos[0], plans }] })
  assert.match(text, /- \[支付回饋\] X 支付 2%：40 點（≈ 20 TWD）\n/)
  assert.match(text, /- JPY 2%：90 JPY（≈ 19 TWD）/)
  assert.doesNotMatch(text, /已隱藏/)
})

test('formatRecommendation ignores reward_value without an amount', () => {
  const combo = {
    ...recommendation.combos[0],
    reward_amount: null,
    plans: recommendation.combos[0].plans.map((p) => ({ ...p, reward: null, reward_value: null })),
  }
  const text = formatRecommendation({ ...recommendation, amount: null, currency: null, combos: [combo] })
  assert.match(text, /- \[支付回饋\] X 支付 2%：2%（部分封頂、剩餘可刷 300 TWD）/)
  assert.doesNotMatch(text, /≈/)
})

test('formatRecommendation shows the converted rate of a point plan without an amount', () => {
  const combo = {
    ...recommendation.combos[0],
    reward_amount: null,
    plans: [{ ...recommendation.combos[0].plans[1], reward: null, reward_value: null, value_rate: 0.01, status: 'counted', remaining_spend: null }],
  }
  const text = formatRecommendation({ ...recommendation, amount: null, currency: null, combos: [combo] })
  assert.match(text, /- \[支付回饋\] X 支付 2%：2%（≈ 1%）\n/)
})

test('formatRecommendation marks the combo ≈ when a point type is in another currency', () => {
  const plans = [{ ...recommendation.combos[0].plans[1], point_type: { id: 'pt-y', name: 'Y', value: 1, currency: 'JPY' } }]
  const text = formatRecommendation({ ...recommendation, combos: [{ ...recommendation.combos[0], plans }] })
  assert.match(text, /1\. A 卡 × X 支付 — ≈40 TWD・2%/)
})

test('formatRecommendation output for an old response is unchanged', () => {
  const old = {
    country: 'TW',
    overseas: false,
    amount: 1000,
    currency: 'TWD',
    combos: [
      {
        account_ids: ['acc-a'],
        card_label: 'A 卡',
        wallet: null,
        equivalent_wallets: [],
        reward_amount: 30,
        reward_rate: 0.03,
        plans: [{ ...basePlan, plan_id: 'p1', name: 'A 卡 3%', rate: 0.03, unit_label: '點', reward: 30 }],
        benefit: null,
        benefit_alternatives: [],
      },
    ],
  }
  assert.equal(
    formatRecommendation(old),
    ['刷卡建議：不限商家（TW 國內）・1000 TWD', '1. A 卡 × 實體卡 — 30 TWD・3%', '   - A 卡 3%：30 點', '只是建議，不會寫入任何交易。'].join('\n'),
  )
})

// --- 收款支付 stays out of agent writes ---

test('update_merchant_group never sends accepted_wallet_ids, even when the group has them', async () => {
  const group = {
    id: 'g-1',
    name: '某超市',
    merchant_ids: ['m-1'],
    plan_ids: [],
    accepted_wallet_ids: ['w-x'],
    created_at: '',
    updated_at: '',
  }
  routes['GET /merchant-groups/g-1'] = () => ok(group)
  routes['PUT /merchant-groups/g-1'] = () => ok(group)
  routes['GET /merchant-groups'] = () => ok([group])
  const { isError } = await call('update_merchant_group', {
    group_id: 'g-1',
    add_merchant_ids: ['m-2'],
    accepted_wallet_ids: ['w-x'],
  })
  assert.equal(isError, false)
  const [put] = apiCalls('PUT', '/merchant-groups/g-1')
  assert.deepEqual(Object.keys(put.body).sort(), ['merchant_ids', 'name'])
  assert.deepEqual(put.body.merchant_ids, ['m-1', 'm-2'])
})

test('create_merchant_group never sends accepted_wallet_ids', async () => {
  routes['POST /merchant-groups'] = (c) => ok({ id: 'g-2', plan_ids: [], ...c.body })
  await call('create_merchant_group', { name: '某商場', merchant_ids: [], accepted_wallet_ids: [] })
  assert.deepEqual(Object.keys(apiCalls('POST', '/merchant-groups')[0].body).sort(), ['merchant_ids', 'name'])
})
