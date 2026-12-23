# 07 — 前端與 MCP：`stock:delete` 目錄、刪除文案、MCP 說明（shared＋web＋app＋mcp-server）

**What to build:** shared 的 `agentScopes.ts` 加 `stock:delete`；App 和 Web 刪除股票交易前的警告改成「會一併調整持股和均價，並退回或扣回扣款帳戶的金額」，後端回 422 時顯示原因；MCP 的 `delete_transaction` 說明、instructions、README 加上 `stock:delete`。

詳見 spec：「追加（2026-12-22 第二輪 grilling）」。

**Lane:** shared → web → app；mcp-server

**Blocked by:** 06（scope 名稱已定，可先做；驗證要等 06）

**Status:** done（root `d3a86bc` shared、`25da303` mcp；frontend `a2d9930`；app `e65a9ba`；未 push）

- [x] Shared：`stock:delete`（label「刪除股票買賣紀錄」、說明照 spec、`isWrite`／`affectsBalance`／`issued`／`elevated` 都是 true），更新測試；`fix(shared)` — `d3a86bc`。另加 `STOCK_TRADE_DELETE_WARNING`、`stockTradeDeleteErrorMessage`（422 →「無法刪除：<後端原因>」，其他 →「刪除失敗：<訊息>」）給 web／App 共用，先寫測試
- [x] Web `StockTransactionDetail`：改警告文案；422 時顯示後端給的原因；`fix(...)` — frontend `a2d9930`；`npm test` 76 pass、`npm run build` OK
- [x] App `StockTransactionDetail`：同上；`fix(...)`，用 `expo export` 驗證 — app `e65a9ba`；`expo export --platform android` OK，tsc 125（沒增加）
- [x] MCP：`delete_transaction` 說明加上股票買賣需要 `stock:delete` 並走兩段式；instructions 和 README 補 `stock:delete`；`feat(mcp)` 或 `docs(mcp)` — `25da303`；也把 `stock:write`、`stock:delete` 加進 `AGENT_SCOPES`（scopes_supported）；測試 114 pass、build OK
- [x] 不 push
