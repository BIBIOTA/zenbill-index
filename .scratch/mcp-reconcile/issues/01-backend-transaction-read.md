# 01 — Backend：`transaction:read` 列出交易

**Lane:** backend

**What to build:**
- 新 scope `transaction:read`（`domain` 常數、OAuth `scopes_supported`、`agent_token issue --scopes` 可簽）
- `AgentScopePolicy` 開放 `GET /transactions`、`GET /transactions/:id`
- `GET /transactions` 支援 `cycle_end`：走 `ListByAccountWithBalanceInDateRangeWithDeferred`，和 App 帳戶頁本期一致；與 `start_date`／`end_date` 擇一，兩個都給回 400
- 回應補齊對帳要的欄位：`has_invoice`、`shared_expense`（帳本名稱、明細 id，沒有為 null）、`created_by_actor`、`updated_by_actor`、`billing_period_deferred`、`target_account_id`；信用卡帳戶的轉入款（`target_account_id` = 本帳戶）要包含在列表裡
- 白名單測試加上兩條路由

**Blocked by:** mcp-oauth 08（prod 上線）

**Status:** done（backend a30ef04；容器內 `./internal/...` 1859 PASS；repository 155 PASS 0 SKIP；lint --new-from-rev 無新問題）
- `GET /transactions?account_id=&cycle_end=` 走 `ListAccountCycle`（本期＋上期延入、排除延到下期）；`cycle_end` 不可搭 `search`／`category_id`／日期參數
- 每筆新增 `has_invoice`（`*bool`，transaction API 一定有）、`shared_expense`（`{ledger_id, ledger_name, expense_id}`）；繳款轉入本來就會列出
- 日期區間必須 `start_date`、`end_date` 都給（只給一個會被忽略，既有行為），MCP 端強制
- 本機 `internal/delivery/http` 測試因 Homebrew opencv 連到被升級掉的 abseil 而 dyld abort，改在 `zenbill_api_dev` 容器內跑
