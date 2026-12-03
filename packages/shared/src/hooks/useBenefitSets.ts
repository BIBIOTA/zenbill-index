import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getApiClient } from '../api/client.ts'
import type {
  ApiResponse,
  BenefitSet,
  BenefitSetInput,
  BenefitSetUpdateResult,
  BenefitSetDryRunResult,
  BenefitSwitch,
  BenefitSwitchInput,
  MonthBenefit,
  MonthBenefitInput,
} from '../types/index.ts'
import { benefitSetKeys, rewardInvalidators } from './useRewardPlans.ts'

/** 使用者的權益組，依建立時間舊→新。 */
export function useBenefitSets() {
  const api = getApiClient()
  return useQuery({
    queryKey: benefitSetKeys.list,
    queryFn: () => api.get<ApiResponse<BenefitSet[]>>('/reward-benefit-sets'),
    select: (res) => res.data,
  })
}

/** 單一權益組；`setId` 為空時不發 request。 */
export function useBenefitSet(setId: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: benefitSetKeys.detail(setId ?? ''),
    queryFn: () => api.get<ApiResponse<BenefitSet>>(`/reward-benefit-sets/${setId}`),
    enabled: !!setId,
    select: (res) => res.data,
  })
}

/** 帳戶所屬的權益組（含目前權益）；帳戶不在任何權益組時 data 為 `null`（只顯示「建立權益」入口）。 */
export function useAccountBenefitSet(accountId: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: benefitSetKeys.account(accountId ?? ''),
    queryFn: () => api.get<ApiResponse<BenefitSet | null>>(`/accounts/${accountId}/benefit-set`),
    enabled: !!accountId,
    select: (res): BenefitSet | null => res.data ?? null,
  })
}

export function useCreateBenefitSet() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: BenefitSetInput) =>
      api.post<ApiResponse<BenefitSet>>('/reward-benefit-sets', input).then((r) => r.data),
    onSuccess: () => rewardInvalidators.benefitSets(qc),
  })
}

export interface UpdateBenefitSetVariables {
  id: string
  input: BenefitSetInput
  /**
   * 只預覽、不寫入（`?dry_run=true`）：回應只有 `{ cleared }`（存檔會清除的筆數），
   * 用 `formatBenefitClearPreview` 顯示。400／404／409 照常回。
   */
  dryRun?: boolean
}

/**
 * `PUT` 整組（帳戶、權益清單一併取代；缺少的既有權益視為刪除）。
 * 刪掉仍有方案掛著的權益、或移除仍被方案使用的帳戶 → 409，用 `getConflictPlanIds(err)` 取方案；
 * 刪掉有交易指定的權益 → 409，用 `getConflictTransactionCount(err)` 取筆數。
 * 改判定方式或移出帳戶會清空指定權益、商家預設權益，回應帶 `cleared`。
 */
export function useUpdateBenefitSet() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input, dryRun }: UpdateBenefitSetVariables) =>
      api
        .put<ApiResponse<BenefitSetUpdateResult | BenefitSetDryRunResult>>(
          `/reward-benefit-sets/${id}${dryRun ? '?dry_run=true' : ''}`,
          input,
        )
        .then((r) => r.data),
    onSuccess: (_res, vars) => {
      if (!vars.dryRun) rewardInvalidators.benefitSetUpdated(qc)
    },
  })
}

/** 刪除權益組；底下還有權益 → 409（先用 PUT 清空權益）。 */
export function useDeleteBenefitSet() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete<ApiResponse<null>>(`/reward-benefit-sets/${id}`),
    onSuccess: () => rewardInvalidators.benefitSets(qc),
  })
}

/** 權益組的切換紀錄，依生效日新→舊。 */
export function useBenefitSwitches(setId: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: benefitSetKeys.switches(setId ?? ''),
    queryFn: () => api.get<ApiResponse<BenefitSwitch[]>>(`/reward-benefit-sets/${setId}/switches`),
    enabled: !!setId,
    select: (res) => res.data,
  })
}

export interface CreateBenefitSwitchVariables extends BenefitSwitchInput {
  setId: string
}

/** 記一筆切換（生效日預設今天，可補記過去日期）；同組同日已有紀錄 → 409，要先刪掉那筆。 */
export function useCreateBenefitSwitch() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ setId, ...input }: CreateBenefitSwitchVariables) =>
      api
        .post<ApiResponse<BenefitSwitch>>(`/reward-benefit-sets/${setId}/switches`, input)
        .then((r) => r.data),
    onSuccess: () => rewardInvalidators.benefitSwitches(qc),
  })
}

export interface DeleteBenefitSwitchVariables {
  setId: string
  switchId: string
}

export function useDeleteBenefitSwitch() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ setId, switchId }: DeleteBenefitSwitchVariables) =>
      api.delete<ApiResponse<null>>(`/reward-benefit-sets/${setId}/switches/${switchId}`),
    onSuccess: () => rewardInvalidators.benefitSwitches(qc),
  })
}

/** 當月權益端點；有 `month` 時帶 query（GET）。 */
export function monthBenefitPath(setId: string, month?: string): string {
  const base = `/reward-benefit-sets/${setId}/month-benefit`
  return month ? `${base}?month=${encodeURIComponent(month)}` : base
}

/**
 * 依月底權益組在某個月（`YYYY-MM`，用 `benefitMonthOf(occurred_at)`）的當月權益與該月筆數。
 * `setId` 或 `month` 為空時不發 request。
 */
export function useMonthBenefit(setId: string | null | undefined, month: string | null | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: benefitSetKeys.monthBenefit(setId ?? '', month ?? ''),
    queryFn: () => api.get<ApiResponse<MonthBenefit>>(monthBenefitPath(setId!, month!)),
    enabled: !!setId && !!month,
    select: (res) => res.data,
  })
}

export interface SetMonthBenefitVariables extends MonthBenefitInput {
  setId: string
}

/**
 * 改依月底卡某個月的當月權益（寫切換紀錄，整月交易一起變）。記帳表單先存交易再呼叫這個；
 * 失敗時提示 `MONTH_BENEFIT_SAVE_FAILED` 並可重試。組不是依月底、或未來月份 → 400。
 */
export function useSetMonthBenefit() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ setId, ...input }: SetMonthBenefitVariables) =>
      api.put<ApiResponse<MonthBenefit>>(monthBenefitPath(setId), input).then((r) => r.data),
    onSuccess: () => rewardInvalidators.monthBenefit(qc),
  })
}
