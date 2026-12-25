import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getApiClient } from '../api/client.ts'
import type { ApiResponse, MerchantGroup, MerchantGroupInput } from '../types/index.ts'
import { merchantGroupKeys, rewardInvalidators } from './useRewardPlans.ts'

/** 使用者的通路群組，依名稱排序。 */
export function useMerchantGroups() {
  const api = getApiClient()
  return useQuery({
    queryKey: merchantGroupKeys.list,
    queryFn: () => api.get<ApiResponse<MerchantGroup[]>>('/merchant-groups'),
    select: (res) => res.data,
  })
}

/** 單一通路群組；`groupId` 為空時不發 request。 */
export function useMerchantGroup(groupId: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: merchantGroupKeys.detail(groupId ?? ''),
    queryFn: () => api.get<ApiResponse<MerchantGroup>>(`/merchant-groups/${groupId}`),
    enabled: !!groupId,
    select: (res) => res.data,
  })
}

/** 新增；名稱重複 → 409（`ApiError`）。 */
export function useCreateMerchantGroup() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: MerchantGroupInput) =>
      api.post<ApiResponse<MerchantGroup>>('/merchant-groups', input).then((r) => r.data),
    onSuccess: () => rewardInvalidators.merchantGroups(qc),
  })
}

export interface UpdateMerchantGroupVariables {
  id: string
  input: MerchantGroupInput
}

/** 改名、整筆取代成員、改收款支付或不收的卡；用到它的方案（含已算過的進度、刷卡建議）立即跟著變。 */
export function useUpdateMerchantGroup() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: UpdateMerchantGroupVariables) =>
      api.put<ApiResponse<MerchantGroup>>(`/merchant-groups/${id}`, input).then((r) => r.data),
    onSuccess: () => rewardInvalidators.merchantGroups(qc),
  })
}

/** 刪除；被方案（指定或排除）使用 → 409，用 `getConflictPlanIds(err)` 取方案。 */
export function useDeleteMerchantGroup() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete<ApiResponse<null>>(`/merchant-groups/${id}`),
    onSuccess: () => rewardInvalidators.merchantGroups(qc),
  })
}
