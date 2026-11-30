import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/client'
import type {
  BenefitSet,
  BenefitSwitch,
  RecommendationBenefit,
  RecommendationBenefitAlternative,
  RewardProgress,
} from '../../types/index'
import {
  BENEFIT_CURRENT_LABEL,
  BENEFIT_MONTH_END_NOTE,
  BENEFIT_NOT_SET_NOTE,
  BENEFIT_OTHER_SECTION_LABEL,
  HOLIDAY_CALENDAR_MISSING_NOTE,
  benefitResolutionNote,
  currentBenefitName,
  formatBenefitAlternativeReward,
  formatBenefitResolution,
  formatBenefitSwitchRecorder,
  formatComboBenefit,
  formatDayCondition,
  getConflictPlanIds,
  holidayCalendarNote,
  splitProgressByBenefit,
} from '../rewardBenefit'

const benefit = (over: Partial<RecommendationBenefit> = {}): RecommendationBenefit => ({
  benefit_set_id: 's1', resolution: 'transaction_date',
  best_benefit_id: 'b2', best_benefit_name: '樂饗購',
  current_benefit_id: 'b1', current_benefit_name: '玩數位',
  needs_switch: true, ...over,
})

describe('formatComboBenefit', () => {
  it('null when the card has no benefit set', () => {
    expect(formatComboBenefit(null)).toBeNull()
  })
  it('切到 X（目前：Y） when a switch is needed', () => {
    expect(formatComboBenefit(benefit())).toBe('切到樂饗購（目前：玩數位）')
  })
  it('尚未設定目前權益 when there is no current benefit', () => {
    expect(formatComboBenefit(benefit({ current_benefit_id: null, current_benefit_name: null })))
      .toBe('切到樂饗購（尚未設定目前權益）')
  })
  it('名稱（目前權益） when already on the best benefit', () => {
    expect(formatComboBenefit(benefit({
      current_benefit_id: 'b2', current_benefit_name: '樂饗購', needs_switch: false,
    }))).toBe('樂饗購（目前權益）')
  })
})

describe('benefitResolutionNote', () => {
  it('month_end warns that a switch affects the whole month', () => {
    expect(benefitResolutionNote('month_end')).toBe('切換會影響整個月')
    expect(BENEFIT_MONTH_END_NOTE).toBe('切換會影響整個月')
  })
  it('transaction_date has no note', () => {
    expect(benefitResolutionNote('transaction_date')).toBeNull()
  })
  it('accepts a recommendation benefit or null', () => {
    expect(benefitResolutionNote(benefit({ resolution: 'month_end' }))).toBe('切換會影響整個月')
    expect(benefitResolutionNote(null)).toBeNull()
  })
})

describe('labels', () => {
  it('constant copy', () => {
    expect(BENEFIT_CURRENT_LABEL).toBe('目前權益')
    expect(BENEFIT_NOT_SET_NOTE).toBe('尚未設定目前權益')
    expect(BENEFIT_OTHER_SECTION_LABEL).toBe('其他權益')
    expect(HOLIDAY_CALENDAR_MISSING_NOTE).toBe('假日資料未匯入')
  })
  it('day condition', () => {
    expect(formatDayCondition('any')).toBe('不限')
    expect(formatDayCondition('weekday')).toBe('平日')
    expect(formatDayCondition('holiday')).toBe('假日')
  })
  it('resolution', () => {
    expect(formatBenefitResolution('transaction_date')).toBe('依消費當天')
    expect(formatBenefitResolution('month_end')).toBe('依月底')
  })
})

describe('holidayCalendarNote', () => {
  it('only when the plan flags the calendar as missing', () => {
    expect(holidayCalendarNote({ holiday_calendar_missing: true })).toBe('假日資料未匯入')
    expect(holidayCalendarNote({ holiday_calendar_missing: false })).toBeNull()
  })
  it('treats a missing field (older API) as not missing', () => {
    expect(holidayCalendarNote({})).toBeNull()
  })
})

const sw = (over: Partial<BenefitSwitch> = {}): BenefitSwitch => ({
  id: 'w1', benefit_set_id: 's1', benefit_id: 'b1', benefit_name: '玩數位', effective_on: '2026-11-30',
  created_by_actor: 'user', created_by_agent_name: null, created_at: '2026-11-30T01:00:00Z', ...over,
})

describe('formatBenefitSwitchRecorder', () => {
  it('nothing for the user themselves', () => {
    expect(formatBenefitSwitchRecorder(sw())).toBeNull()
  })
  it('{agent 名稱}記錄 for an agent', () => {
    expect(formatBenefitSwitchRecorder(sw({ created_by_actor: 'agent', created_by_agent_name: '水豚君' })))
      .toBe('水豚君記錄')
  })
  it('falls back to a generic label when the agent name is missing', () => {
    expect(formatBenefitSwitchRecorder(sw({ created_by_actor: 'agent', created_by_agent_name: null })))
      .toBe('agent 記錄')
    expect(formatBenefitSwitchRecorder(sw({ created_by_actor: 'agent', created_by_agent_name: '  ' })))
      .toBe('agent 記錄')
  })
})

const set = (over: Partial<BenefitSet> = {}): BenefitSet => ({
  id: 's1', name: 'CUBE 權益', resolution: 'transaction_date', account_ids: ['a1'],
  benefits: [{ id: 'b1', name: '玩數位', sort_order: 0 }, { id: 'b2', name: '樂饗購', sort_order: 1 }],
  current_benefit_id: 'b2', current_effective_on: '2026-11-30',
  created_at: '', updated_at: '', ...over,
})

describe('currentBenefitName', () => {
  it('looks up the current benefit', () => {
    expect(currentBenefitName(set())).toBe('樂饗購')
  })
  it('null without a current benefit or set', () => {
    expect(currentBenefitName(set({ current_benefit_id: null }))).toBeNull()
    expect(currentBenefitName(null)).toBeNull()
    expect(currentBenefitName(set({ current_benefit_id: 'gone' }))).toBeNull()
  })
})

const progress = (id: string, active: boolean | null | undefined): RewardProgress =>
  ({ plan: { id }, benefit_active_today: active }) as unknown as RewardProgress

describe('splitProgressByBenefit', () => {
  it('plans without a benefit or on the current benefit stay; others go to 其他權益, order kept', () => {
    const list = [progress('p1', null), progress('p2', false), progress('p3', true), progress('p4', false)]
    const { active, other } = splitProgressByBenefit(list)
    expect(active.map((p) => p.plan.id)).toEqual(['p1', 'p3'])
    expect(other.map((p) => p.plan.id)).toEqual(['p2', 'p4'])
  })
  it('older API without the field keeps everything active', () => {
    expect(splitProgressByBenefit([progress('p1', undefined)]).other).toEqual([])
  })
})

describe('formatBenefitAlternativeReward', () => {
  const alt = (over: Partial<RecommendationBenefitAlternative> = {}): RecommendationBenefitAlternative => ({
    benefit_id: 'b2', benefit_name: '樂饗購', reward_amount: 30, reward_rate: 0.03, ...over,
  })
  it('amount and rate with an amount', () => {
    expect(formatBenefitAlternativeReward(alt(), 'TWD')).toBe('NT$30・3.0%')
  })
  it('rate only without an amount', () => {
    expect(formatBenefitAlternativeReward(alt({ reward_amount: null }), null)).toBe('3.0%')
  })
})

describe('getConflictPlanIds', () => {
  it('reads plan_ids from a 409 envelope data', () => {
    const err = new ApiError(409, 'in use', { plan_ids: ['p1', 'p2'] })
    expect(getConflictPlanIds(err)).toEqual(['p1', 'p2'])
  })
  it('falls back to a top-level plan_ids in the body', () => {
    const err = new ApiError(409, 'in use', undefined, { error: 'in use', plan_ids: ['p3'] })
    expect(getConflictPlanIds(err)).toEqual(['p3'])
  })
  it('empty for other errors or a 409 without plan_ids (e.g. duplicate name)', () => {
    expect(getConflictPlanIds(new ApiError(400, 'bad', { plan_ids: ['p1'] }))).toEqual([])
    expect(getConflictPlanIds(new ApiError(409, 'duplicate'))).toEqual([])
    expect(getConflictPlanIds(new Error('x'))).toEqual([])
    expect(getConflictPlanIds(null)).toEqual([])
  })
})
