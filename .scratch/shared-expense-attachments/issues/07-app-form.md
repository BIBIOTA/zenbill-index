# 07 — App：共同支出表單、還款紀錄、發票匯入

**What to build:** `SharedExpenseForm` 欄位重排；備註欄（multiline 自動長高、計數、900 警示；不放 sheet，避開 IME 坑）；圖片欄（3 格、底部選單拍照／相簿多選、`expo-image-manipulator` 壓縮、進度與重試、×／復原、上傳中停用送出、413 toast）；全螢幕檢視（表單模式有「移除」）；還款紀錄出現「儲存」走 PATCH；`InvoiceSharedExpenseFields` 加共同備註與圖片，`TransactionForm` 記入共同帳本時不再隱藏個人備註，改送 `personal_note`。

設計稿：稿 1（`AttachAppForm`）、稿 2（`AttachAppViewer`）、稿 6（左半）。詳見 spec：「表單欄位順序」「備註欄位行為」「圖片欄位行為」「App 專屬」「發票匯入入口」。

**Blocked by:** 04

**Status:** 程式完成（app 2841007、8da7a75、10216f1；root lockfile 另 commit）；expo export 成功、npm test 80 過、tsc 103→102。待驗：需重 build dev client，且等後端 02/03 上 dev 後在 emulator 驗收。偏離：上傳無百分比（fetch 無進度）、413 用 Alert

- [x] 安裝 `expo-image-picker`、`expo-image-manipulator`（若未裝），`app.config.ts` 權限說明
- [x] 欄位重排
- [ ] 備註欄（probe IME 驗注音）
- [x] 圖片欄與底部選單
- [x] 全螢幕檢視：滑動、雙指放大、點兩下還原、載入失敗重試、移除
- [x] 還款紀錄：提示、只開放備註圖片、PATCH
- [x] 發票匯入：共同備註＋圖片；個人備註不隱藏、送 `personal_note`
- [ ] `expo export` 驗證（memory：tsc baseline 有錯）；emulator ＋ dev API 驗收
