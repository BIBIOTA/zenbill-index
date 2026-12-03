// 指定權益 / 當月權益 on transactions and 商家預設權益 on merchants, as tool output shows them.
// Runs against .test-build/ (see client.test.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  TRANSACTION_BENEFIT_SOURCE_LABELS,
  benefitNames,
  formatMerchant,
  formatTransaction,
  needsBenefitNames,
  transactionBenefitLabel,
} from '../.test-build/transactionFormat.js'

const sets = [
  {
    id: 'set-cube',
    name: 'CUBE 權益',
    resolution: 'transaction_date',
    account_ids: ['acc-cube'],
    benefits: [
      { id: 'b-dining', name: '樂饗購', sort_order: 0 },
      { id: 'b-travel', name: '趣旅行', sort_order: 1 },
    ],
    current_benefit_id: 'b-travel',
    current_effective_on: '2026-11-01',
    created_at: '',
    updated_at: '',
  },
]

const tx = {
  id: 'tx-1',
  account_id: 'acc-cube',
  type: 'EXPENSE',
  amount: 520,
  occurred_at: '2026-11-20T00:00:00Z',
  category_id: null,
  merchant_id: null,
  note: '',
  original_amount: null,
  original_currency: null,
  exchange_rate: null,
  country_override: null,
  spending_country: null,
  created_by_actor: 'agent',
  merchant: { name: '鼎泰豐' },
}

test('source labels match @zenbill/shared TRANSACTION_BENEFIT_SOURCE_LABELS', () => {
  assert.deepEqual({ ...TRANSACTION_BENEFIT_SOURCE_LABELS }, { manual: '手動指定', switch: '依切換紀錄', month: '當月權益' })
})

test('a resolved benefit shows its name and source', () => {
  for (const [source, label] of [
    ['manual', '手動指定'],
    ['switch', '依切換紀錄'],
    ['month', '當月權益'],
  ]) {
    const t = { ...tx, benefit: { id: 'b-dining', name: '樂饗購', benefit_set_id: 'set-cube', source } }
    assert.equal(transactionBenefitLabel(t), `權益：樂饗購（${label}）`)
  }
})

test('a list row with only benefit_id reads as 手動指定 by name, or by id without names', () => {
  const t = { ...tx, benefit_id: 'b-dining' }
  assert.equal(transactionBenefitLabel(t, benefitNames(sets)), '權益：樂饗購（手動指定）')
  assert.equal(transactionBenefitLabel(t), '權益：b-dining（手動指定）')
})

test('no benefit → no label, and the transaction line is unchanged', () => {
  assert.equal(transactionBenefitLabel({ ...tx, benefit_id: null, benefit: null }), '')
  assert.equal(formatTransaction({ ...tx, benefit_id: null }, 'TWD'), 'tx-1  2026-11-20  EXPENSE 520 TWD  鼎泰豐  [by agent]')
})

test('formatTransaction puts the benefit after merchant and wallet', () => {
  const line = formatTransaction(
    { ...tx, benefit_id: 'b-dining', wallet: { id: 'w-1', name: 'Apple Pay' }, note: '午餐' },
    'TWD',
    benefitNames(sets),
  )
  assert.equal(line, 'tx-1  2026-11-20  EXPENSE 520 TWD  鼎泰豐  via Apple Pay  權益：樂饗購（手動指定）  "午餐"  [by agent]')
})

test('needsBenefitNames only when a row has a bare benefit_id', () => {
  assert.equal(needsBenefitNames([{ ...tx, benefit_id: null }, tx]), false)
  assert.equal(needsBenefitNames([{ ...tx, benefit_id: 'b-dining' }]), true)
  const resolved = { benefit_id: 'b-dining', benefit: { id: 'b-dining', name: '樂饗購', source: 'manual' } }
  assert.equal(needsBenefitNames([resolved]), false)
})

const merchant = {
  id: 'm-1',
  name: '鼎泰豐',
  default_category_id: 'c-food',
  default_account_id: 'acc-cube',
  default_country: 'TW',
  default_wallet_id: 'w-1',
  default_benefit_id: 'b-dining',
}

test('formatMerchant names the default benefit along with the other defaults', () => {
  const line = formatMerchant(merchant, {
    categories: new Map([['c-food', '餐飲']]),
    accounts: new Map([['acc-cube', 'CUBE']]),
    wallets: new Map([['w-1', 'Apple Pay']]),
    benefits: benefitNames(sets),
  })
  assert.equal(
    line,
    'm-1  鼎泰豐  (default category 餐飲 c-food; account CUBE acc-cube; country TW; wallet Apple Pay w-1; benefit 樂饗購 b-dining)',
  )
})

test('formatMerchant falls back to ids and omits an unset default benefit', () => {
  assert.equal(
    formatMerchant({ ...merchant, default_category_id: null, default_wallet_id: null, default_country: null }),
    'm-1  鼎泰豐  (default account acc-cube; benefit b-dining)',
  )
  assert.equal(
    formatMerchant({ id: 'm-2', name: '全聯', default_category_id: null, default_account_id: null, default_country: null, default_benefit_id: null }),
    'm-2  全聯',
  )
})
