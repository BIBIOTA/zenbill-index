import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/client'
import type { BenefitSet, BenefitSwitch, MerchantGroup, RewardPlan } from '../../types'
import {
  benefitDraftReducer,
  benefitFieldFor,
  benefitMonthOf,
  formatBenefitClearPreview,
  formatBenefitInUseByTransactions,
  formatMonthBenefitConfirm,
  monthBenefitSpillsOver,
  formatSwitchBenefitPlaceholder,
  formatTransactionBenefit,
  getConflictTransactionCount,
  initialBenefitDraft,
  isBenefitAllowedFor,
  merchantDefaultsFor,
  MONTH_BENEFIT_SAVE_FAILED,
  resolveMerchantDefaultBenefit,
  merchantBenefitGroupHint,
  formatMerchantBenefitGroupHint,
  resolveTransactionBenefit,
  isFutureBenefitMonth,
  switchBenefitOn,
  SWITCH_BENEFIT_NONE_PLACEHOLDER,
  FUTURE_MONTH_BENEFIT_NOTE,
} from '../transactionBenefit'

const set = (over: Partial<BenefitSet>): BenefitSet => ({
  id: 's',
  name: 'Set',
  resolution: 'transaction_date',
  account_ids: [],
  benefits: [],
  current_benefit_id: null,
  current_effective_on: null,
  created_at: '',
  updated_at: '',
  ...over,
})

const cube = set({
  id: 'cube-set',
  name: 'CUBE',
  account_ids: ['cube', 'cube-usd'],
  benefits: [
    { id: 'digital', name: '玩數位', sort_order: 0 },
    { id: 'dining', name: '樂饗購', sort_order: 1 },
  ],
  current_benefit_id: 'digital',
})
const richart = set({
  id: 'richart-set',
  name: 'Richart',
  account_ids: ['richart'],
  benefits: [{ id: 'pay', name: 'Pay 著刷', sort_order: 0 }],
  current_benefit_id: null,
})
const unicard = set({
  id: 'uni-set',
  name: 'Unicard',
  resolution: 'month_end',
  account_ids: ['unicard'],
  benefits: [
    { id: 'any', name: '任意選', sort_order: 0 },
    { id: 'up', name: 'UP 選', sort_order: 1 },
  ],
  current_benefit_id: 'any',
})
const sets = [cube, richart, unicard]

describe('benefitFieldFor', () => {
  it('account in no set → none', () => {
    expect(benefitFieldFor('pi', sets)).toEqual({ mode: 'none', set: null })
  })
  it('no account → none', () => {
    expect(benefitFieldFor(null, sets)).toEqual({ mode: 'none', set: null })
    expect(benefitFieldFor('cube', undefined)).toEqual({ mode: 'none', set: null })
  })
  it('transaction_date set → override', () => {
    expect(benefitFieldFor('cube-usd', sets)).toEqual({ mode: 'override', set: cube })
  })
  it('month_end set → month', () => {
    expect(benefitFieldFor('unicard', sets)).toEqual({ mode: 'month', set: unicard })
  })
})

describe('isBenefitAllowedFor', () => {
  it.each([
    ['benefit of the account override set', 'cube', 'dining', true],
    ['benefit of another set', 'cube', 'pay', false],
    ['month_end set never takes an override', 'unicard', 'up', false],
    ['account in no set', 'pi', 'dining', false],
    ['no account', null, 'dining', false],
  ] as const)('%s', (_, account, benefit, expected) => {
    expect(isBenefitAllowedFor(account, benefit, sets)).toBe(expected)
  })
})

describe('merchantDefaultsFor', () => {
  it('carries account, wallet and a still-valid default benefit as one group', () => {
    expect(
      merchantDefaultsFor(
        { default_account_id: 'cube', default_wallet_id: 'line-pay', default_benefit_id: 'dining' },
        sets,
      ),
    ).toEqual({ account_id: 'cube', wallet_id: 'line-pay', benefit_id: 'dining' })
  })
  it('drops a default benefit no longer valid for the default account', () => {
    expect(
      merchantDefaultsFor(
        { default_account_id: 'richart', default_wallet_id: null, default_benefit_id: 'dining' },
        sets,
      ),
    ).toEqual({ account_id: 'richart', wallet_id: null, benefit_id: null })
  })
  it('handles merchants without the new field', () => {
    expect(merchantDefaultsFor({ default_account_id: null, default_wallet_id: null }, sets)).toEqual({
      account_id: null,
      wallet_id: null,
      benefit_id: null,
    })
  })
})

describe('benefitDraftReducer', () => {
  it('pick remembers the benefit with the account it was picked for', () => {
    expect(benefitDraftReducer(null, { type: 'pick', accountId: 'cube', benefitId: 'dining' })).toEqual({
      accountId: 'cube',
      benefitId: 'dining',
    })
  })
  it('changing card clears the pick', () => {
    const draft = { accountId: 'cube', benefitId: 'dining' }
    expect(benefitDraftReducer(draft, { type: 'account_changed', accountId: 'richart' })).toBeNull()
    expect(benefitDraftReducer(draft, { type: 'account_changed', accountId: null })).toBeNull()
  })
  it('re-selecting the same card keeps the pick', () => {
    const draft = { accountId: 'cube', benefitId: 'dining' }
    expect(benefitDraftReducer(draft, { type: 'account_changed', accountId: 'cube' })).toBe(draft)
  })
  it('reset clears', () => {
    expect(benefitDraftReducer({ accountId: 'cube', benefitId: 'dining' }, { type: 'reset' })).toBeNull()
  })
})

describe('initialBenefitDraft', () => {
  it('new transaction → untouched', () => {
    expect(initialBenefitDraft(null)).toBeNull()
  })
  it('editing → keeps the stored override (even null) so merchant defaults are not applied', () => {
    expect(initialBenefitDraft({ account_id: 'cube', benefit_id: 'dining' })).toEqual({
      accountId: 'cube',
      benefitId: 'dining',
    })
    expect(initialBenefitDraft({ account_id: 'cube' })).toEqual({ accountId: 'cube', benefitId: null })
  })
  it('new transaction with an invoice match prefill → prefilled draft for that account', () => {
    expect(initialBenefitDraft(null, { account_id: 'cube', benefit_id: 'dining' })).toEqual({
      accountId: 'cube',
      benefitId: 'dining',
      prefilled: true,
    })
  })
  it('prefill without a benefit or an account → untouched (merchant default still applies)', () => {
    expect(initialBenefitDraft(undefined, { account_id: 'cube', benefit_id: null })).toBeNull()
    expect(initialBenefitDraft(undefined, { account_id: null, benefit_id: 'dining' })).toBeNull()
    expect(initialBenefitDraft(undefined, {})).toBeNull()
  })
  it('editing ignores the prefill', () => {
    expect(
      initialBenefitDraft({ account_id: 'cube', benefit_id: null }, { account_id: 'cube', benefit_id: 'dining' }),
    ).toEqual({ accountId: 'cube', benefitId: null })
  })
})

describe('resolveTransactionBenefit with an invoice prefill', () => {
  const prefill = initialBenefitDraft(null, { account_id: 'cube', benefit_id: 'dining' })

  it('override: the prefilled benefit is the value and is sent as benefit_id', () => {
    const r = resolveTransactionBenefit({ accountId: 'cube', merchant: null, benefitSets: sets, draft: prefill })
    expect(r.value).toBe('dining')
    expect(r.payloadBenefitId).toBe('dining')
    expect(r.placeholder).toBeNull()
  })
  it('override: prefill wins over the merchant default', () => {
    const merchant = { default_account_id: 'cube', default_wallet_id: null, default_benefit_id: 'digital' }
    const r = resolveTransactionBenefit({ accountId: 'cube', merchant, benefitSets: sets, draft: prefill })
    expect(r.payloadBenefitId).toBe('dining')
  })
  it('override: a prefill no longer in the set falls back to the merchant default instead of 不指定', () => {
    const stale = initialBenefitDraft(null, { account_id: 'cube', benefit_id: 'gone' })
    const merchant = { default_account_id: 'cube', default_wallet_id: null, default_benefit_id: 'digital' }
    const r = resolveTransactionBenefit({ accountId: 'cube', merchant, benefitSets: sets, draft: stale })
    expect(r.payloadBenefitId).toBe('digital')
  })
  it('changing card drops the prefill', () => {
    const draft = benefitDraftReducer(prefill, { type: 'account_changed', accountId: 'richart' })
    expect(draft).toBeNull()
    const r = resolveTransactionBenefit({ accountId: 'richart', merchant: null, benefitSets: sets, draft })
    expect(r.payloadBenefitId).toBeNull()
  })
  it('user pick replaces the prefill, including an explicit 不指定', () => {
    const draft = benefitDraftReducer(prefill, { type: 'pick', accountId: 'cube', benefitId: null })
    const r = resolveTransactionBenefit({ accountId: 'cube', merchant: null, benefitSets: sets, draft })
    expect(r.payloadBenefitId).toBeNull()
  })
  it('month: a prefill never turns into a month benefit change', () => {
    const monthPrefill = initialBenefitDraft(null, { account_id: 'unicard', benefit_id: 'up' })
    const r = resolveTransactionBenefit({
      accountId: 'unicard',
      merchant: null,
      benefitSets: sets,
      draft: monthPrefill,
      monthBenefitId: 'any',
    })
    expect(r.value).toBe('any')
    expect(r.monthChange).toBeNull()
    expect(r.payloadBenefitId).toBeUndefined()
  })
})

describe('resolveTransactionBenefit', () => {
  const dintaifung = { default_account_id: 'cube', default_wallet_id: null, default_benefit_id: 'dining' }

  it('none mode: no field, clears benefit_id on save', () => {
    const r = resolveTransactionBenefit({ accountId: 'pi', merchant: dintaifung, benefitSets: sets, draft: null })
    expect(r).toMatchObject({ mode: 'none', set: null, value: null, placeholder: null, monthChange: null })
    expect(r.payloadBenefitId).toBeNull()
  })

  it('override: merchant default benefit is filled in when its account is picked', () => {
    const r = resolveTransactionBenefit({ accountId: 'cube', merchant: dintaifung, benefitSets: sets, draft: null })
    expect(r).toMatchObject({ mode: 'override', set: cube, value: 'dining', payloadBenefitId: 'dining' })
  })

  it('override: merchant default is not used for a different card', () => {
    const merchant = { ...dintaifung, default_benefit_id: 'dining' }
    const r = resolveTransactionBenefit({ accountId: 'richart', merchant, benefitSets: sets, draft: null })
    expect(r.value).toBeNull()
  })

  it('override: merchant default benefit that is no longer valid is not filled', () => {
    const merchant = { ...dintaifung, default_benefit_id: 'gone' }
    const r = resolveTransactionBenefit({ accountId: 'cube', merchant, benefitSets: sets, draft: null })
    expect(r.value).toBeNull()
  })

  it('override: empty value shows 依切換紀錄 placeholder with the current benefit', () => {
    const r = resolveTransactionBenefit({ accountId: 'cube', merchant: null, benefitSets: sets, draft: null })
    expect(r).toMatchObject({ value: null, placeholder: '依切換紀錄：玩數位', payloadBenefitId: null })
  })

  it('override: placeholder can use the benefit resolved for the transaction date', () => {
    const r = resolveTransactionBenefit({
      accountId: 'cube',
      merchant: null,
      benefitSets: sets,
      draft: null,
      switchBenefitId: 'dining',
    })
    expect(r.placeholder).toBe('依切換紀錄：樂饗購')
  })

  it('override: no switch record yet → 尚未設定 placeholder', () => {
    const r = resolveTransactionBenefit({ accountId: 'richart', merchant: null, benefitSets: sets, draft: null })
    expect(r.placeholder).toBe(SWITCH_BENEFIT_NONE_PLACEHOLDER)
  })

  it('override: no switch record on the transaction date → 尚未設定 placeholder even if the set has a current benefit', () => {
    const r = resolveTransactionBenefit({
      accountId: 'cube',
      merchant: null,
      benefitSets: sets,
      draft: null,
      switchBenefitId: null,
    })
    expect(r.placeholder).toBe(SWITCH_BENEFIT_NONE_PLACEHOLDER)
  })

  it('override: a value hides the placeholder', () => {
    const r = resolveTransactionBenefit({
      accountId: 'cube',
      merchant: null,
      benefitSets: sets,
      draft: { accountId: 'cube', benefitId: 'digital' },
      switchBenefitId: null,
    })
    expect(r.placeholder).toBeNull()
  })

  it('override: month args do not lock the field', () => {
    const r = resolveTransactionBenefit({
      accountId: 'cube',
      merchant: null,
      benefitSets: sets,
      draft: null,
      month: '2027-01',
      today: new Date(2026, 11, 3),
    })
    expect(r.monthEditable).toBe(true)
  })

  it('override: user pick wins over merchant default, including an explicit empty pick', () => {
    const picked = resolveTransactionBenefit({
      accountId: 'cube',
      merchant: dintaifung,
      benefitSets: sets,
      draft: { accountId: 'cube', benefitId: 'digital' },
    })
    expect(picked.value).toBe('digital')
    const cleared = resolveTransactionBenefit({
      accountId: 'cube',
      merchant: dintaifung,
      benefitSets: sets,
      draft: { accountId: 'cube', benefitId: null },
    })
    expect(cleared.value).toBeNull()
    expect(cleared.payloadBenefitId).toBeNull()
  })

  it('override: a pick made for another card is ignored (card change clears)', () => {
    const r = resolveTransactionBenefit({
      accountId: 'richart',
      merchant: null,
      benefitSets: sets,
      draft: { accountId: 'cube', benefitId: 'dining' },
    })
    expect(r.value).toBeNull()
  })

  it('month: value comes from the month benefit and benefit_id is never sent', () => {
    const r = resolveTransactionBenefit({
      accountId: 'unicard',
      merchant: { default_account_id: 'unicard', default_wallet_id: null, default_benefit_id: 'up' },
      benefitSets: sets,
      draft: null,
      monthBenefitId: 'any',
    })
    expect(r).toMatchObject({ mode: 'month', set: unicard, value: 'any', placeholder: null, monthChange: null })
    expect(r.payloadBenefitId).toBeUndefined()
  })

  it('month: picking a different benefit yields a month change to write after saving', () => {
    const r = resolveTransactionBenefit({
      accountId: 'unicard',
      merchant: null,
      benefitSets: sets,
      draft: { accountId: 'unicard', benefitId: 'up' },
      monthBenefitId: 'any',
    })
    expect(r.value).toBe('up')
    expect(r.monthChange).toEqual({ setId: 'uni-set', benefitId: 'up' })
    expect(r.payloadBenefitId).toBeUndefined()
  })

  it('month: picking the same benefit is not a change', () => {
    const r = resolveTransactionBenefit({
      accountId: 'unicard',
      merchant: null,
      benefitSets: sets,
      draft: { accountId: 'unicard', benefitId: 'any' },
      monthBenefitId: 'any',
    })
    expect(r.monthChange).toBeNull()
  })

  it('month: current or past month is editable', () => {
    for (const month of ['2026-12', '2026-11']) {
      const r = resolveTransactionBenefit({
        accountId: 'unicard',
        merchant: null,
        benefitSets: sets,
        draft: { accountId: 'unicard', benefitId: 'up' },
        monthBenefitId: 'any',
        month,
        today: new Date(2026, 11, 3),
      })
      expect(r.monthEditable).toBe(true)
      expect(r.monthChange).toEqual({ setId: 'uni-set', benefitId: 'up' })
    }
  })

  it('month: future month is locked — shows the resolved benefit, ignores picks, never changes', () => {
    const r = resolveTransactionBenefit({
      accountId: 'unicard',
      merchant: null,
      benefitSets: sets,
      draft: { accountId: 'unicard', benefitId: 'up' },
      monthBenefitId: 'any',
      month: '2027-01',
      today: new Date(2026, 11, 31, 23, 59),
    })
    expect(r).toMatchObject({ mode: 'month', value: 'any', monthEditable: false, monthChange: null })
    expect(r.payloadBenefitId).toBeUndefined()
  })

  it('month: without month arg stays editable (backward compatible)', () => {
    const r = resolveTransactionBenefit({
      accountId: 'unicard',
      merchant: null,
      benefitSets: sets,
      draft: null,
      monthBenefitId: 'any',
    })
    expect(r.monthEditable).toBe(true)
  })

  it('month: month benefit still loading → value null, no change', () => {
    const r = resolveTransactionBenefit({ accountId: 'unicard', merchant: null, benefitSets: sets, draft: null })
    expect(r.value).toBeNull()
    expect(r.monthChange).toBeNull()
  })
})

describe('isFutureBenefitMonth', () => {
  const today = new Date(2026, 11, 3)
  it('only months after the current local month are future', () => {
    expect(isFutureBenefitMonth('2027-01', today)).toBe(true)
    expect(isFutureBenefitMonth('2026-12', today)).toBe(false)
    expect(isFutureBenefitMonth('2026-11', today)).toBe(false)
  })
  it('uses the local month at the year boundary', () => {
    expect(isFutureBenefitMonth('2027-01', new Date(2026, 11, 31, 23, 59))).toBe(true)
    expect(isFutureBenefitMonth('2027-01', new Date(2027, 0, 1, 0, 1))).toBe(false)
  })
})

describe('switchBenefitOn', () => {
  const sw = (benefit_id: string, effective_on: string): BenefitSwitch => ({
    id: `${benefit_id}-${effective_on}`,
    benefit_set_id: 'cube-set',
    benefit_id,
    benefit_name: benefit_id,
    effective_on,
    created_by_actor: 'user',
    created_by_agent_name: null,
    created_at: '',
  })
  // 依 effective_on 新→舊（同 API）
  const switches = [sw('dining', '2026-11-15'), sw('digital', '2026-10-01')]

  it('takes the latest switch effective on or before the date', () => {
    expect(switchBenefitOn(switches, '2026-12-03')).toBe('dining')
    expect(switchBenefitOn(switches, '2026-11-15')).toBe('dining')
    expect(switchBenefitOn(switches, '2026-11-14')).toBe('digital')
    expect(switchBenefitOn(switches, '2026-10-01')).toBe('digital')
  })

  it('no switch on or before the date → null', () => {
    expect(switchBenefitOn(switches, '2026-09-30')).toBeNull()
    expect(switchBenefitOn([], '2026-12-03')).toBeNull()
  })

  it('does not rely on list order', () => {
    expect(switchBenefitOn([...switches].reverse(), '2026-12-03')).toBe('dining')
  })

  it('compares calendar days only (date or timestamp input)', () => {
    expect(switchBenefitOn(switches, '2026-11-15T00:00:00Z')).toBe('dining')
    expect(switchBenefitOn([sw('dining', '2026-11-15T00:00:00Z')], '2026-11-15')).toBe('dining')
  })

  it('switches still loading → undefined (caller falls back)', () => {
    expect(switchBenefitOn(undefined, '2026-12-03')).toBeUndefined()
  })
})

describe('resolveMerchantDefaultBenefit', () => {
  it('keeps a valid default benefit and offers the field', () => {
    expect(resolveMerchantDefaultBenefit('cube', 'dining', sets)).toEqual({
      showField: true,
      set: cube,
      value: 'dining',
    })
  })
  it('changing to an account in another set clears it', () => {
    expect(resolveMerchantDefaultBenefit('richart', 'dining', sets)).toEqual({
      showField: true,
      set: richart,
      value: null,
    })
  })
  it('account without a set hides the field and clears', () => {
    expect(resolveMerchantDefaultBenefit('pi', 'dining', sets)).toEqual({ showField: false, set: null, value: null })
  })
  it('month_end card hides the field and clears', () => {
    expect(resolveMerchantDefaultBenefit('unicard', 'up', sets)).toEqual({ showField: false, set: null, value: null })
  })
  it('no default account hides the field', () => {
    expect(resolveMerchantDefaultBenefit(null, 'dining', sets)).toEqual({ showField: false, set: null, value: null })
  })
})

describe('benefitMonthOf', () => {
  it('takes YYYY-MM from occurred_at', () => {
    expect(benefitMonthOf('2026-12-03')).toBe('2026-12')
    expect(benefitMonthOf('2026-10-15T08:00:00+08:00')).toBe('2026-10')
  })
})

describe('copy', () => {
  it('future-month note', () => {
    expect(FUTURE_MONTH_BENEFIT_NOTE).toBe('未來月份的權益到時再設定')
  })

  it('placeholder', () => {
    expect(formatSwitchBenefitPlaceholder('玩數位')).toBe('依切換紀錄：玩數位')
  })

  it('transaction detail benefit with source', () => {
    const b = { id: 'x', name: '樂饗購', benefit_set_id: 's' }
    expect(formatTransactionBenefit({ ...b, source: 'manual' })).toBe('樂饗購（手動指定）')
    expect(formatTransactionBenefit({ ...b, name: '玩數位', source: 'switch' })).toBe('玩數位（依切換紀錄）')
    expect(formatTransactionBenefit({ ...b, name: '任意選', source: 'month' })).toBe('任意選（當月權益）')
    expect(formatTransactionBenefit(null)).toBeNull()
    expect(formatTransactionBenefit(undefined)).toBeNull()
  })

  it('month benefit confirm spills over to later months', () => {
    expect(
      formatMonthBenefitConfirm({ month: '2026-10', cardName: 'Unicard', benefitName: '簡單選', transactionCount: 3, spillsOver: true }),
    ).toBe('這會把 10 月整月的 Unicard 權益改成 簡單選，影響當月 3 筆交易。之前沒有切換紀錄，11 月起到下一筆切換紀錄前也會套用 簡單選')
    expect(
      formatMonthBenefitConfirm({ month: '2025-12', cardName: 'Unicard', benefitName: '簡單選', transactionCount: 0, spillsOver: true }),
    ).toContain('1 月起')
  })

  it('monthBenefitSpillsOver only for past months without a benefit', () => {
    const today = new Date(2026, 11, 3)
    expect(monthBenefitSpillsOver('2026-10', null, today)).toBe(true)
    expect(monthBenefitSpillsOver('2026-10', 'b1', today)).toBe(false)
    expect(monthBenefitSpillsOver('2026-12', null, today)).toBe(false)
    expect(monthBenefitSpillsOver('2027-01', null, today)).toBe(false)
  })

  it('month benefit confirm', () => {
    expect(
      formatMonthBenefitConfirm({ month: '2026-12', cardName: 'Unicard', benefitName: 'UP 選', transactionCount: 14 }),
    ).toBe('這會把 12 月整月的 Unicard 權益改成 UP 選，影響當月 14 筆交易')
    expect(
      formatMonthBenefitConfirm({ month: '2026-01', cardName: 'Unicard', benefitName: '簡單選', transactionCount: 0 }),
    ).toBe('這會把 1 月整月的 Unicard 權益改成 簡單選，影響當月 0 筆交易')
  })

  it('second-call failure message', () => {
    expect(MONTH_BENEFIT_SAVE_FAILED).toBe('交易已存，當月權益未更新')
  })

  it('benefit set clear preview', () => {
    expect(formatBenefitClearPreview({ transactions: 5, merchants: 2 })).toBe(
      '將清除 5 筆交易的指定權益、2 個商家的預設權益',
    )
    expect(formatBenefitClearPreview({ transactions: 5, merchants: 0 })).toBe('將清除 5 筆交易的指定權益')
    expect(formatBenefitClearPreview({ transactions: 0, merchants: 2 })).toBe('將清除 2 個商家的預設權益')
    expect(formatBenefitClearPreview({ transactions: 0, merchants: 0 })).toBeNull()
    expect(formatBenefitClearPreview(null)).toBeNull()
  })

  it('delete blocked by transactions', () => {
    expect(formatBenefitInUseByTransactions(3)).toBe('有 3 筆交易指定了這個權益')
  })
})

describe('getConflictTransactionCount', () => {
  it('reads transaction_count from a 409 (data or body)', () => {
    expect(getConflictTransactionCount(new ApiError(409, 'x', { transaction_count: 3 }))).toBe(3)
    expect(getConflictTransactionCount(new ApiError(409, 'x', null, { transaction_count: 2, plan_ids: [] }))).toBe(2)
  })
  it('0, missing, other codes or non-ApiError → 0', () => {
    expect(getConflictTransactionCount(new ApiError(409, 'x', { plan_ids: ['p'] }))).toBe(0)
    expect(getConflictTransactionCount(new ApiError(400, 'x', { transaction_count: 3 }))).toBe(0)
    expect(getConflictTransactionCount(new Error('x'))).toBe(0)
  })
})

describe('merchantBenefitGroupHint', () => {
  const plan = (over: Partial<RewardPlan>): RewardPlan => ({
    id: 'p', user_id: 'u', name: 'P', rate: 0.027, cap_amount: null, unit_label: 'points', currency: 'TWD',
    period_type: 'billing_cycle', starts_on: null, ends_on: '2026-12-31', location_type: 'any', countries: [],
    min_single_amount: null, inclusion_mode: 'auto', note: '', account_ids: ['cube'], merchant_ids: [],
    excluded_merchant_ids: [], wallet_ids: [], excluded_wallet_ids: [], benefit_id: 'dining', day_condition: 'any',
    merchant_group_ids: [], excluded_merchant_group_ids: [], holiday_calendar_missing: false,
    created_at: '', updated_at: '',
    ...over,
  } as RewardPlan)
  const group = (id: string, name: string): MerchantGroup =>
    ({ id, name, merchant_ids: [], plan_ids: [], created_at: '', updated_at: '' })
  const groups = [group('g-dining', 'CUBE 樂饗購'), group('g-digital', 'CUBE 玩數位'), group('g-pxmart', '全聯')]
  const today = new Date(2026, 11, 4)
  const base = {
    defaultAccountId: 'cube',
    defaultBenefitId: 'dining',
    groupIds: [] as string[],
    benefitSet: cube,
    plans: [plan({ merchant_group_ids: ['g-dining'] })],
    groups,
    today,
  }

  it('merchant outside the benefit groups → hint with the group to add', () => {
    const hint = merchantBenefitGroupHint(base)
    expect(hint).toEqual({ benefitName: '樂饗購', suggestedGroups: [groups[0]] })
    expect(formatMerchantBenefitGroupHint(hint!)).toBe('這家不在「樂饗購」方案指定的通路，刷這家不會算加碼。')
  })
  it('merchant already in a designated group → no hint', () => {
    expect(merchantBenefitGroupHint({ ...base, groupIds: ['g-dining'] })).toBeNull()
  })
  it('plan designates the merchant directly (editing) → no hint', () => {
    expect(merchantBenefitGroupHint({ ...base, merchantId: 'm1', plans: [plan({ merchant_ids: ['m1'] })] })).toBeNull()
  })
  it('designated but excluded by the same plan → still hints', () => {
    const plans = [plan({ merchant_group_ids: ['g-dining'], excluded_merchant_group_ids: ['g-pxmart'] })]
    expect(merchantBenefitGroupHint({ ...base, plans, groupIds: ['g-dining', 'g-pxmart'] })).toEqual({
      benefitName: '樂饗購', suggestedGroups: [],
    })
  })
  it('benefit plans without merchant designation (e.g. 固定回饋) → no hint', () => {
    expect(merchantBenefitGroupHint({ ...base, plans: [plan({ location_type: 'overseas' } as Partial<RewardPlan>)] })).toBeNull()
  })
  it('ignores expired plans, other benefits and other accounts', () => {
    const plans = [
      plan({ merchant_group_ids: ['g-dining'], ends_on: '2026-11-30' }),
      plan({ merchant_group_ids: ['g-digital'], benefit_id: 'digital' }),
      plan({ merchant_group_ids: ['g-dining'], account_ids: ['cube-usd'] }),
    ]
    expect(merchantBenefitGroupHint({ ...base, plans })).toBeNull()
  })
  it('collects groups from every designating plan, deduped in group-list order', () => {
    const plans = [
      plan({ merchant_group_ids: ['g-pxmart', 'g-dining'] }),
      plan({ merchant_group_ids: ['g-dining'] }),
    ]
    expect(merchantBenefitGroupHint({ ...base, plans })?.suggestedGroups.map((g) => g.id)).toEqual(['g-dining', 'g-pxmart'])
  })
  it('no benefit / data not loaded → null', () => {
    expect(merchantBenefitGroupHint({ ...base, defaultBenefitId: null })).toBeNull()
    expect(merchantBenefitGroupHint({ ...base, plans: undefined })).toBeNull()
    expect(merchantBenefitGroupHint({ ...base, groups: undefined })).toBeNull()
  })
})
