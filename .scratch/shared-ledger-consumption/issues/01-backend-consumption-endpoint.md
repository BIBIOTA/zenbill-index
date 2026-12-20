# 01 — 後端：`GET /shared-ledgers/:id/consumption`（後端）

**What to build:** 新增一個 API，回傳某個月（`month=YYYY-MM`）或累計（不帶 `month`）的雙方共同消費：`{month, owner_amount, partner_amount, total_amount, expense_count, first_month}`。共同消費是分攤額（`owner_amount`／`partner_amount`）的加總，不論誰付錢；已結清的照算，排除 `category='settlement'` 與軟刪除；月份依 `date` 欄位。`first_month` 是最早一筆非 settlement、未刪除支出的月份，沒有支出時為 `null`，不受 `month` 影響。

詳見 spec：`.scratch/shared-ledger-consumption/spec.md`（「計算規則」「後端」）。

**Blocked by:** None — can start immediately

**Status:** done (backend 8503ffd、4336fbf、ed63cb1)

- [x] Domain：`ParseConsumptionMonth`（驗證 `YYYY-MM`，回傳 `[start, end)`）與結果型別，有表格測試（跨年、`2026-13`、`2026-00`、`2026-1`、`26-12`、`abc`）
- [x] Repository：期間加總（owner／partner／筆數）與最早支出日期，兩者都排除 settlement 與軟刪除
- [x] Usecase：`SharedExpenseService.GetConsumption(ctx, ledgerID, month *string)`
- [x] Handler＋路由：成員檢查；`month` 格式錯誤回 400、空字串當成沒帶；swagger 註解
- [x] `AgentScopePolicy` 加 `"GET " + ledgers + "/:id/consumption": {domain.ScopeSharedLedgerRead}`，並有 agent token 存取測試
- [x] 測試：付款人不影響結果；已結清有算、settlement 和軟刪除沒算；月份邊界（月底有算、下月 1 日沒算）；累計等於各月相加；`first_month` 的規則；不混入其他帳本
- [x] Repository 整合測試確認真的連到 5435 並有執行（export `ZENBILL_DB_PASSWORD`），不是 skip 後回報 ok
- [x] `go build ./...`、`go test ./...` 通過；`golangci-lint run --new-from-rev=<分支起點>` 沒有新問題
