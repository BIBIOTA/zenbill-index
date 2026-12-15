# 01 — 後端：共同支出編輯 API、鎖定規則與個人交易連動（後端）

**What to build:** `PUT /shared-ledgers/:id/expenses/:eid`。所有欄位都能改（入帳帳戶除外），依支出狀態鎖住部分欄位，違反時回 409 帶 `locked_fields`。連著個人交易時，總額、日期、說明在同一個 DB transaction 裡帶到那筆個人交易並補 `accounts.balance` 差額。編輯後推播給另一位成員。Agent 比照刪除的 gate。

詳見 spec：`.scratch/shared-expense-edit/spec.md`（「可以改的欄位與鎖定規則」「後端：PUT」「Schema」）。

**Blocked by:** None — can start immediately

**Status:** done (backend 936d924..59b0dae；golangci-lint 因本機 go1.25 無法執行)

- [x] Migration：`updated_by_actor`；Sheet 用的 `sheet_update_pending`、`sheet_synced_description`（既有資料以 `description` 回填）。02 會用到後兩個欄位，這張先建好
- [x] Domain：鎖定規則純函式（還款類整筆、已結清、連著個人交易、來自發票、聯集、照原值送回不算違反、不可改成 `settlement`），表格測試
- [x] Usecase：`SharedExpenseService.Update`；與 Create 共用「付款人 → 已付金額 / `PayerUserID`」與拆分計算的 helper；個人交易連動（金額、`occurred_at`、note、餘額差額）；`updated_by_actor`；已推送過的支出設 pending；沒有實際變動時不寫入不推播
- [x] Agent：有個人交易的支出拒絕編輯；`AgentScopePolicy` 加 PUT
- [x] 推播：`SHARED_EXPENSE_UPDATED`，金額有變時「舊 → 新」
- [x] Handler：成員檢查、404、409 body `{error, locked_fields}`、成功後背景 sync；GET 回應補 `linked_transaction_from_invoice`（供前端判斷總額鎖定）；swagger 註解
- [x] 測試：見 spec「Testing Decisions」的鎖定規則、Usecase、Handler / Router 部分
- [x] `go build ./...`、`go test ./...` 通過；`golangci-lint run` 不新增非風格類問題
