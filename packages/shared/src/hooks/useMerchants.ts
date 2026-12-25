import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { getApiClient } from '../api/client.ts'
import type { Merchant, ApiResponse, CreateMerchantInput } from '../types/index.ts'
import { rewardInvalidators } from './useRewardPlans.ts'

/** 商家寫入後要刷新的 query；hook 與測試共用同一份。 */
export const merchantInvalidators = {
  /**
   * 新增：有帶群組時，那些群組的方案立刻涵蓋它 → 重算；有帶收款支付或不收的卡時，
   * 刷卡建議要隱藏刷不了的組合 → 重算。
   */
  created: (
    qc: QueryClient,
    input: Pick<CreateMerchantInput, 'group_ids' | 'accepted_wallet_ids' | 'card_exclusions'>,
  ) => {
    if (input.group_ids?.length) {
      rewardInvalidators.merchantGroups(qc)
      return
    }
    qc.invalidateQueries({ queryKey: ['merchants'] })
    if (input.accepted_wallet_ids !== undefined || input.card_exclusions !== undefined) {
      rewardInvalidators.progress(qc)
    }
  },
  /**
   * 修改：default_country 影響消費國家推導、`accepted_wallet_ids`／`card_exclusions` 影響刷卡建議
   * 列出哪些組合 → 進度；有帶 `group_ids`（整筆取代群組）時群組成員與方案涵蓋範圍也變。
   */
  updated: (
    qc: QueryClient,
    input: Partial<Pick<CreateMerchantInput, 'group_ids' | 'accepted_wallet_ids' | 'card_exclusions'>>,
  ) => {
    if (input.group_ids !== undefined) {
      rewardInvalidators.merchantGroups(qc)
      return
    }
    qc.invalidateQueries({ queryKey: ['merchants'] })
    rewardInvalidators.progress(qc)
  },
  /** 刪除：CASCADE 移除方案的指定／排除商家名單與群組成員。 */
  deleted: (qc: QueryClient) => {
    rewardInvalidators.merchantGroups(qc)
  },
}

export function useMerchants() {
  const api = getApiClient()
  return useQuery({
    queryKey: ['merchants'],
    queryFn: () => api.get<ApiResponse<Merchant[]>>('/merchants').then((r) => r.data),
  })
}

export function useCreateMerchant() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateMerchantInput) =>
      api.post<ApiResponse<Merchant>>('/merchants', input),
    onSuccess: (_res, input) => merchantInvalidators.created(qc, input),
  })
}

export function useUpdateMerchant() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: Partial<CreateMerchantInput> & { id: string }) =>
      api.put<ApiResponse<Merchant>>(`/merchants/${id}`, input),
    onSuccess: (_res, vars) => merchantInvalidators.updated(qc, vars),
  })
}

/**
 * Find duplicate merchant by name (case-insensitive, trimmed).
 * Pass excludeId when editing to avoid self-match.
 */
export function findDuplicateMerchant(
  merchants: Merchant[] | undefined,
  name: string,
  excludeId?: string,
): Merchant | undefined {
  const trimmed = name.trim()
  if (!trimmed || !merchants) return undefined
  return merchants.find(
    (m) => m.name.trim().toLowerCase() === trimmed.toLowerCase() && m.id !== excludeId,
  )
}

export function useDeleteMerchant() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete<ApiResponse<null>>(`/merchants/${id}`),
    onSuccess: () => merchantInvalidators.deleted(qc),
  })
}
