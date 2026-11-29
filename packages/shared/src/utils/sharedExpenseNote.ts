/**
 * 共同備註 (Shared Note)：共同支出上兩人共用的一段文字。
 * 和個人交易的「備註」是不同的東西（見 CONTEXT.md）。
 */

/** 共同備註上限，以 Unicode code point 計（和後端 domain 驗證一致）。 */
export const SHARED_EXPENSE_NOTE_MAX = 1000
/** 達到這個字數時，計數變成警示色並顯示「還可以輸入 X 字」。 */
export const SHARED_EXPENSE_NOTE_WARN = 900
/** 每筆共同支出最多幾張圖片（含暫存中、未標記刪除的）。 */
export const SHARED_EXPENSE_IMAGES_MAX = 5
/** Client 端上傳前壓縮：長邊縮到這個像素以內。 */
export const CLIENT_IMAGE_MAX_EDGE = 1600

/** 列表顯示用：第一個非空行，去掉前後空白；沒有內容時回傳空字串。 */
export function noteFirstLine(note: string): string {
  for (const line of note.split(/\r\n|\n|\r/)) {
    const trimmed = line.trim()
    if (trimmed) return trimmed
  }
  return ''
}

/** 共同備註字數：以 Unicode code point 計，emoji 等 BMP 以外的字元算一個字。 */
export function noteCount(note: string): number {
  return [...note].length
}
