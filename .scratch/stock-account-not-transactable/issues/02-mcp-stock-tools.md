# 02 — MCP server：`search_stocks`、`buy_stock`、`sell_stock`（mcp-server）

**What to build:** 在 `packages/mcp-server` 新增三個工具，呼叫既有的 `/accounts/stocks/search|buy|sell`。買賣時扣款／入帳帳戶必填；結果回傳扣款或入帳帳戶與金額、交易後持股、均價、股票帳戶餘額。更新伺服器的說明文字（instructions）和 README。

詳見 spec：`.scratch/stock-account-not-transactable/spec.md`（「MCP／agent」）。

**Lane:** backend（root repo 的 `packages/mcp-server`，和 01 同一條 lane 接力）

**Blocked by:** 01（scope 和路由政策）

**Status:** todo

- [ ] `search_stocks(q, market?)`：需 `account:read`
- [ ] `buy_stock`：`account_id`（既有股票帳戶）或 `stock_symbol` + `stock_market` + `stock_name?`；`shares`、`price_per_share`、`from_account_id`（必填）
- [ ] `sell_stock`：`account_id`、`shares`、`price_per_share`、`to_account_id`（必填）
- [ ] 輸出格式化放在 `stockFormat.ts`，並寫測試（沿用 `*Format.ts` 的寫法）
- [ ] `toolAnnotations`：買賣是寫入、非破壞性；search 唯讀
- [ ] `instructions.ts`：工具群組加「股票（`stock:write`，高權限）」；改寫「Agents can only record EXPENSE…」，說明股票帳戶只能用買賣工具
- [ ] README 工具清單
- [ ] 不帶任何真實金額、帳號（root repo 是 public）
- [ ] mcp-server 的測試和 build 通過
