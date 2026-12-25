import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getApiClient } from '../api/client.ts'
import type { ApiResponse, RewardPointType, RewardPointTypeInput } from '../types/index.ts'
import { pointTypeKeys, rewardInvalidators } from './useRewardPlans.ts'

/** 使用者的點數種類（`GET /reward-point-types`）。 */
export function useRewardPointTypes() {
  const api = getApiClient()
  return useQuery({
    queryKey: pointTypeKeys.list,
    queryFn: () => api.get<ApiResponse<RewardPointType[]>>('/reward-point-types'),
    select: (res) => res.data,
  })
}

/** 新增；名稱重複 → 409（`ApiError`）。 */
export function useCreateRewardPointType() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: RewardPointTypeInput) =>
      api.post<ApiResponse<RewardPointType>>('/reward-point-types', input).then((r) => r.data),
    onSuccess: () => rewardInvalidators.pointTypes(qc),
  })
}

export interface UpdateRewardPointTypeVariables {
  id: string
  input: RewardPointTypeInput
}

/** 改名稱、每點價值或幣別；用到它的方案在刷卡建議裡立即改用新價值。 */
export function useUpdateRewardPointType() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: UpdateRewardPointTypeVariables) =>
      api.put<ApiResponse<RewardPointType>>(`/reward-point-types/${id}`, input).then((r) => r.data),
    onSuccess: () => rewardInvalidators.pointTypes(qc),
  })
}

/** 刪除；被方案使用 → 409，用 `getConflictPlanIds(err)` 取方案。 */
export function useDeleteRewardPointType() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete<ApiResponse<null>>(`/reward-point-types/${id}`),
    onSuccess: () => rewardInvalidators.pointTypes(qc),
  })
}
