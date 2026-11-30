// Reward setup surface (reward:read / reward:write): client request shapes, the GET-then-merge
// update helpers, and the plain-text outputs. Runs against .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { ZenBillApiError, ZenBillClient } from '../.test-build/client.js'
import {
  findBenefit,
  formatBenefitSet,
  formatRecommendation,
  formatRewardPlan,
  mergeBenefitSetUpdate,
  mergeGroupMembers,
  mergePlanUpdate,
} from '../.test-build/rewardFormat.js'

const BASE = 'http://zenbill.test/api/v1'
let calls
let nextResponse
const realFetch = globalThis.fetch

beforeEach(() => {
  calls = []
  nextResponse = { status: 200, body: { code: 0, message: 'ok', data: { id: 'x' } } }
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body) })
    return new Response(JSON.stringify(nextResponse.body), { status: nextResponse.status })
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
})

const client = () => new ZenBillClient(BASE, 'zbat_test')

const plan = {
  id: 'plan-1',
  name: 'CUBE 樂饗購 3%',
  rate: 0.03,
  cap_amount: 500,
  unit_label: '點',
  currency: 'TWD',
  period_type: 'calendar_month',
  starts_on: '2026-07-01',
  ends_on: '2026-12-31',
  location_type: 'any',
  countries: [],
  min_single_amount: null,
  inclusion_mode: 'auto',
  note: '限餐飲',
  account_ids: ['acc-cube'],
  merchant_ids: ['m-1'],
  excluded_merchant_ids: [],
  wallet_ids: [],
  excluded_wallet_ids: [],
  benefit_id: 'b-dining',
  day_condition: 'holiday',
  merchant_group_ids: ['g-1'],
  excluded_merchant_group_ids: [],
  holiday_calendar_missing: true,
  created_at: '2026-11-30T00:00:00Z',
  updated_at: '2026-11-30T00:00:00Z',
  user_id: 'u-1',
}

const set = {
  id: 'set-1',
  name: 'CUBE 權益',
  resolution: 'transaction_date',
  account_ids: ['acc-cube'],
  benefits: [
    { id: 'b-digital', name: '玩數位', sort_order: 0 },
    { id: 'b-dining', name: '樂饗購', sort_order: 1 },
    { id: 'b-travel', name: '趣旅行', sort_order: 2 },
  ],
  current_benefit_id: 'b-digital',
  current_effective_on: '2026-11-01',
  created_at: '2026-11-30T00:00:00Z',
  updated_at: '2026-11-30T00:00:00Z',
}

// --- client paths ---

test('reward plan, group and benefit set calls hit the documented routes', async () => {
  const c = client()
  await c.listRewardPlans()
  await c.getRewardPlan('plan-1')
  await c.createRewardPlan({ name: 'x', rate: 0.01 })
  await c.updateRewardPlan('plan-1', { name: 'y' })
  await c.listMerchantGroups()
  await c.getMerchantGroup('g-1')
  await c.createMerchantGroup({ name: '統一集團', merchant_ids: ['m-1'] })
  await c.updateMerchantGroup('g-1', { name: '統一', merchant_ids: [] })
  await c.listBenefitSets()
  await c.getBenefitSet('set-1')
  await c.createBenefitSet({ name: 'CUBE', resolution: 'transaction_date', account_ids: ['a'], benefits: [{ name: '玩數位' }] })
  await c.updateBenefitSet('set-1', { name: 'CUBE', resolution: 'month_end', account_ids: ['a'], benefits: [] })
  await c.listBenefitSwitches('set-1')
  assert.deepEqual(
    calls.map((x) => `${x.method} ${x.url.slice(BASE.length)}`),
    [
      'GET /reward-plans',
      'GET /reward-plans/plan-1',
      'POST /reward-plans',
      'PUT /reward-plans/plan-1',
      'GET /merchant-groups',
      'GET /merchant-groups/g-1',
      'POST /merchant-groups',
      'PUT /merchant-groups/g-1',
      'GET /reward-benefit-sets',
      'GET /reward-benefit-sets/set-1',
      'POST /reward-benefit-sets',
      'PUT /reward-benefit-sets/set-1',
      'GET /reward-benefit-sets/set-1/switches',
    ],
  )
  assert.deepEqual(calls[6].body, { name: '統一集團', merchant_ids: ['m-1'] })
})

test('createBenefitSwitch sends effective_on only when given', async () => {
  await client().createBenefitSwitch('set-1', 'b-dining')
  await client().createBenefitSwitch('set-1', 'b-dining', '2026-11-20')
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].url, `${BASE}/reward-benefit-sets/set-1/switches`)
  assert.deepEqual(calls[0].body, { benefit_id: 'b-dining' })
  assert.deepEqual(calls[1].body, { benefit_id: 'b-dining', effective_on: '2026-11-20' })
})

test('deleteBenefitSwitch DELETEs the switch under its set', async () => {
  await client().deleteBenefitSwitch('set-1', 'sw-1')
  assert.equal(calls[0].method, 'DELETE')
  assert.equal(calls[0].url, `${BASE}/reward-benefit-sets/set-1/switches/sw-1`)
})

test('getRewardRecommendations sends only the given query keys', async () => {
  await client().getRewardRecommendations({ merchant_id: 'm-1', amount: 1000, currency: 'TWD' })
  await client().getRewardRecommendations({ q: '全聯', country: 'JP' })
  await client().getRewardRecommendations({})
  assert.equal(calls[0].url, `${BASE}/reward-recommendations?merchant_id=m-1&amount=1000&currency=TWD`)
  assert.equal(calls[1].url, `${BASE}/reward-recommendations?q=%E5%85%A8%E8%81%AF&country=JP`)
  assert.equal(calls[2].url, `${BASE}/reward-recommendations`)
})

test('a 409 names the plans in the way', async () => {
  nextResponse = { status: 409, body: { code: 409, message: '權益仍有方案使用', data: { plan_ids: ['plan-1', 'plan-2'] } } }
  await assert.rejects(client().updateBenefitSet('set-1', { name: 'x', resolution: 'month_end', account_ids: [], benefits: [] }), (err) => {
    assert.ok(err instanceof ZenBillApiError)
    assert.equal(err.status, 409)
    assert.match(err.message, /權益仍有方案使用/)
    assert.match(err.message, /plan-1, plan-2/)
    return true
  })
})

test('an agent refused deleting a switch it did not record sees the server message', async () => {
  nextResponse = { status: 403, body: { code: 403, message: 'agent can only delete benefit switches it recorded' } }
  await assert.rejects(client().deleteBenefitSwitch('set-1', 'sw-1'), /only delete benefit switches it recorded/)
})

// --- GET-then-merge updates ---

test('mergePlanUpdate keeps every field not given, and null clears', () => {
  const body = mergePlanUpdate(plan, { rate: 0.05, cap_amount: null, benefit_id: undefined })
  assert.equal(body.rate, 0.05)
  assert.equal(body.cap_amount, null)
  assert.equal(body.benefit_id, 'b-dining', 'undefined keeps')
  assert.deepEqual(body.merchant_group_ids, ['g-1'])
  assert.equal(body.note, '限餐飲')
  assert.equal(body.day_condition, 'holiday')
  assert.equal('id' in body, false, 'only request keys are sent')
  assert.equal('holiday_calendar_missing' in body, false)
  assert.deepEqual(plan.merchant_group_ids, ['g-1'], 'the plan read is not mutated')
})

test('mergeGroupMembers adds and removes against the current list, or replaces', () => {
  assert.deepEqual(mergeGroupMembers(['a', 'b'], { add_merchant_ids: ['c', 'a'], remove_merchant_ids: ['b'] }), ['a', 'c'])
  assert.deepEqual(mergeGroupMembers(['a', 'b'], { merchant_ids: ['z', 'z'] }), ['z'])
  assert.deepEqual(mergeGroupMembers(['a'], {}), ['a'])
})

test('mergeBenefitSetUpdate carries untouched 權益 by id, renames in place and appends new ones', () => {
  const body = mergeBenefitSetUpdate(set, {
    rename_benefits: [{ benefit: '趣旅行', new_name: '趣旅行2' }],
    remove_benefits: ['b-digital'],
    add_benefits: ['集精選'],
  })
  assert.deepEqual(body, {
    name: 'CUBE 權益',
    resolution: 'transaction_date',
    account_ids: ['acc-cube'],
    benefits: [{ id: 'b-dining', name: '樂饗購' }, { id: 'b-travel', name: '趣旅行2' }, { name: '集精選' }],
  })
  assert.throws(() => mergeBenefitSetUpdate(set, { remove_benefits: ['不存在'] }), /不存在/)
})

test('findBenefit matches by id or name', () => {
  assert.equal(findBenefit(set, '樂饗購').id, 'b-dining')
  assert.equal(findBenefit(set, 'b-travel').name, '趣旅行')
  assert.equal(findBenefit(set, 'nope'), undefined)
})

// --- outputs ---

test('formatRewardPlan names benefit, groups and flags a missing holiday calendar', () => {
  const text = formatRewardPlan(plan, {
    accounts: new Map([['acc-cube', 'CUBE']]),
    groups: new Map([['g-1', '餐飲']]),
    merchants: new Map([['m-1', '鼎泰豐']]),
    sets: [set],
  })
  assert.match(text, /^plan-1 {2}CUBE 樂饗購 3% {2}3% TWD, cap 500 點, per 自然月, valid 2026-07-01~2026-12-31, 自動計入/)
  assert.match(text, /accounts: CUBE \(acc-cube\)/)
  assert.match(text, /所屬權益: CUBE 權益／樂饗購/)
  assert.match(text, /conditions: 日期 假日/)
  assert.match(text, /指定商家: 鼎泰豐 \(m-1\)/)
  assert.match(text, /指定通路群組: 餐飲 \(g-1\)/)
  assert.match(text, /假日資料未匯入/)
})

test('formatBenefitSet marks the current 權益 and lists switches with the recorder', () => {
  const text = formatBenefitSet({ ...set, resolution: 'month_end' }, new Map([['acc-cube', 'CUBE']]), [
    { id: 'sw-2', benefit_set_id: 'set-1', benefit_id: 'b-digital', benefit_name: '玩數位', effective_on: '2026-11-01', created_by_actor: 'agent', created_by_agent_name: '水豚君', created_at: '' },
    { id: 'sw-1', benefit_set_id: 'set-1', benefit_id: 'b-dining', benefit_name: '樂饗購', effective_on: '2026-10-01', created_by_actor: 'user', created_by_agent_name: null, created_at: '' },
  ])
  assert.match(text, /set-1 {2}CUBE 權益 {2}\(依月底\)/)
  assert.match(text, /目前權益: 玩數位（since 2026-11-01）/)
  assert.match(text, /b-digital {2}玩數位 {2}← 目前/)
  assert.match(text, /切換會影響整個月/)
  assert.match(text, /sw-2 {2}2026-11-01 → 玩數位 {2}\[水豚君記錄\]/)
  assert.match(text, /sw-1 {2}2026-10-01 → 樂饗購 {2}\[本人記錄\]/)
  assert.match(formatBenefitSet({ ...set, current_benefit_id: null }), /目前權益: 尚未設定目前權益/)
})

const recommendation = {
  country: 'JP',
  overseas: true,
  amount: 1000,
  currency: 'TWD',
  combos: [
    {
      account_ids: ['acc-cube'],
      card_label: 'CUBE',
      wallet: { id: 'w-apple', name: 'Apple Pay' },
      equivalent_wallets: [{ id: 'w-line', name: 'LINE Pay' }],
      reward_amount: 30,
      reward_rate: 0.03,
      plans: [
        { plan_id: 'p1', name: '樂饗購 3%', rate: 0.03, unit_label: '點', currency: 'TWD', status: 'partially_capped', reward: 30, remaining_spend: 200, min_single_amount_note: null, needs_manual_mark: false },
      ],
      benefit: { benefit_set_id: 'set-1', resolution: 'transaction_date', best_benefit_id: 'b-dining', best_benefit_name: '樂饗購', current_benefit_id: 'b-digital', current_benefit_name: '玩數位', needs_switch: true },
      benefit_alternatives: [
        { benefit_id: 'b-dining', benefit_name: '樂饗購', reward_amount: 30, reward_rate: 0.03 },
        { benefit_id: 'b-digital', benefit_name: '玩數位', reward_amount: 3, reward_rate: 0.003 },
      ],
    },
    {
      account_ids: ['acc-kuma'],
      card_label: '熊本熊',
      wallet: null,
      equivalent_wallets: [],
      reward_amount: 20,
      reward_rate: 0.02,
      plans: [
        { plan_id: 'p2', name: '熊本熊 2%', rate: 0.02, unit_label: '元', currency: 'TWD', status: 'counted', reward: 20, remaining_spend: null, min_single_amount_note: null, needs_manual_mark: true },
      ],
      benefit: null,
      benefit_alternatives: [],
    },
    { account_ids: ['acc-x'], card_label: '台新', wallet: null, equivalent_wallets: [], reward_amount: 0, reward_rate: 0, plans: [], benefit: null, benefit_alternatives: [] },
  ],
}

test('formatRecommendation ranks combos with switch, manual-mark and overseas-fee notes', () => {
  const text = formatRecommendation(recommendation, { place: '唐吉訶德' })
  const lines = text.split('\n')
  assert.equal(lines[0], '刷卡建議：唐吉訶德（JP 海外）・1000 TWD')
  assert.equal(lines[1], '1. CUBE × Apple Pay — 30 TWD・3%  【需切換權益：切到樂饗購（目前：玩數位）】')
  assert.match(text, /record_benefit_switch benefit_set_id=set-1 benefit_id=b-dining/)
  assert.match(text, /等同：LINE Pay/)
  assert.match(text, /- 樂饗購 3%：30 點（部分封頂、剩餘可刷 200 TWD）/)
  assert.match(text, /各權益：樂饗購 30 TWD・3%；玩數位 3 TWD・0\.3%/)
  assert.match(text, /\n2\. 熊本熊 × 實體卡 — 20 TWD・2%\n/)
  assert.match(text, /⚠ 需手動計入：熊本熊 2%/)
  assert.match(text, /回饋為 0：台新 × 實體卡/)
  assert.match(text, /⚠ 海外交易可能另收國外交易服務費，未計入排名。/)
})

test('formatRecommendation without amount compares rates and states no benefit set is unset', () => {
  const text = formatRecommendation({
    ...recommendation,
    country: 'TW',
    overseas: false,
    amount: null,
    currency: null,
    combos: [{ ...recommendation.combos[0], reward_amount: null, benefit: { ...recommendation.combos[0].benefit, current_benefit_id: null, current_benefit_name: null } }],
  })
  assert.match(text, /^刷卡建議：不限商家（TW 國內）・未填金額（只比回饋率）/)
  assert.match(text, /1\. CUBE × Apple Pay — 3% {2}【需切換權益：切到樂饗購（尚未設定目前權益）】/)
  assert.doesNotMatch(text, /國外交易服務費/)
})
