# 05 — Web：共同支出表單、還款紀錄、發票匯入

**What to build:** `SharedExpenseFormPage` 欄位重排（共同在上、備註與圖片、個人面板在最後）；備註欄（計數、900 警示、自動長高）；圖片欄（5 格、選檔多選、拖曳、Ctrl/⌘+V、canvas 壓縮、HEIC 擋下、上傳進度與重試、標記刪除與復原、上傳中停用送出、413 toast）；表單內燈箱含「移除」；還款紀錄可存備註圖片（PATCH）；`InvoiceSharedExpenseFields` 加共同備註（預設發票明細）與圖片，個人備註改送 `personal_note`。

設計稿：稿 4（`AttachWebForm`、`AttachWebFormStates`）、稿 6（右半）。詳見 spec：「表單欄位順序」「備註欄位行為」「圖片欄位行為」「Web 專屬」「發票匯入入口」。

**Blocked by:** 04

**Status:** 程式完成（frontend d116a21、de43d81）；tsc／build 過、node test 6 過、eslint 無新增。PATCH 已實打 dev；上傳相關待後端 02/03 上 dev 後驗。偏離：無上傳百分比；標記刪除會釋放名額（shared remaining 定義）

- [x] 欄位重排（手機底部送出列、右側預覽不變）
- [x] 備註欄
- [x] 圖片欄：選檔、拖曳、貼上、壓縮、HEIC 判斷、進度、失敗重試、×／復原、上限、413
- [x] 燈箱元件（之後 06 共用）：Esc、← →、縮圖列、載入失敗重試；表單模式有「移除」
- [x] 還款紀錄：提示文字、只開放備註圖片、儲存走 PATCH
- [x] 發票匯入：共同備註＋圖片；個人備註送 `personal_note`
- [ ] `pnpm` typecheck、build；dev API（8090）手動驗收（spec Testing Decisions 的 Web 項目）
