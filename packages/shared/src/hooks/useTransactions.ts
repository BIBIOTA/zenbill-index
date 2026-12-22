import { useQuery, useInfiniteQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { getApiClient } from '../api/client.ts'
import type {
  Transaction,
  TransactionDetail,
  PaginatedResponse,
  ApiResponse,
  CreateTransactionInput,
} from '../types/index.ts'
import { useLedgerWriteMutation } from './ledgerArchivedRefresh.ts'
import { benefitSetKeys } from './useRewardPlans.ts'

/** 交易寫入後要刷新的 query；hook 與測試共用同一份。 */
export const transactionInvalidators = {
  /**
   * 新增／修改／刪除交易：交易（含詳細）、帳戶（`['accounts']` 前綴含回饋進度、總回饋率）、
   * 當月權益的 `transaction_count`。有帶 `benefit_id`（含 null）時，權益組也一併刷新。
   */
  written: (qc: QueryClient, input: Partial<Pick<CreateTransactionInput, 'benefit_id'>> = {}) => {
    qc.invalidateQueries({ queryKey: ['transactions'] })
    qc.invalidateQueries({ queryKey: ['accounts'] })
    qc.invalidateQueries({ queryKey: benefitSetKeys.monthBenefitAll })
    if (input.benefit_id !== undefined) qc.invalidateQueries({ queryKey: benefitSetKeys.all })
  },
}

export interface TransactionFilters {
  page?: number
  page_size?: number
  type?: string
  account_id?: string
  category_id?: string
  search?: string
  start_date?: string
  end_date?: string
  prev_start_date?: string
  prev_end_date?: string
}

export function useTransactions(filters: TransactionFilters = {}) {
  const api = getApiClient()
  const params = new URLSearchParams()
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== '') params.set(k, String(v))
  })
  const qs = params.toString()

  return useQuery({
    queryKey: ['transactions', filters],
    queryFn: () =>
      api.get<PaginatedResponse<Transaction>>(`/transactions${qs ? `?${qs}` : ''}`),
  })
}

export function useTransaction(id: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: ['transactions', id],
    queryFn: () => api.get<ApiResponse<TransactionDetail>>(`/transactions/${id}`),
    enabled: !!id,
    select: (res) => res.data,
  })
}

export function useCreateTransaction() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateTransactionInput) =>
      api.post<ApiResponse<Transaction>>('/transactions', input),
    onSuccess: (_res, input) => {
      transactionInvalidators.written(qc, input)
      qc.invalidateQueries({ queryKey: ['invoices'] })
    },
  })
}

export function useUpdateTransaction() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: Partial<CreateTransactionInput> & { id: string }) =>
      api.put<ApiResponse<Transaction>>(`/transactions/${id}`, input),
    onSuccess: (_res, input) => transactionInvalidators.written(qc, input),
  })
}

/**
 * 連動到已封存帳本的交易不能刪，後端回 409 `ledger_archived`，原因在 `error.message`。
 */
export function useDeleteTransaction() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: (id: string) => api.delete<ApiResponse<null>>(`/transactions/${id}`),
    onSuccess: () => {
      transactionInvalidators.written(qc)
      // Deleting a transaction that belongs to a shared expense deletes the
      // shared expense too.
      qc.invalidateQueries({ queryKey: ['shared-ledgers'] })
    },
  })
}

export function useBatchDeferTransactions() {
  const api = getApiClient()
  const qc = useQueryClient()

  return useMutation({
    mutationFn: async ({ transactionIds, deferred }: { transactionIds: string[]; deferred: boolean }) => {
      return api.patch<ApiResponse<{ updated_count: number }>>('/transactions/batch-defer', {
        transaction_ids: transactionIds,
        deferred,
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}

export function useInfiniteTransactions(filters: Omit<TransactionFilters, 'page'> = {}) {
  const api = getApiClient()

  return useInfiniteQuery({
    queryKey: ['transactions', 'infinite', filters],
    queryFn: ({ pageParam = 1 }) => {
      const params = new URLSearchParams()
      Object.entries({ ...filters, page: pageParam, page_size: filters.page_size ?? 20 }).forEach(
        ([k, v]) => {
          if (v !== undefined && v !== '') params.set(k, String(v))
        }
      )
      const qs = params.toString()
      return api.get<PaginatedResponse<Transaction>>(`/transactions${qs ? `?${qs}` : ''}`)
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      const { page, total_pages } = lastPage.pagination
      return page < total_pages ? page + 1 : undefined
    },
  })
}
