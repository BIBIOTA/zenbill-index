import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getApiClient } from '../api/client.ts'
import type {
  ApiResponse,
  BenefitSet,
  BenefitSetInput,
  BenefitSwitch,
  BenefitSwitchInput,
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
}

/**
 * `PUT` 整組（帳戶、權益清單一併取代；缺少的既有權益視為刪除）。
 * 刪掉仍有方案掛著的權益、或移除仍被方案使用的帳戶 → 409，用 `getConflictPlanIds(err)` 取方案。
 */
export function useUpdateBenefitSet() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: UpdateBenefitSetVariables) =>
      api.put<ApiResponse<BenefitSet>>(`/reward-benefit-sets/${id}`, input).then((r) => r.data),
    onSuccess: () => rewardInvalidators.benefitSets(qc),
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
