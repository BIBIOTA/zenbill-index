# 06 — 後端：刪除股票買賣紀錄時重算持股，新增 `stock:delete`（後端）

**What to build:** 刪除股票買賣紀錄時，用剩下的紀錄重算持股和均價，股票帳戶的 balance 改成持股 × last_price，現金那邊照舊反向；解析失敗或重算出負數就回 422。新增高權限 scope `stock:delete`：agent 用 `delete_transaction` 刪股票買賣時需要它，並走兩段式確認。

詳見 spec：`.scratch/stock-account-not-transactable/spec.md`（「追加（2026-12-22 第二輪 grilling）」）。

**Lane:** backend

**Blocked by:** 01（同一個 branch 接著做）

**Status:** done

- [x] Domain：解析買賣備註的純函式（`Buy|Sell <n> shares of <symbol> @ <price>`，含「(計入既有持股)」），寫表格測試；重算函式 `ReplayStockTrades(trades) (shares, avgCost, error)`，負持股時回錯誤
- [x] Usecase：`TransactionService.Delete` 偵測到股票買賣時，在同一個 DB transaction 內刪除、重算、更新股票帳戶，現金帳戶照現有邏輯反向
- [x] 解析失敗或負持股 → 422，帶原因（例如「刪除後，<日期> 的賣出會賣超」）
- [x] `domain.ScopeStockDelete = "stock:delete"`，加進 `knownScopes`、`agent_grant_notifier`，設為高權限
- [x] agent 刪除：股票買賣檢查 `stock:delete`（不看 `transaction:reconcile`）；缺權限時訊息寫明缺哪一個；`delete_agent_expense` 一律拒絕股票買賣
- [x] 兩段式確認（沿用 ADR 0007 的 `confirmation_required`／impact_hash）：影響說明列出持股 X→Y、均價 A→B、現金帳戶 ±N
- [x] 測試：刪最後一筆買入、刪中間一筆買入（後面有賣出）、刪賣出、刪「計入既有持股」、刪到持股歸零、賣超被拒、備註解析失敗被拒、agent 缺 scope、兩段式確認
- [x] 整合測試真的連到 5435 並有執行
- [x] `go build`、`go vet`、`go test` 通過（在 dev 容器跑；golangci-lint 跑不動就照實寫）— go1.25 build 的 golangci-lint 跑不動，改以 `go vet`＋`gofmt`
- [x] commit 用 `fix(stocks): ...`（scope 那個 commit 用 `feat(agent): ...`），不 push

**Commits（backend，branch `fix/stock-account-not-transactable`，未 push）:**

- `dbb7f87` fix(stocks): deleting a stock trade recalculates the holding
- `a9d7694` feat(agent): deleting a stock trade needs the stock:delete scope
- `088e877` test(stocks): stock trade replay reads every row of the stock account

**備註:**
- 只有備註以 `Buy `／`Sell ` 開頭、且來源或轉入帳戶是股票帳戶的交易，才算股票買賣、走重算。股票帳戶上其他備註的舊列照原本方式刪除（prod 目前沒有這種列）；但重算時，剩下的列只要有一筆讀不懂就拒絕（422）。
- `DELETE /transactions/:id` 的路由權限不變（`transaction:write` 或 `transaction:reconcile`），`stock:delete` 在 usecase 檢查。所以 agent 要刪股票買賣，需要 `transaction:write`＋`stock:delete`。
- 後端分不出 `delete_agent_expense` 和 `delete_transaction`（同一個 endpoint）。只有 `transaction:write` 的 agent 刪股票買賣會得到 403（缺 `stock:delete`）；「`delete_agent_expense` 一律拒絕股票買賣」要在 MCP 端（issue 07）擋。
- 整合測試：本機連 5435 跑 repository（111 PASS、0 SKIP）；usecase 的 DB 測試（StockService 實際買賣後刪除重算、賣超整筆 rollback）在 dev 容器透過 `ZENBILL_REPOSITORY_TEST_DSN` 連同一個 Postgres，沒有 skip。


## 追加：只有 `stock:delete` 的 token 也能刪股票買賣（使用者選 (a)）

- `AgentScopePolicy`：`DELETE /transactions/:id` 也接受 `stock:delete`（`transaction:write`、`transaction:reconcile`、`stock:delete` 任一即可進入）；`router_agent_test` 的 policy 白名單已同步。
- usecase：只有 `stock:delete` 的 token 只能刪股票買賣（照樣兩段式確認）；刪一般交易回 403，訊息寫明需要 `transaction:write` 或 `transaction:reconcile`。其他規則不變：刪股票買賣一定要 `stock:delete`；`transaction:write` 只能刪 agent 自己記的。
- 上面備註第 2 點（「需要 `transaction:write`＋`stock:delete`」）已不適用。
- Commit：`7578468`
