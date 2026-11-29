import type { SharedExpenseImage, StagedImage } from '../types'
import { SHARED_EXPENSE_IMAGES_MAX } from './sharedExpenseNote.ts'

/**
 * 共同支出表單的圖片草稿狀態，Web、App 共用。純 TS，不依賴 React；
 * 在元件裡用 `useReducer(attachmentsDraftReducer, images, initAttachmentsDraft)`。
 *
 * - existing：已綁定在支出上的圖。標記 `removed` 只是「儲存後刪除」，可以再點一次復原；
 *   沒按儲存就什麼都不變。
 * - staged：這次新選的圖。選圖就上傳到暫存區（`uploading`），成功變 `ready`
 *   （有 `upload_id`），失敗變 `failed`（可 `retry`）。按儲存時才綁到支出。
 *
 * 上傳本身（壓縮、呼叫 `uploadSharedImage`）由呼叫端做，完成後 dispatch
 * `uploadSucceeded` / `uploadFailed`。`local_id` 由呼叫端產生，在草稿內唯一。
 */

export interface ExistingDraftImage {
  image: SharedExpenseImage
  /** 標記為「儲存後刪除」。 */
  removed: boolean
}

interface StagedBase {
  /** Client 端產生的 id，只在草稿內使用。 */
  local_id: string
  /** 本機預覽（blob: / file: URI），上傳完成前顯示用。 */
  preview_uri: string
}

export type StagedDraftImage =
  | (StagedBase & { status: 'uploading' })
  | (StagedBase & { status: 'failed'; error?: string })
  | (StagedBase & {
      status: 'ready'
      upload_id: string
      url: string
      /** 伺服器回傳的縮圖網址。 */
      thumb_url: string
      width: number
      height: number
    })

export type StagedDraftStatus = StagedDraftImage['status']

export interface AttachmentsDraftState {
  existing: ExistingDraftImage[]
  staged: StagedDraftImage[]
  /** 張數上限，預設 SHARED_EXPENSE_IMAGES_MAX。 */
  max: number
}

export interface NewStagedImage {
  local_id: string
  preview_uri: string
}

export type AttachmentsDraftAction =
  /** 加入新選的圖（狀態 uploading）。超過剩餘名額的部分不收；先用 `acceptable` 決定要上傳哪些。 */
  | { type: 'addStaged'; items: NewStagedImage[] }
  | { type: 'uploadSucceeded'; local_id: string; image: StagedImage }
  | { type: 'uploadFailed'; local_id: string; error?: string }
  /** 失敗的圖回到 uploading；呼叫端接著重新上傳。 */
  | { type: 'retry'; local_id: string }
  /** 從草稿拿掉暫存圖（任何狀態）。上傳中被拿掉的，之後的 uploadSucceeded 會被忽略。 */
  | { type: 'removeStaged'; local_id: string }
  /** 已綁定的圖：標記／取消標記「儲存後刪除」。名額被暫存圖佔滿時不能復原。 */
  | { type: 'toggleRemoveExisting'; image_id: string }
  /** 重新從伺服器資料初始化（例如儲存成功、取消編輯或重新拿到支出）。 */
  | { type: 'reset'; images?: SharedExpenseImage[] | null }

export function initAttachmentsDraft(
  images?: SharedExpenseImage[] | null,
  max: number = SHARED_EXPENSE_IMAGES_MAX,
): AttachmentsDraftState {
  return {
    existing: (images ?? []).map((image) => ({ image, removed: false })),
    staged: [],
    max,
  }
}

/** 佔名額的張數：未標記刪除的已綁定圖 + 所有暫存圖（含 failed，直到被移除）。 */
function activeCount(state: AttachmentsDraftState): number {
  return state.existing.filter((e) => !e.removed).length + state.staged.length
}

/** 還可以加幾張（不會小於 0）。 */
function remaining(state: AttachmentsDraftState): number {
  return Math.max(0, state.max - activeCount(state))
}

/**
 * 可以送出：沒有上傳中的圖。
 * 注意：failed 的圖**不擋**送出，但也**不會**被送出（toPayload 只帶 ready 的）；
 * UI 應讓使用者看到失敗的格子，自己決定重試或移除。
 */
function canSubmit(state: AttachmentsDraftState): boolean {
  return !state.staged.some((s) => s.status === 'uploading')
}

/** 送給 create／PUT／PATCH attachments 的圖片欄位。只帶 ready 的暫存圖，依加入順序。 */
function toPayload(state: AttachmentsDraftState): { image_upload_ids: string[]; remove_image_ids: string[] } {
  return {
    image_upload_ids: state.staged.flatMap((s) => (s.status === 'ready' ? [s.upload_id] : [])),
    remove_image_ids: state.existing.filter((e) => e.removed).map((e) => e.image.id),
  }
}

/** `addStaged` 會收下的項目（去掉重複 local_id、截到剩餘名額）。呼叫端只上傳這些。 */
function acceptable<T extends NewStagedImage>(state: AttachmentsDraftState, items: readonly T[]): T[] {
  const seen = new Set(state.staged.map((s) => s.local_id))
  const fresh: T[] = []
  for (const item of items) {
    if (seen.has(item.local_id)) continue
    seen.add(item.local_id)
    fresh.push(item)
  }
  return fresh.slice(0, remaining(state))
}

function updateStaged(
  state: AttachmentsDraftState,
  localId: string,
  fn: (item: StagedDraftImage) => StagedDraftImage,
): AttachmentsDraftState {
  let changed = false
  const staged = state.staged.map((item) => {
    if (item.local_id !== localId) return item
    const next = fn(item)
    if (next !== item) changed = true
    return next
  })
  return changed ? { ...state, staged } : state
}

export function attachmentsDraftReducer(
  state: AttachmentsDraftState,
  action: AttachmentsDraftAction,
): AttachmentsDraftState {
  switch (action.type) {
    case 'addStaged': {
      const accepted = acceptable(state, action.items)
      if (accepted.length === 0) return state
      return {
        ...state,
        staged: [
          ...state.staged,
          ...accepted.map(
            (i): StagedDraftImage => ({ local_id: i.local_id, preview_uri: i.preview_uri, status: 'uploading' }),
          ),
        ],
      }
    }
    case 'uploadSucceeded':
      return updateStaged(state, action.local_id, (item) =>
        item.status === 'uploading'
          ? {
              local_id: item.local_id,
              preview_uri: item.preview_uri,
              status: 'ready',
              upload_id: action.image.upload_id,
              url: action.image.url,
              thumb_url: action.image.thumb_url,
              width: action.image.width,
              height: action.image.height,
            }
          : item,
      )
    case 'uploadFailed':
      return updateStaged(state, action.local_id, (item) =>
        item.status === 'uploading'
          ? { local_id: item.local_id, preview_uri: item.preview_uri, status: 'failed', error: action.error }
          : item,
      )
    case 'retry':
      return updateStaged(state, action.local_id, (item) =>
        item.status === 'failed' ? { local_id: item.local_id, preview_uri: item.preview_uri, status: 'uploading' } : item,
      )
    case 'removeStaged': {
      const staged = state.staged.filter((s) => s.local_id !== action.local_id)
      return staged.length === state.staged.length ? state : { ...state, staged }
    }
    case 'toggleRemoveExisting': {
      const target = state.existing.find((e) => e.image.id === action.image_id)
      if (!target) return state
      // 復原會多佔一個名額；名額已被暫存圖佔滿時不給復原。
      if (target.removed && remaining(state) === 0) return state
      return {
        ...state,
        existing: state.existing.map((e) => (e === target ? { ...e, removed: !e.removed } : e)),
      }
    }
    case 'reset':
      return initAttachmentsDraft(action.images, state.max)
  }
}

/** Reducer、初始化與 selectors 的集合。 */
export const attachmentsDraft = {
  init: initAttachmentsDraft,
  reducer: attachmentsDraftReducer,
  activeCount,
  remaining,
  canSubmit,
  toPayload,
  acceptable,
}
