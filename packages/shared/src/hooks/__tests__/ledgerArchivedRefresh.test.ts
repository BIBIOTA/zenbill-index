import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, type MutationObserverOptions } from '@tanstack/react-query'
import * as shared from '../../index'

let qc: QueryClient

// 這個 package 沒有可用的 React renderer，所以直接用 react-query 的核心執行 hook 給的選項。
vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQueryClient: () => qc,
    useMutation: (options: MutationObserverOptions) => {
      const observer = new actual.MutationObserver(qc, options)
      return { mutateAsync: (input: unknown) => observer.mutate(input as never) }
    },
  }
})

const archivedError = new shared.ApiError(409, '這本帳本已封存，無法儲存。', undefined, { error: 'ledger_archived' })

describe('a write refused because the ledger is archived', () => {
  beforeEach(() => {
    qc = new QueryClient()
    qc.setQueryData(['shared-ledgers'], [])
    qc.setQueryData(['shared-ledgers', 'L1'], {})
    const refuse = async () => { throw archivedError }
    shared.setApiClient({ post: refuse, put: refuse, patch: refuse, delete: refuse } as unknown as shared.ApiClient)
  })

  it.each([
    ['useDeleteSharedLedger', () => shared.useDeleteSharedLedger()],
    ['useUpdateSharedLedger', () => shared.useUpdateSharedLedger('L1')],
    ['useUpdateAliases', () => shared.useUpdateAliases('L1')],
    ['useAcceptInvite', () => shared.useAcceptInvite()],
    ['useRegenerateInvite', () => shared.useRegenerateInvite()],
    ['useCreateSharedExpense', () => shared.useCreateSharedExpense('L1')],
    ['useUpdateSharedExpense', () => shared.useUpdateSharedExpense('L1')],
    ['useUpdateSharedExpenseAttachments', () => shared.useUpdateSharedExpenseAttachments('L1')],
    ['useDeleteSharedExpense', () => shared.useDeleteSharedExpense('L1')],
    ['useUploadSharedImage', () => shared.useUploadSharedImage('L1')],
    ['useSyncSheet', () => shared.useSyncSheet('L1')],
    ['useDeleteTransaction', () => shared.useDeleteTransaction()],
  ])('%s passes the error on and re-reads the ledger', async (_name, hook) => {
    await expect(hook().mutateAsync({} as never)).rejects.toBe(archivedError)
    expect(qc.getQueryState(['shared-ledgers'])?.isInvalidated).toBe(true)
    expect(qc.getQueryState(['shared-ledgers', 'L1'])?.isInvalidated).toBe(true)
  })
})
