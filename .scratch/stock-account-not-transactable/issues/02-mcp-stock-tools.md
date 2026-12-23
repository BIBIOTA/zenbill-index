# 02 — MCP server：`search_stocks`、`buy_stock`、`sell_stock`（mcp-server）

**What to build:** 在 `packages/mcp-server` 新增三個工具，呼叫既有的 `/accounts/stocks/search|buy|sell`。買賣時扣款／入帳帳戶必填；結果回傳扣款或入帳帳戶與金額、交易後持股、均價、股票帳戶餘額。更新伺服器的說明文字（instructions）和 README。

詳見 spec：`.scratch/stock-account-not-transactable/spec.md`（「MCP／agent」）。

**Lane:** backend（root repo 的 `packages/mcp-server`，和 01 同一條 lane 接力）

**Blocked by:** 01（scope 和路由政策）

**Status:** done

- [x] `search_stocks(q, market?)`：需 `account:read`
- [x] `buy_stock`：`account_id`（既有股票帳戶）或 `stock_symbol` + `stock_market` + `stock_name?`；`shares`、`price_per_share`、`from_account_id`（必填）
- [x] `sell_stock`：`account_id`、`shares`、`price_per_share`、`to_account_id`（必填）
- [x] 輸出格式化放在 `stockFormat.ts`，並寫測試（沿用 `*Format.ts` 的寫法）
- [x] `toolAnnotations`：買賣是寫入、非破壞性；search 唯讀
- [x] `instructions.ts`：工具群組加「股票（`stock:write`，高權限）」；改寫「Agents can only record EXPENSE…」，說明股票帳戶只能用買賣工具
- [x] README 工具清單
- [x] 不帶任何真實金額、帳號（root repo 是 public）
- [x] mcp-server 的測試和 build 通過

**Commit（root repo，branch `fix/stock-account-not-transactable`，未 push）:**

- `b376000` feat(mcp): search, buy and sell stock from the MCP server

**備註:**

- `search_stocks` 不給 `market` 時同時查 TW 和 US（後端 search 的 `market` 是必填）。
- 後端 buy 一律要求 `stock_symbol`／`stock_market`；`buy_stock` 只給 `account_id` 時，工具先讀該帳戶補上代號與市場（需 `account:read`）。
- 沒給 `account_id` 卻買已持有的代號時，工具會拒絕並指出既有股票帳戶（後端會另建一個新的股票帳戶，持股被拆開）。讀不到帳戶清單時不擋。
- `list_accounts` 的股票帳戶多顯示持股、代號、均價，方便 `sell_stock` 選帳戶。
- 扣款／入帳帳戶幣別和股票不同時，回應附提醒（後端不換匯，直接以同一數字加減）。

