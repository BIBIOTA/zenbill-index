# 02 — 後端：編輯過的支出在 Sheet 上原地更新（後端）

**What to build:** `SyncToSheet` 對 `sheet_update_pending` 的支出，用舊定位 key（`created_at 時間戳 | sheet_synced_description`）在「表單」分頁找到那一列，`UpdateRows` 覆寫成新內容。找不到就清 pending、不 append；API 失敗就保留 pending。`SyncFromSheet` 與 `repairPhantomSynced` 要認得 pending 支出的舊 key，避免推送失敗時拉回重複或誤判 phantom。

詳見 spec：`.scratch/shared-expense-edit/spec.md`（「Sheet 同步：原地更新」）與 `docs/adr/0003-shared-expense-sheet-rows-update-in-place.md`。

**Blocked by:** 01（schema 欄位與 pending 標記）

**Status:** done (backend 47c28cc；dev Sheet 驗證通過)

- [x] Repository：查 pending 支出；清 pending 並寫入 `sheet_synced_description`
- [x] 推送 append 成功、從 Sheet 拉入時都寫入 `sheet_synced_description`
- [x] `SyncToSheet`：刪除同步之後、append 之前處理 pending；沿用 `ExpenseSheetKeys` 的 Taipei / UTC 兩種 key；寫入選項與 append 一致
- [x] `SyncFromSheet`：`RowSheetKey` 等於任一 pending 支出舊 key 的列跳過
- [x] `repairPhantomSynced`：pending 支出用 `sheet_synced_description` 判斷
- [x] 測試（fake client）：原地更新不 append；找不到清 pending 不 append；失敗保留 pending；推送失敗後拉資料不產生重複；phantom 不誤判
- [x] dev 手動驗證：改一筆已推送支出的說明與金額，dev 綁的 Sheet 原地更新，再同步一次沒有重複
