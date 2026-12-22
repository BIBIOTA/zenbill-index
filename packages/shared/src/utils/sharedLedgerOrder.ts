import type { SharedLedger } from '../types/index.ts'
import { activeSharedLedgers, archivedSharedLedgers } from './sharedLedgerArchive.ts'

/**
 * 把 `from` 位置的項目移到 `to`，回傳新陣列；箭頭（`i`, `i ± 1`）與拖曳共用。
 * 任一位置超出範圍或沒有移動時，回傳原本的陣列。
 */
export function moveItem<T>(items: readonly T[], from: number, to: number): readonly T[] {
  const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < items.length
  if (from === to || !inRange(from) || !inRange(to)) return items
  const next = [...items]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

type OrderableLedger = Pick<SharedLedger, 'id' | 'archived_at'>

/**
 * 依 `ids` 排列未封存的帳本，規則和後端相同：不在 `ids` 裡的排最前面並維持彼此順序。
 * 已封存的維持原順序排在後面；`ids` 裡多出來的會略過。
 */
export function applyLedgerOrder<T extends OrderableLedger>(ledgers: readonly T[], ids: readonly string[]): T[] {
  const position = new Map(ids.map((id, i) => [id, i]))
  const active = activeSharedLedgers(ledgers)
  return [
    ...active.filter((l) => !position.has(l.id)),
    ...active.filter((l) => position.has(l.id)).sort((a, b) => position.get(a.id)! - position.get(b.id)!),
    ...archivedSharedLedgers(ledgers),
  ]
}

export type LedgerOrderStatus = 'idle' | 'saving' | 'saved' | 'error'

export interface LedgerOrderState {
  status: LedgerOrderStatus
  /** `status` 是 `error` 時的原因。 */
  error: Error | null
}

export interface LedgerOrderSaverDeps<T extends OrderableLedger> {
  /** 送出未封存帳本的完整順序。 */
  send: (ids: string[]) => Promise<unknown>
  /** 畫面目前顯示的列表（cache）。 */
  getLedgers: () => readonly T[] | undefined
  setLedgers: (ledgers: T[]) => void
  onStateChange?: (state: LedgerOrderState) => void
  /** 全部送完（不論成敗）後呼叫一次，用來重抓列表。 */
  onDrained?: () => void
}

const idsOf = (ledgers: readonly OrderableLedger[]) => activeSharedLedgers(ledgers).map((l) => l.id)
const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i])

/**
 * 儲存帳本順序：先更新畫面，一次只送一個請求，等待期間的多次移動只送最新一份。
 * 最後一份失敗時退回最後一次儲存成功的順序；中途失敗但後面成功則不算失敗。
 */
export class LedgerOrderSaver<T extends OrderableLedger> {
  private readonly deps: LedgerOrderSaverDeps<T>
  private queued: string[] | null = null
  private running = false
  /** 畫面應有的順序：最新一次移動，失敗後是退回的順序。 */
  private current: string[] = []
  private lastSaved: string[] = []
  private revision = 0

  constructor(deps: LedgerOrderSaverDeps<T>) {
    this.deps = deps
  }

  /** `ids` 是未封存帳本的新順序。和目前順序相同時不送。 */
  save(ids: readonly string[]): void {
    const ledgers = this.deps.getLedgers()
    if (!ledgers) return
    const next = applyLedgerOrder(ledgers, ids)
    const nextIds = idsOf(next)
    const shownIds = idsOf(ledgers)
    if (sameIds(nextIds, shownIds)) return

    if (!this.running) this.lastSaved = shownIds
    this.current = nextIds
    this.revision += 1
    this.queued = nextIds
    this.deps.setLedgers(next)
    if (!this.running) {
      this.running = true
      this.setState({ status: 'saving', error: null })
      void this.drain()
    }
  }

  /**
   * 開始讀取列表時呼叫，回傳的函式用來處理讀到的列表：讀取期間順序有變動時，
   * 回應可能是舊的順序，改套用畫面應有的順序；其他欄位以回應為準。
   */
  trackFetch(): (ledgers: T[]) => T[] {
    const startedAt = this.revision
    const startedWhileSaving = this.running
    return (ledgers) =>
      startedWhileSaving || startedAt !== this.revision ? applyLedgerOrder(ledgers, this.current) : ledgers
  }

  private async drain(): Promise<void> {
    let error: Error | null = null
    while (this.queued) {
      const ids = this.queued
      this.queued = null
      try {
        await this.deps.send(ids)
        this.lastSaved = ids
        error = null
        if (this.queued && sameIds(this.queued, ids)) this.queued = null
      } catch (e) {
        error = e instanceof Error ? e : new Error(String(e))
      }
    }
    this.running = false
    if (error) {
      this.current = this.lastSaved
      this.revision += 1
      const ledgers = this.deps.getLedgers()
      if (ledgers) this.deps.setLedgers(applyLedgerOrder(ledgers, this.lastSaved))
    }
    this.setState(error ? { status: 'error', error } : { status: 'saved', error: null })
    this.deps.onDrained?.()
  }

  private setState(state: LedgerOrderState): void {
    this.deps.onStateChange?.(state)
  }
}
