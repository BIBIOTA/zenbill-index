# 09 — 交易列表改版（shared + Web）

**What to build:** `/transactions` 換成設計稿「08 交易列表」，網址參數（`search`、`type`、`category_id`、`month`、`page`）與查詢不變：

- 頁首：標題「交易」、通知鈴、主按鈕「新增交易」（< 768 FAB）。
- 篩選列：搜尋框；類型 SegmentedControl（全部 / 支出 / 收入 / 轉帳，對應 `type`，取代下拉）；分類、月份以可移除 chip 呈現，多於一個時「清除全部」。`type` 不再另外產生 chip。
- 結果列：「共 N 筆」/「符合條件 N 筆」（取自 pagination）。
- ≥ 768 Table：日期、說明（分類 emoji、發票 / 共同 / 已結清 tag，已結清整列淡化）、分類、帳戶、金額（依類型色與正負號）、編輯。
- < 768 依日分組的 TransactionRow：日標題 + **當日小計**（當頁資料前端加總，轉帳不計；跨頁時只算當頁）、meta「分類 · 帳戶」（轉帳「來源 → 目標」）、點列進入編輯。
- 空狀態：搜尋或篩選無結果（「沒有符合『{關鍵字}』的交易」+「清除搜尋與篩選」）、完全沒有交易（「還沒有交易」+「新增交易」）；載入骨架。
- 分頁器「第 N 頁 · 共 N 筆」+ 上下頁。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「08 交易列表」）

**Blocked by:** 01

**Status:** done（frontend b0a7497，合進 `redesign`，2026-11-07）

- [x] 篩選列：SegmentedControl 與 chip 皆由網址驅動，重新整理保留
- [x] Table / 日分組列表兩種呈現；分類、帳戶欄位
- [x] 日分組與當日小計用 shared 純函式 `groupTransactionsByDay`（issue 08 已加，測試含轉帳不計、外幣分開）
- [x] 空狀態兩種、載入骨架
- [x] Playwright 截 1280 / 390 × 淺 / 深（一般、從總覽篩選、無結果、載入中），與設計稿並排確認
- [x] Web `npm run build` 通過、改動檔案 lint 無錯誤；shared 測試 365 個通過

**實作備註：**
- 「共同」tag 未做：列表 API 不回傳交易是否連到共同支出（只有單筆 GET 有 `linked_shared_expense`）；要做需後端在列表加欄位，建議另開 issue。
- 交易列顯示規則抽到 `frontend/src/lib/transactionDisplay.ts`（列首 emoji 或分類首字、標題、副標、正負號與顏色），總覽近 3 天共用。標題：商家 → 備註 → 分類名稱；轉帳標題用備註（無則「轉帳」），「來源 → 目標」放副標 / 帳戶欄。
- `.zb-row__meta` 加 `display: block`，修正副標過長時壓到金額（總覽同樣受惠）。
- 驗證（dev 真實資料）：從總覽分類進入、切類型、移除 chip、換頁後重新整理都保留網址狀態。
