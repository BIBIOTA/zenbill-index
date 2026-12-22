import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type UseMutationOptions,
} from '@tanstack/react-query'
import { isLedgerArchivedError } from '../utils/sharedLedgerArchive.ts'

/**
 * 寫入被「帳本已封存」擋下（通常是對方剛封存）時，重新讀取帳本列表與單一帳本，
 * 讓開著的畫面切成唯讀。支出、摘要等不受封存影響，不重抓。回傳是否為這種錯誤。
 *
 * shared 的寫入 hook 都已處理；只有不經 hook 直接呼叫 API（例如 `uploadSharedImage`）時才需要自己呼叫。
 */
export function refreshIfLedgerArchived(qc: QueryClient, error: unknown): boolean {
  if (!isLedgerArchivedError(error)) return false
  void qc.invalidateQueries({
    predicate: ({ queryKey }) => queryKey[0] === 'shared-ledgers' && queryKey.length <= 2,
  })
  return true
}

/** 會被「帳本已封存」擋下的 `useMutation`。 */
export function useLedgerWriteMutation<TData, TVariables = void>(
  options: Omit<UseMutationOptions<TData, Error, TVariables>, 'onError'>,
) {
  const qc = useQueryClient()
  return useMutation<TData, Error, TVariables>({
    ...options,
    onError: (error) => {
      refreshIfLedgerArchived(qc, error)
    },
  })
}
