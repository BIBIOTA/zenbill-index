# 12 — 帳戶詳細改版（Web）

**What to build:** `/accounts/:id` 換成設計稿「11 帳戶詳細」，所有行為（帳戶編輯含 `?edit=1` 自動開啟、週期導覽、帳單填寫 / 修改 / 刪除、移至下期 / 退回原期、繳卡費預填、股票買賣與刷新股價、TPASS 區塊、running balance、載入更多）不變：

- 頁首：返回「帳戶」、類型色方塊、名稱、「類型 · 幣別」、已封存 tag、大字餘額（股票為市值）；動作：繳卡費（信用卡，主要）、新增交易、編輯帳戶。
- ≥ 1024 兩欄：左（待繳 / 持股、交易）右（帳戶資訊 `<dl>`、TPASS）；< 1024 單欄依序堆疊。
- 待繳卡（`CreditCardPayBlock` 資訊不變）：確定 / 預估 tag、應繳大字、最低應繳、帳單週期、繳款日 + 剩餘天數 tag（≤ 3 天 warning、逾期 danger、已繳清 brand）、已繳進度條、已繳 / 剩餘（溢繳）。
- 交易卡頂部週期導覽：上一期 / 下一期、週期標籤與本期消費、「選取」chip；選取模式列前 checkbox、底部浮動動作列「已選取 N 筆 · 移至下期」；「從上期移入」info tag，點擊退回原期改 Dialog 確認。
- 已結帳期數：銀行應繳列（相符 / 差額與「可能有漏記或記錯，建議對帳」）+「填寫 / 修改帳單」→ Dialog（欄位與驗證同 `CycleStatementRow`）。
- 編輯帳戶改 Dialog（欄位同現行 inline 編輯）。
- 股票：持股 2×2 inset、更新股價、買入 / 賣出與內嵌表單（總金額）。
- TPASS 卡：卡號、已綁定、上月回饋（官方核定）/ 本月預估（差 N 次）、三種運具上月 / 本月與 `getTpassTierHint` 提示。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「11 帳戶詳細」）

**Blocked by:** 01

**Status:** done（frontend e1aa3e7，合進 `redesign`，2026-11-08）

- [x] 頁首、兩欄版面、待繳卡依設計稿
- [x] 週期導覽、選取模式浮動列、退回原期 Dialog
- [x] 帳單 Dialog、編輯帳戶 Dialog；`?edit=1` 自動開啟
- [x] 銀行 / 股票 / 現金帳戶版本；TPASS 卡
- [x] Playwright 截 1280 / 390 × 淺 / 深（信用卡本期、上期已結帳、選取、帳單 Dialog、退回原期、編輯、TPASS、銀行、股票含買入表單），與設計稿並排確認
- [x] Web `npm run build` 通過、改動檔案 lint 無錯誤（1 個既有 exhaustive-deps warning 在 AccountsPage）

**實作備註：**
- 「繳卡費」移到頁首；預填邏輯抽到 `lib/payBill.ts`（`payBillDefaults`），待繳卡只負責顯示。手機版頁首只有繳卡費 / 新增交易，編輯在「帳戶資訊」卡。
- 拆出元件：`EditAccountDialog`、`StockHoldingCard`（買賣失敗由 `alert()` 改為表單內錯誤）、`TpassCard`；`CycleStatementRow` 的帳單 modal 與刪除確認改 Dialog。
- 交易列改 `TransactionListRow`＋`transactionView({ viewingAccountId })`：轉入本帳戶 +、轉出 −；副行「餘額 …」（股票不顯示）；選取模式點列切換勾選。
- `lib/accountType.ts` 共用類型色與名稱（帳戶列表、帳戶詳細）。
- 驗證（攔截寫入，未寫入 dev）：移至下期 / 退回原期的 batch-defer、編輯帳戶 PUT、帳單 PUT（其他欄位原樣帶回）、股票買入 POST；繳卡費導向 `/transactions/new`。
