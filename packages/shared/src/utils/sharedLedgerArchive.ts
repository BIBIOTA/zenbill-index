import { ApiError } from '../api/client.ts'
import type { SharedLedger } from '../types/index.ts'
import {
  getLedgerBalanceDisplay,
  getSharedLedgerPartyDisplayName,
  isPartnerJoined,
} from './sharedLedgerDisplay.ts'

type Archivable = Pick<SharedLedger, 'archived_at'>

/** 沒有 `archived_at` 欄位的舊回應視為未封存。 */
export function isSharedLedgerArchived(ledger: Archivable | null | undefined): boolean {
  return !!ledger?.archived_at
}

/** 未封存的帳本，保留後端順序。列表、記帳表單和發票匯入的帳本選單都用這一份。 */
export function activeSharedLedgers<T extends Archivable>(ledgers: readonly T[] | null | undefined): T[] {
  return (ledgers ?? []).filter((l) => !isSharedLedgerArchived(l))
}

/** 已封存的帳本，保留後端順序（封存時間新到舊）。 */
export function archivedSharedLedgers<T extends Archivable>(ledgers: readonly T[] | null | undefined): T[] {
  return (ledgers ?? []).filter((l) => isSharedLedgerArchived(l))
}

/**
 * 是否為「帳本已封存，不能寫入」的 409。錯誤碼在回應最上層的 `error`，
 * 給使用者看的說明在 `error.message`。
 */
export function isLedgerArchivedError(error: unknown): error is ApiError {
  if (!(error instanceof ApiError) || error.code !== 409) return false
  return (error.body as { error?: unknown } | null | undefined)?.error === 'ledger_archived'
}

type NamedLedger = Pick<
  SharedLedger,
  'owner_id' | 'partner_id' | 'partner_name' | 'owner_aliases' | 'partner_aliases' | 'owner' | 'partner'
>

/** 誰封存的：目前使用者是「你」，否則是對方的名稱；未封存時是 null。 */
export function getLedgerArchivedByName(
  ledger: NamedLedger & Pick<SharedLedger, 'archived_at' | 'archived_by'>,
  currentUserId: string | undefined,
): string | null {
  if (!isSharedLedgerArchived(ledger) || !ledger.archived_by) return null
  if (ledger.archived_by === currentUserId) return '你'
  return getSharedLedgerPartyDisplayName(ledger, ledger.archived_by === ledger.owner_id ? 'owner' : 'partner')
}

export interface LedgerArchiveConfirmArgs {
  ledger: NamedLedger & Pick<SharedLedger, 'name' | 'currency' | 'google_sheet_id'>
  currentUserId: string | undefined
  /** 帳本摘要的 `receivable_balance`；還沒讀到時不提未結清。 */
  receivableBalance: number | undefined
  /** 含幣別符號的金額，例如 `NT$ 1,200`。 */
  formatMoney: (amount: number, currency: string) => string
  /** 最後一次 Google Sheet 同步失敗，要讓使用者選擇重試或仍要封存。 */
  syncFailed?: boolean
}

/** 封存確認的標題與段落；`paragraphs` 每個元素是一段。 */
export function getLedgerArchiveConfirm(args: LedgerArchiveConfirmArgs): { title: string; paragraphs: string[] } {
  const { ledger, currentUserId, receivableBalance, formatMoney, syncFailed = false } = args
  const viewerIsOwner = ledger.owner_id === currentUserId
  const other = getSharedLedgerPartyDisplayName(ledger, viewerIsOwner ? 'partner' : 'owner')
  const paragraphs: string[] = []

  if (syncFailed) {
    paragraphs.push('無法連線到 Google Sheet。如果現在封存，Sheet 上還沒匯入的支出要等取消封存後才會出現。')
  }

  const balance = getLedgerBalanceDisplay(ledger, receivableBalance ?? 0, viewerIsOwner)
  if (balance.tone !== 'settled') {
    paragraphs.push(`還有未結清：${balance.label} ${formatMoney(balance.amount, ledger.currency)}。封存後仍然可以結清。`)
  }

  const stopsSync = ledger.google_sheet_id ? '，也會停止和 Google Sheet 同步' : ''
  const notifies = isPartnerJoined(ledger) ? `${other}會收到通知。` : ''
  paragraphs.push(`你和${other}都只能查看和結清，不能新增或修改支出${stopsSync}。${notifies}`)

  return { title: syncFailed ? '最後一次同步失敗' : `封存「${ledger.name}」？`, paragraphs }
}
