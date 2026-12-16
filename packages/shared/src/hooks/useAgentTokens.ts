import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { getApiClient } from '../api/client.ts'
import type { AgentToken, ApiResponse } from '../types/index.ts'

/** 設定 › 已授權的 agent（`GET /agent-tokens`）。 */
export const agentTokenKeys = {
  all: ['agent-tokens'] as const,
}

/** 寫入後要刷新的 query；hook 與測試共用同一份，避免 key 漂移。 */
export const agentTokenInvalidators = {
  /** 撤銷：DELETE 回應的 `client_name` 是 null，清單要重抓才有完整的列。 */
  revoked: (qc: QueryClient) => qc.invalidateQueries({ queryKey: agentTokenKeys.all }),
}

/** 已授權的 agent：新建立的在前，含 30 天內撤銷的；`data` 不是陣列時回空清單。顯示前用 `sortAgentTokens`。 */
export async function listAgentTokens(): Promise<AgentToken[]> {
  const res = await getApiClient().get<ApiResponse<AgentToken[] | null>>('/agent-tokens')
  return Array.isArray(res?.data) ? res.data : []
}

/**
 * 撤銷（冪等；不認得或別人的 id 回 404 `ApiError`）。
 * 回傳的列 `client_name` 一律 null，要顯示請重抓清單（`useRevokeAgentToken` 會自動刷新）。
 */
export async function revokeAgentToken(id: string): Promise<AgentToken> {
  const res = await getApiClient().delete<ApiResponse<AgentToken>>(`/agent-tokens/${encodeURIComponent(id)}`)
  return res?.data
}

export function useAgentTokens() {
  return useQuery({
    queryKey: agentTokenKeys.all,
    queryFn: listAgentTokens,
  })
}

/** `mutate(id)`；成功後刷新清單。 */
export function useRevokeAgentToken() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => revokeAgentToken(id),
    onSuccess: () => agentTokenInvalidators.revoked(qc),
  })
}
