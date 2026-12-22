# 01 — 後端：股票帳戶不能記一般交易，開放 agent 買賣（後端）

**What to build:** 股票帳戶不能出現在一般交易、共同支出付款帳戶、商家預設帳戶、TPASS 連結帳戶，一律回 422；`StockService` 的扣款／入帳帳戶也不能是股票帳戶。新增高權限 scope `stock:write`，讓 agent 能呼叫買賣 API（扣款／入帳帳戶必填），`search` 只需 `account:read`。

詳見 spec：`.scratch/stock-account-not-transactable/spec.md`（「後端：拒絕股票帳戶」「MCP／agent」）。

**Lane:** backend（`backend/` 是獨立 repo）

**Blocked by:** None — can start immediately

**Status:** todo

- [ ] Domain：可記帳判斷（例如 `Account.IsTransactable()`）＋表格測試；共用的錯誤（例如 `ErrStockAccountNotTransactable`）
- [ ] `TransactionService.Create/Update`：`account_id`／`target_account_id` 是股票帳戶 → 錯誤，餘額不變；handler 對應 422
- [ ] `SharedExpenseService`：付款帳戶是股票帳戶 → 422
- [ ] 商家建立／更新：`default_account_id` 是股票帳戶 → 422
- [ ] TPASS：`linked_account_id` 是股票帳戶 → 422
- [ ] `checkStockCashAccount`：扣款／入帳帳戶是股票帳戶 → 錯誤（App 的 API 也適用）
- [ ] `domain.ScopeStockWrite = "stock:write"`，加進 `knownScopes`、`agent_grant_notifier`，並標記為高權限
- [ ] `AgentScopePolicy`：buy／sell → `stock:write`；search → `account:read`；更新 router 那段「stocks stay unreachable」註解
- [ ] agent 呼叫 buy／sell 沒帶 `from_account_id`／`to_account_id` → 422（App 不受影響）
- [ ] agent 的 transaction 錯誤（`transaction_agent.go`）碰到股票帳戶時，訊息寫明「股票帳戶只能用 buy_stock／sell_stock 變動；請換一個帳戶」
- [ ] HTTP 測試：`stock:write` 可買賣、只有 `transaction:write` 回 403、agent 缺扣款帳戶 422、search 只需 `account:read`
- [ ] Repository 整合測試確認真的連到 5435 並有執行（export `ZENBILL_DB_PASSWORD`）
- [ ] `go build ./...`、`go test ./...` 通過；`golangci-lint run --new-from-rev=<分支起點>` 沒有新問題
