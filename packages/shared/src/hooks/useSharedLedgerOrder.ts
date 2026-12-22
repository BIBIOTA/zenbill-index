import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { createStore, useStore, type StoreApi } from 'zustand'
import { getApiClient } from '../api/client.ts'
import type { ApiResponse, SharedLedger } from '../types/index.ts'
import { LedgerOrderSaver, type LedgerOrderState } from '../utils/sharedLedgerOrder.ts'

const LIST_KEY = ['shared-ledgers']
const IDLE: LedgerOrderState = { status: 'idle', error: null }

interface LedgerOrderController {
  saver: LedgerOrderSaver<SharedLedger>
  store: StoreApi<LedgerOrderState>
  save: (ids: readonly string[]) => void
  clearStatus: () => void
}

// 每個 QueryClient 一份：離開排序畫面後，還沒送完的順序仍要繼續送，
// 其他畫面的列表讀取也要知道有還沒存好的順序。
const controllers = new WeakMap<QueryClient, LedgerOrderController>()

export function getLedgerOrderController(qc: QueryClient): LedgerOrderController {
  let controller = controllers.get(qc)
  if (!controller) {
    const store = createStore<LedgerOrderState>(() => IDLE)
    const saver = new LedgerOrderSaver<SharedLedger>({
      send: (ids) => getApiClient().put<ApiResponse<SharedLedger[]>>('/shared-ledgers/order', { ledger_ids: ids }),
      getLedgers: () => qc.getQueryData<SharedLedger[]>(LIST_KEY),
      setLedgers: (ledgers) => {
        qc.setQueryData<SharedLedger[]>(LIST_KEY, ledgers)
      },
      onStateChange: (state) => store.setState(state, true),
      onDrained: () => {
        void qc.invalidateQueries({ queryKey: LIST_KEY, exact: true })
      },
    })
    controller = {
      saver,
      store,
      save: (ids) => saver.save(ids),
      clearStatus: () => {
        if (store.getState().status !== 'saving') store.setState(IDLE, true)
      },
    }
    controllers.set(qc, controller)
  }
  return controller
}

/** `GET /shared-ledgers`；讀取期間使用者調整過順序時，保留較新的順序。 */
export async function fetchSharedLedgers(qc: QueryClient): Promise<SharedLedger[]> {
  const keepNewerOrder = getLedgerOrderController(qc).saver.trackFetch()
  const res = await getApiClient().get<ApiResponse<SharedLedger[]>>('/shared-ledgers')
  return keepNewerOrder(res.data)
}

/**
 * 調整自己的帳本順序。`save(ids)` 傳未封存帳本的新順序，畫面（`useSharedLedgers`）立刻更新，
 * 可以連續呼叫。`status` 依序是 `saving` → `saved` 或 `error`；`error` 時列表已退回最後一次
 * 儲存成功的順序。狀態會跨畫面保留，進入排序畫面時先呼叫 `clearStatus()`（儲存中不受影響）。
 * `save` 和 `clearStatus` 的參考固定，可以放進 effect 的依賴。
 */
export function useSaveSharedLedgerOrder() {
  const { store, save, clearStatus } = getLedgerOrderController(useQueryClient())
  const { status, error } = useStore(store)
  return { save, status, error, clearStatus }
}
