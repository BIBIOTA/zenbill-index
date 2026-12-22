import {
  useQuery,
  useQueries,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
  type QueryClient,
} from '@tanstack/react-query'
import { getApiClient } from '../api/client.ts'
import type {
  SharedLedger,
  SharedExpense,
  SharedLedgerSummary,
  SharedLedgerConsumption,
  InviteInfo,
  ApiResponse,
  CreateSharedLedgerInput,
  CreateSharedExpenseInput,
  UpdateSharedExpenseInput,
  UpdateSharedExpenseAttachmentsInput,
  StagedImage,
  UpdateSharedLedgerInput,
  SharedExpenseFilters,
  SharedExpenseListResponse,
  SharedExpenseFilterOptions,
} from '../types/index.ts'
import { sharedExpenseFiltersToQuery } from '../utils/sharedExpenseFilters.ts'
import type { PartnerPaymentMethodList } from '../utils/sharedLedgerDisplay.ts'
import { activeSharedLedgers, archivedSharedLedgers, isSharedLedgerArchived } from '../utils/sharedLedgerArchive.ts'
import { useLedgerWriteMutation } from './ledgerArchivedRefresh.ts'
import { fetchSharedLedgers } from './useSharedLedgerOrder.ts'

// === Ledger CRUD ===

/**
 * 全部帳本，含已封存的：未封存的在前（使用者自己的順序），已封存的在後。
 * 用 `activeSharedLedgers`／`archivedSharedLedgers` 分區；應收應付的加總要用全部。
 */
export function useSharedLedgers() {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['shared-ledgers'],
    queryFn: () => fetchSharedLedgers(qc),
  })
}

export function useSharedLedger(id: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: ['shared-ledgers', id],
    queryFn: () =>
      api.get<ApiResponse<SharedLedger>>(`/shared-ledgers/${id}`).then((r) => r.data),
    enabled: !!id,
  })
}

/**
 * The payment-method options this ledger offers, read live from its Google
 * Sheet on every mount.
 *
 * Deliberately uncached: the user maintains this list on the Sheet and expects
 * an edit there to show up the next time they open the form, which is worth
 * more than saving a round-trip on an optional field.
 *
 * The endpoint reports a failed read as an unavailable list rather than an
 * error, so a caller reads `isLoading` for "still fetching" and
 * `data.available` for "there is a list to offer". Retries are off: this field
 * is optional, and a form that keeps waiting on Google is worse than one that
 * quietly gives up on a nicety.
 */
export function useSharedLedgerPaymentMethods(ledgerId: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: ['shared-ledgers', ledgerId, 'payment-methods'],
    queryFn: () =>
      api
        .get<ApiResponse<PartnerPaymentMethodList>>(`/shared-ledgers/${ledgerId}/payment-methods`)
        .then((r) => r.data),
    enabled: !!ledgerId,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    retry: false,
  })
}

export function useCreateSharedLedger() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateSharedLedgerInput) =>
      api.post<ApiResponse<SharedLedger>>('/shared-ledgers', input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}

export function useDeleteSharedLedger() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: (id: string) =>
      api.delete<ApiResponse<null>>(`/shared-ledgers/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}

export function useUpdateSharedLedger(id: string) {
  const api = getApiClient()
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: (input: UpdateSharedLedgerInput) =>
      api.put<ApiResponse<SharedLedger>>(`/shared-ledgers/${id}`, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers', id] })
      qc.invalidateQueries({ queryKey: ['shared-ledgers'] })
    },
  })
}

export function useUpdateAliases(ledgerId: string) {
  const api = getApiClient()
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: (input: { owner_aliases: string[]; partner_aliases: string[] }) =>
      api.put<ApiResponse<SharedLedger>>(`/shared-ledgers/${ledgerId}/aliases`, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId] })
      qc.invalidateQueries({ queryKey: ['shared-ledgers'] })
    },
  })
}

// === Archive ===

/**
 * 把封存／取消封存的結果寫進列表與單一帳本的 cache，再各自重抓。
 * 兩個 key 都用 exact：`['shared-ledgers']` 是支出、摘要等所有帳本資料的前綴，封存不影響它們。
 */
export async function applySharedLedgerArchiveResult(qc: QueryClient, result: SharedLedger) {
  const listKey = ['shared-ledgers']
  const detailKey = ['shared-ledgers', result.id]
  // 封存前就送出的讀取若較晚回來，會把畫面改回舊狀態。
  await Promise.all([
    qc.cancelQueries({ queryKey: listKey, exact: true }),
    qc.cancelQueries({ queryKey: detailKey, exact: true }),
  ])
  const merge = (old: SharedLedger): SharedLedger => ({
    ...old,
    ...result,
    archived_at: result.archived_at ?? null,
    archived_by: result.archived_by ?? null,
  })
  qc.setQueryData<SharedLedger>(detailKey, (old) => old && merge(old))
  qc.setQueryData<SharedLedger[]>(listKey, (ledgers) => {
    const old = ledgers?.find((l) => l.id === result.id)
    if (!ledgers || !old) return ledgers
    const rest = ledgers.filter((l) => l.id !== result.id)
    // 兩個方向都排在所屬區塊的最前面：取消封存的移到最前，已封存的按封存時間新到舊。
    return isSharedLedgerArchived(result)
      ? [...activeSharedLedgers(rest), merge(old), ...archivedSharedLedgers(rest)]
      : [merge(old), ...rest]
  })
  void qc.invalidateQueries({ queryKey: listKey, exact: true })
  void qc.invalidateQueries({ queryKey: detailKey, exact: true })
}

/** `POST /shared-ledgers/:id/archive`、`/unarchive`；重複呼叫不算錯誤。 */
export function setSharedLedgerArchived(id: string, archived: boolean): Promise<SharedLedger> {
  return getApiClient()
    .post<ApiResponse<SharedLedger>>(`/shared-ledgers/${id}/${archived ? 'archive' : 'unarchive'}`, {})
    .then((r) => r.data)
}

/**
 * 封存帳本：`mutate(ledgerId)`。有綁 Google Sheet 的帳本，先用 `useSyncSheet` 同步最後一次再顯示確認
 * （文字見 `getLedgerArchiveConfirm`）；這支 API 本身不同步。
 */
export function useArchiveSharedLedger() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => setSharedLedgerArchived(id, true),
    onSuccess: (ledger) => applySharedLedgerArchiveResult(qc, ledger),
  })
}

/** 取消封存：`mutate(ledgerId)`，不需要確認；帳本會回到列表最前面。 */
export function useUnarchiveSharedLedger() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => setSharedLedgerArchived(id, false),
    onSuccess: (ledger) => applySharedLedgerArchiveResult(qc, ledger),
  })
}

// === Invite ===

export function useInviteInfo(token: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: ['shared-ledgers', 'invite', token],
    queryFn: () =>
      api.get<ApiResponse<InviteInfo>>(`/shared-ledgers/invite/${token}`).then((r) => r.data),
    enabled: !!token,
  })
}

export function useAcceptInvite() {
  const api = getApiClient()
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: (token: string) =>
      api.post<ApiResponse<SharedLedger>>(`/shared-ledgers/invite/${token}/accept`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers'] })
    },
  })
}

export function useRegenerateInvite() {
  const api = getApiClient()
  return useLedgerWriteMutation({
    mutationFn: (id: string) =>
      api.post<ApiResponse<{ invite_token: string }>>(`/shared-ledgers/${id}/invite`, {}),
  })
}

// === Expenses ===

/**
 * Query keys for a ledger's expense list. Every list key sits under
 * `['shared-ledgers', id, 'expenses']`, so the existing invalidations on
 * create / delete / settle / sync refresh filtered and infinite lists too.
 * Filters are normalized via `sharedExpenseFiltersToQuery`, so `{}` or a
 * whitespace-only `q` share the unfiltered cache entry.
 */
export const sharedExpenseKeys = {
  all: (ledgerId: string | undefined) => ['shared-ledgers', ledgerId, 'expenses'] as const,
  list: (
    ledgerId: string | undefined,
    page: number,
    pageSize: number,
    filters?: SharedExpenseFilters,
  ) =>
    [
      'shared-ledgers',
      ledgerId,
      'expenses',
      { page, pageSize, filters: sharedExpenseFiltersToQuery(filters) },
    ] as const,
  infinite: (ledgerId: string | undefined, filters: SharedExpenseFilters | undefined, pageSize: number) =>
    [
      'shared-ledgers',
      ledgerId,
      'expenses',
      'infinite',
      { pageSize, filters: sharedExpenseFiltersToQuery(filters) },
    ] as const,
  filterOptions: (ledgerId: string | undefined) =>
    ['shared-ledgers', ledgerId, 'expense-filters'] as const,
  /** One expense. Sits under `all`, so `invalidateAfterSharedExpenseUpdate` refreshes it. */
  detail: (ledgerId: string | undefined, expenseId: string | undefined) =>
    ['shared-ledgers', ledgerId, 'expenses', 'detail', expenseId] as const,
}

/** `GET /shared-ledgers/:id/expenses` path with paging and (normalized) filters. */
export function sharedExpensesPath(
  ledgerId: string | undefined,
  page: number,
  pageSize: number,
  filters?: SharedExpenseFilters,
): string {
  const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) })
  for (const [k, v] of Object.entries(sharedExpenseFiltersToQuery(filters))) params.set(k, v)
  return `/shared-ledgers/${ledgerId}/expenses?${params.toString()}`
}

/**
 * One page of a ledger's expenses. `filters` is optional; when any is active the
 * response carries `summary` (count + total over all matches, not just this page).
 */
export function useSharedExpenses(
  ledgerId: string | undefined,
  page = 1,
  pageSize = 20,
  filters?: SharedExpenseFilters,
) {
  const api = getApiClient()
  return useQuery({
    queryKey: sharedExpenseKeys.list(ledgerId, page, pageSize, filters),
    queryFn: () => api.get<SharedExpenseListResponse>(sharedExpensesPath(ledgerId, page, pageSize, filters)),
    enabled: !!ledgerId,
  })
}

/** Infinite-scroll expense list (mirrors `useInfiniteTransactions`). */
export function useInfiniteSharedExpenses(
  ledgerId: string | undefined,
  filters: SharedExpenseFilters | undefined,
  pageSize = 20,
) {
  const api = getApiClient()
  return useInfiniteQuery({
    queryKey: sharedExpenseKeys.infinite(ledgerId, filters, pageSize),
    queryFn: ({ pageParam = 1 }) =>
      api.get<SharedExpenseListResponse>(sharedExpensesPath(ledgerId, pageParam, pageSize, filters)),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      const { page, total_pages } = lastPage.pagination
      return page < total_pages ? page + 1 : undefined
    },
    enabled: !!ledgerId,
  })
}

/** Distinct partner payment methods actually used in this ledger (for the filter menu). */
export function useSharedExpenseFilterOptions(ledgerId: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: sharedExpenseKeys.filterOptions(ledgerId),
    queryFn: () =>
      api
        .get<ApiResponse<SharedExpenseFilterOptions>>(`/shared-ledgers/${ledgerId}/expense-filters`)
        .then((r) => r.data),
    enabled: !!ledgerId,
  })
}

/** `GET /shared-ledgers/:id/expenses/:eid`. */
export function getSharedExpense(ledgerId: string, expenseId: string) {
  return getApiClient()
    .get<ApiResponse<SharedExpense>>(`/shared-ledgers/${ledgerId}/expenses/${expenseId}`)
    .then((r) => r.data)
}

/** One shared expense (e.g. to prefill the edit form). Disabled until both ids are known. */
export function useSharedExpense(ledgerId: string | undefined, expenseId: string | undefined) {
  return useQuery({
    queryKey: sharedExpenseKeys.detail(ledgerId, expenseId),
    queryFn: () => getSharedExpense(ledgerId!, expenseId!),
    enabled: !!ledgerId && !!expenseId,
  })
}

export function useCreateSharedExpense(ledgerId: string) {
  const api = getApiClient()
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: (input: CreateSharedExpenseInput) =>
      api.post<ApiResponse<SharedExpense>>(`/shared-ledgers/${ledgerId}/expenses`, input),
    onSuccess: (_data, input) => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'expenses'] })
      qc.invalidateQueries({ queryKey: sharedExpenseKeys.filterOptions(ledgerId) })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'summary'] })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'receivables'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
      // 帶入帳帳戶代表同時建立了個人交易；帶發票則代表該發票已標成已處理。
      if (input.payment_account_id) qc.invalidateQueries({ queryKey: ['transactions'] })
      if (input.invoice_id) qc.invalidateQueries({ queryKey: ['invoices'] })
    },
  })
}

/** `PUT /shared-ledgers/:id/expenses/:eid`. A 409 carries `locked_fields`; read it with `getLockedFieldsFromError`. */
export function updateSharedExpense(ledgerId: string, expenseId: string, input: UpdateSharedExpenseInput) {
  return getApiClient().put<ApiResponse<SharedExpense>>(`/shared-ledgers/${ledgerId}/expenses/${expenseId}`, input)
}

/**
 * Everything an edited expense can change: the ledger's lists, totals and
 * receivables, and — when the expense is recorded in a payment account — that
 * personal transaction and the account balance.
 */
export function invalidateAfterSharedExpenseUpdate(qc: QueryClient, ledgerId: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: sharedExpenseKeys.all(ledgerId) }),
    qc.invalidateQueries({ queryKey: sharedExpenseKeys.filterOptions(ledgerId) }),
    qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'summary'] }),
    qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'receivables'] }),
    qc.invalidateQueries({ queryKey: ['accounts'] }),
    qc.invalidateQueries({ queryKey: ['transactions'] }),
  ])
}

/**
 * Edit a shared expense. Call `mutate({ expenseId, input })`; on a 409 the
 * error is an `ApiError` whose locked fields `getLockedFieldsFromError` returns.
 */
export function useUpdateSharedExpense(ledgerId: string) {
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: ({ expenseId, input }: { expenseId: string; input: UpdateSharedExpenseInput }) =>
      updateSharedExpense(ledgerId, expenseId, input),
    onSuccess: () => invalidateAfterSharedExpenseUpdate(qc, ledgerId),
  })
}

// === Shared expense note & images ===

/**
 * 要上傳的圖片檔：Web 傳 `Blob`／`File`；React Native 傳 `{ uri, name, type }`
 * （RN 的 FormData 認得這個形狀）。
 */
export type SharedImageFile = Blob | { uri: string; name: string; type: string }

/**
 * `POST /shared-ledgers/:id/images`（multipart，欄位 `file`）：上傳到暫存區，
 * 回傳 `StagedImage`。之後在 create／PUT／PATCH attachments 用 `image_upload_ids` 綁定。
 * 413 `ledger_image_quota_exceeded` 代表帳本圖片空間已滿；415 代表格式不支援。
 * 直接呼叫（不經 hook）時，catch 裡要呼叫 `refreshIfLedgerArchived(queryClient, error)`。
 */
export function uploadSharedImage(ledgerId: string, file: SharedImageFile): Promise<StagedImage> {
  const form = new FormData()
  if (typeof Blob !== 'undefined' && file instanceof Blob) {
    // 沒有檔名的 Blob（例如 canvas.toBlob 的結果）補一個，後端靠內容 sniff，不看副檔名。
    const name = typeof File !== 'undefined' && file instanceof File && file.name ? file.name : 'image.jpg'
    form.append('file', file, name)
  } else {
    // React Native：FormData.append 接受 { uri, name, type }，DOM 型別不認得所以要轉型。
    form.append('file', file as unknown as Blob)
  }
  return getApiClient()
    .post<ApiResponse<StagedImage>>(`/shared-ledgers/${ledgerId}/images`, form)
    .then((r) => r.data)
}

/** `PATCH /shared-ledgers/:id/expenses/:eid/attachments`：只改共同備註與圖片，不走鎖定規則（還款紀錄也能改）。 */
export function updateSharedExpenseAttachments(
  ledgerId: string,
  expenseId: string,
  input: UpdateSharedExpenseAttachmentsInput,
) {
  return getApiClient().patch<ApiResponse<SharedExpense>>(
    `/shared-ledgers/${ledgerId}/expenses/${expenseId}/attachments`,
    input,
  )
}

/** 上傳一張圖到帳本暫存區。`mutateAsync(file)` 回傳 `StagedImage`。暫存圖還沒綁定，不需要 invalidate。 */
export function useUploadSharedImage(ledgerId: string) {
  return useLedgerWriteMutation({
    mutationFn: (file: SharedImageFile) => uploadSharedImage(ledgerId, file),
  })
}

/** 備註與圖片只影響支出本身（列表、單筆、待收款列表），不動金額、帳戶與個人交易。 */
export function invalidateAfterSharedExpenseAttachmentsUpdate(qc: QueryClient, ledgerId: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: sharedExpenseKeys.all(ledgerId) }),
    qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'receivables'] }),
  ])
}

/** 只改備註與圖片。呼叫 `mutate({ expenseId, input })`。 */
export function useUpdateSharedExpenseAttachments(ledgerId: string) {
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: ({ expenseId, input }: { expenseId: string; input: UpdateSharedExpenseAttachmentsInput }) =>
      updateSharedExpenseAttachments(ledgerId, expenseId, input),
    onSuccess: () => invalidateAfterSharedExpenseAttachmentsUpdate(qc, ledgerId),
  })
}

export function useDeleteSharedExpense(ledgerId: string) {
  const api = getApiClient()
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: (expenseId: string) =>
      api.delete<ApiResponse<null>>(`/shared-ledgers/${ledgerId}/expenses/${expenseId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'expenses'] })
      qc.invalidateQueries({ queryKey: sharedExpenseKeys.filterOptions(ledgerId) })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'summary'] })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'receivables'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}

// === Receivables ===

export function useReceivables(ledgerId: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: ['shared-ledgers', ledgerId, 'receivables'],
    queryFn: () =>
      api.get<ApiResponse<SharedExpense[]>>(`/shared-ledgers/${ledgerId}/receivables`).then((r) => r.data),
    enabled: !!ledgerId,
  })
}

export function useSettleReceivable(ledgerId: string) {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ expenseId, receive_account_id }: { expenseId: string; receive_account_id?: string }) =>
      api.post<ApiResponse<null>>(`/shared-ledgers/${ledgerId}/receivables/${expenseId}/settle`, {
        ...(receive_account_id ? { receive_account_id } : {}),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'receivables'] })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'expenses'] })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'summary'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}

export function useSettleAllReceivables(ledgerId: string) {
  const api = getApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ receive_account_id }: { receive_account_id?: string }) =>
      api.post<ApiResponse<{ settled_count: number; total_amount: number }>>(
        `/shared-ledgers/${ledgerId}/receivables/settle-all`,
        { ...(receive_account_id ? { receive_account_id } : {}) },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'receivables'] })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'expenses'] })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'summary'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}

// === Summary ===

export function useSharedLedgerSummary(ledgerId: string | undefined) {
  const api = getApiClient()
  return useQuery({
    queryKey: ['shared-ledgers', ledgerId, 'summary'],
    queryFn: () =>
      api.get<ApiResponse<SharedLedgerSummary>>(`/shared-ledgers/${ledgerId}/summary`).then((r) => r.data),
    enabled: !!ledgerId,
  })
}

/**
 * One summary query per ledger, in the order given. Shares the cache key with
 * useSharedLedgerSummary, so the dashboard and the ledger list fetch once.
 */
export function useSharedLedgerSummaries(ledgers: Pick<SharedLedger, 'id'>[] | undefined) {
  const api = getApiClient()
  return useQueries({
    queries: (ledgers ?? []).map((ledger) => ({
      queryKey: ['shared-ledgers', ledger.id, 'summary'] as const,
      queryFn: () =>
        api.get<ApiResponse<SharedLedgerSummary>>(`/shared-ledgers/${ledger.id}/summary`).then((r) => r.data),
    })),
  })
}

/**
 * Consumption (each member's share, settled or not) for one month (`YYYY-MM`)
 * or, with `null`, since the ledger began. Sits under `summary`, so every
 * mutation that invalidates `['shared-ledgers', id, 'summary']` refreshes it.
 */
export function sharedLedgerConsumptionKey(ledgerId: string | undefined, month: string | null) {
  return ['shared-ledgers', ledgerId, 'summary', 'consumption', month ?? 'all'] as const
}

export function sharedLedgerConsumptionPath(ledgerId: string, month: string | null): string {
  const base = `/shared-ledgers/${ledgerId}/consumption`
  return month ? `${base}?month=${encodeURIComponent(month)}` : base
}

/** `month` is `YYYY-MM`, or `null` for the cumulative view. Keeps the previous data while switching months. */
export function useSharedLedgerConsumption(ledgerId: string | undefined, month: string | null) {
  const api = getApiClient()
  return useQuery({
    queryKey: sharedLedgerConsumptionKey(ledgerId, month),
    queryFn: () =>
      api
        .get<ApiResponse<SharedLedgerConsumption>>(sharedLedgerConsumptionPath(ledgerId as string, month))
        .then((r) => r.data),
    enabled: !!ledgerId,
    placeholderData: keepPreviousData,
  })
}

// === Sync ===

export function useSyncSheet(ledgerId: string) {
  const api = getApiClient()
  const qc = useQueryClient()
  return useLedgerWriteMutation({
    mutationFn: () =>
      api.post<ApiResponse<{ pushed: number; pulled: number }>>(`/shared-ledgers/${ledgerId}/sync`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'expenses'] })
      // 從 Sheet 拉回來的列可能帶新的付款方式。
      qc.invalidateQueries({ queryKey: sharedExpenseKeys.filterOptions(ledgerId) })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'summary'] })
      qc.invalidateQueries({ queryKey: ['shared-ledgers', ledgerId, 'receivables'] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}
