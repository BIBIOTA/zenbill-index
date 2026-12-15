# 01 — 後端：支出列表的關鍵字、條件篩選與合計（後端）

**What to build:** `GET /shared-ledgers/:id/expenses` 新增四個選填參數，彼此 AND：

- `q`：只比對 `description`（`ILIKE`，跳脫 `%`、`_`、`\`；前後空白去掉後為空字串就視為沒帶）。
- `category`：7 個 `ExpenseCategory` 之一，不合法回 400。
- `payer=owner|partner`：以「方」為單位。比對 `payer_name` 正規化（`TRIM`、轉小寫）後等於 `owner` / `partner` 字面值或該方任一別名的紀錄；別名展開在 usecase 層處理。
- `partner_payment_method`：完全比對原字串。

只要帶了任一條件，回應就在 `pagination` 旁邊多一個 `summary: {count, total_amount}`，涵蓋所有符合的紀錄（不只這一頁），結算紀錄也照算。沒有條件時不帶 `summary`，其餘格式不變。

詳見 spec：`.scratch/shared-ledger-expense-search/spec.md`（「後端：支出列表」）。

**Blocked by:** None — can start immediately

**Status:** done (backend fc9d561)

- [x] Domain：`SharedExpenseFilter` 型別；付款人歸屬純函式（給 ledger 別名與 side，回傳要比對的正規化名稱集合），有表格測試（大小寫、前後空白、第一個或其他別名、別名清單為空）
- [x] Repository：`FindByLedgerID` 接 filter，套用四個條件；另外提供同一組條件的 `COUNT` + `SUM(total_amount)`；`q` 跳脫 LIKE 萬用字元
- [x] Usecase：`SharedExpenseService.List` 接篩選條件，讀 ledger 展開付款人別名，有條件時回傳 summary
- [x] Handler：解析與驗證參數（不合法的 `category` / `payer` 回 400），回應帶 `summary`；swagger 註解更新
- [x] 測試：`q` 只比對說明（分類、付款人、付款方式含關鍵字的紀錄不會被比中）；`%`、`_` 照字面比對；條件組合是 AND；summary 跨頁正確、含結算、沒有條件時不帶；軟刪除的紀錄排除；分頁 total 是符合條件的總數
- [x] 若有寫 repository 整合測試，確認真的連到 5435 有執行，不是被跳過
- [x] `go build ./...`、`go test ./...` 通過；`golangci-lint run` 在基準就有 864 項既有問題，本次只新增 lll / fieldalignment 風格項
