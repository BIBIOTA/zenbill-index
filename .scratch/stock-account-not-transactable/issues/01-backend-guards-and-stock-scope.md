# 01 — 後端：股票帳戶不能記一般交易，開放 agent 買賣（後端）

**What to build:** 股票帳戶不能出現在一般交易、共同支出付款帳戶、商家預設帳戶、TPASS 連結帳戶，一律回 422；`StockService` 的扣款／入帳帳戶也不能是股票帳戶。新增高權限 scope `stock:write`，讓 agent 能呼叫買賣 API（扣款／入帳帳戶必填），`search` 只需 `account:read`。

詳見 spec：`.scratch/stock-account-not-transactable/spec.md`（「後端：拒絕股票帳戶」「MCP／agent」）。

**Lane:** backend（`backend/` 是獨立 repo）

**Blocked by:** None — can start immediately

**Status:** done

- [x] Domain：可記帳判斷（例如 `Account.IsTransactable()`）＋表格測試；共用的錯誤（例如 `ErrStockAccountNotTransactable`）
- [x] `TransactionService.Create/Update`：`account_id`／`target_account_id` 是股票帳戶 → 錯誤，餘額不變；handler 對應 422
- [x] `SharedExpenseService`：付款帳戶是股票帳戶 → 422
- [x] 商家建立／更新：`default_account_id` 是股票帳戶 → 422
- [x] TPASS：`linked_account_id` 是股票帳戶 → 422
- [x] `checkStockCashAccount`：扣款／入帳帳戶是股票帳戶 → 錯誤（App 的 API 也適用）
- [x] `domain.ScopeStockWrite = "stock:write"`，加進 `knownScopes`、`agent_grant_notifier`，並標記為高權限
- [x] `AgentScopePolicy`：buy／sell → `stock:write`；search → `account:read`；更新 router 那段「stocks stay unreachable」註解
- [x] agent 呼叫 buy／sell 沒帶 `from_account_id`／`to_account_id` → 422（App 不受影響）
- [x] agent 的 transaction 錯誤（`transaction_agent.go`）碰到股票帳戶時，訊息寫明「股票帳戶只能用 buy_stock／sell_stock 變動；請換一個帳戶」
- [x] HTTP 測試：`stock:write` 可買賣、只有 `transaction:write` 回 403、agent 缺扣款帳戶 422、search 只需 `account:read`
- [x] Repository 整合測試確認真的連到 5435 並有執行（export `ZENBILL_DB_PASSWORD`）
- [x] `go build ./...`、`go test ./...` 通過；`golangci-lint run --new-from-rev=<分支起點>` 沒有新問題（lint 跑不動，見備註）

**Commits（backend，branch `fix/stock-account-not-transactable`，未 push）:**

- `d0578b8` fix(transactions): refuse stock accounts in ordinary transactions
- `10ee893` fix(stocks): the cash account of a stock trade cannot be a stock account
- `1fba025` feat(agent): let agents buy and sell stock with the stock:write scope
- `859443e` fix(shared-expense): refuse stock accounts as payment or receiving account
- `a3821c5` fix(merchants): a merchant's default account cannot be a stock account
- `356432a` fix(tpass): linking a TPASS card to a stock account answers 422

**備註:** 結清應收款（settle／settle-all）的入帳帳戶沒有經過 `TransactionService`，已在 `SharedExpenseService.checkOwnReceiveAccount` 一併擋下（422）。golangci-lint 安裝版是 go1.25 build，跑不動 go1.26 的 backend，改以 `go vet ./...`＋`gofmt` 檢查。


## 追加（2026-12-22，使用者同意）

- [x] 股票買賣的幣別檢查：扣款／入帳帳戶幣別必須和股票帳戶相同（新建時 TW→TWD、US→USD），否則 422 並寫明兩邊幣別；不換匯，App 和 agent 都適用 — `dd77d71`
- [x] 股票買賣看得出原因的拒絕改回 422：持股不足、`account_id` 不是股票帳戶；找不到／別人的股票帳戶維持 404 — `62ccb18`
- [x] 信用卡 `auto_pay_from_id`（建立、更新帳戶）不能是股票帳戶，422 — `4997906`

**未做:** 刪除股票買賣產生的交易時反向調整持股（不在這次追加的三項內，需另開）。
