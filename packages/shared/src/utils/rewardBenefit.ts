/**
 * 權益組、切換紀錄、通路群組、日期條件的顯示文字（App 與 Web 共用）。
 * 詞彙見 `CONTEXT.md`「權益組」「權益」「判定方式」「切換紀錄」「通路群組」「日期條件」。
 */
import { ApiError } from '../api/client.ts'
import type {
  BenefitResolution,
  BenefitSet,
  BenefitSwitch,
  RecommendationBenefit,
  RecommendationBenefitAlternative,
  RewardDayCondition,
  RewardPlan,
  RewardProgress,
} from '../types/index.ts'
import { formatRewardMoney } from './rewardProgress.ts'
import { formatRewardRate } from './rewardSummary.ts'

export const BENEFIT_CURRENT_LABEL = '目前權益'
/** 帳戶頁、刷卡建議：還沒有任何切換紀錄（屬於權益的方案一律不計入）。 */
export const BENEFIT_NOT_SET_NOTE = '尚未設定目前權益'
/** 回饋進度裡收合非目前權益方案的區塊標題。 */
export const BENEFIT_OTHER_SECTION_LABEL = '其他權益'
/** 判定方式為「依月底」的卡：切換會改變整個自然月的歸屬。 */
export const BENEFIT_MONTH_END_NOTE = '切換會影響整個月'
/** 方案有日期條件但今年行事曆未匯入（暫以週末判斷）。 */
export const HOLIDAY_CALENDAR_MISSING_NOTE = '假日資料未匯入'

export const DAY_CONDITION_LABELS: Readonly<Record<RewardDayCondition, string>> = {
  any: '不限',
  weekday: '平日',
  holiday: '假日',
}

export const BENEFIT_RESOLUTION_LABELS: Readonly<Record<BenefitResolution, string>> = {
  transaction_date: '依消費當天',
  month_end: '依月底',
}

/** 「不限」「平日」「假日」。 */
export function formatDayCondition(condition: RewardDayCondition): string {
  return DAY_CONDITION_LABELS[condition] ?? DAY_CONDITION_LABELS.any
}

/** 「依消費當天」「依月底」。 */
export function formatBenefitResolution(resolution: BenefitResolution): string {
  return BENEFIT_RESOLUTION_LABELS[resolution] ?? BENEFIT_RESOLUTION_LABELS.transaction_date
}

/**
 * 刷卡建議列的權益文字：
 * 需切換 →「切到樂饗購（目前：玩數位）」、尚無目前權益 →「切到樂饗購（尚未設定目前權益）」、
 * 已是最佳 →「樂饗購（目前權益）」；卡沒有權益組 → null。
 */
export function formatComboBenefit(benefit: RecommendationBenefit | null | undefined): string | null {
  if (!benefit) return null
  if (!benefit.needs_switch) return `${benefit.best_benefit_name}（${BENEFIT_CURRENT_LABEL}）`
  const current = benefit.current_benefit_name
    ? `目前：${benefit.current_benefit_name}`
    : BENEFIT_NOT_SET_NOTE
  return `切到${benefit.best_benefit_name}（${current}）`
}

/** 依月底判定的卡加註「切換會影響整個月」，其他回傳 null。 */
export function benefitResolutionNote(
  source: BenefitResolution | Pick<RecommendationBenefit, 'resolution'> | null | undefined,
): string | null {
  const resolution = typeof source === 'string' ? source : source?.resolution
  return resolution === 'month_end' ? BENEFIT_MONTH_END_NOTE : null
}

/** 方案帶 `holiday_calendar_missing` 時回傳「假日資料未匯入」。 */
export function holidayCalendarNote(plan: Partial<Pick<RewardPlan, 'holiday_calendar_missing'>>): string | null {
  return plan.holiday_calendar_missing ? HOLIDAY_CALENDAR_MISSING_NOTE : null
}

/** 切換紀錄的記錄者：使用者本人不顯示（null）；agent →「水豚君記錄」。 */
export function formatBenefitSwitchRecorder(sw: Pick<BenefitSwitch, 'created_by_actor' | 'created_by_agent_name'>): string | null {
  if (sw.created_by_actor !== 'agent') return null
  const name = sw.created_by_agent_name?.trim()
  return name ? `${name}記錄` : 'agent 記錄'
}

/** 權益組目前權益的名稱；沒有目前權益時 null（UI 顯示 `BENEFIT_NOT_SET_NOTE`）。 */
export function currentBenefitName(set: BenefitSet | null | undefined): string | null {
  if (!set?.current_benefit_id) return null
  return set.benefits.find((b) => b.id === set.current_benefit_id)?.name ?? null
}

/**
 * 帳戶頁回饋進度分組：不分權益（`benefit_active_today` null）與目前權益（true）照常顯示；
 * 其他權益（false）收進「其他權益」灰色區塊。保留原順序。
 */
export function splitProgressByBenefit<T extends Pick<RewardProgress, 'benefit_active_today'>>(
  list: T[],
): { active: T[]; other: T[] } {
  return {
    active: list.filter((p) => p.benefit_active_today !== false),
    other: list.filter((p) => p.benefit_active_today === false),
  }
}

/** 權益比較列：有金額「NT$30・3.0%」，沒金額「3.0%」。 */
export function formatBenefitAlternativeReward(
  alt: RecommendationBenefitAlternative,
  currency: string | null,
): string {
  const rate = formatRewardRate(alt.reward_rate)
  if (alt.reward_amount == null || !currency) return rate
  return `${formatRewardMoney(alt.reward_amount, currency)}・${rate}`
}

/**
 * 409 錯誤裡的 `plan_ids`（刪除被使用的通路群組、權益，或從權益組移除仍被方案使用的帳戶）。
 * 其他錯誤、或 409 沒有帶 `plan_ids`（例如名稱重複）時回傳空陣列。
 */
export function getConflictPlanIds(err: unknown): string[] {
  if (!(err instanceof ApiError) || err.code !== 409) return []
  const fromData = (err.data as { plan_ids?: unknown } | null | undefined)?.plan_ids
  const fromBody = (err.body as { plan_ids?: unknown } | null | undefined)?.plan_ids
  const ids = Array.isArray(fromData) ? fromData : Array.isArray(fromBody) ? fromBody : []
  return ids.filter((id): id is string => typeof id === 'string')
}
