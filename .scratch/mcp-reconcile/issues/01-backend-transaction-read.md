# 01 — Backend：`transaction:read` 列出交易

**Lane:** backend

**What to build:**
- 新 scope `transaction:read`（`domain` 常數、OAuth `scopes_supported`、`agent_token issue --scopes` 可簽）
- `AgentScopePolicy` 開放 `GET /transactions`、`GET /transactions/:id`
- `GET /transactions` 支援 `cycle_end`：走 `ListByAccountWithBalanceInDateRangeWithDeferred`，和 App 帳戶頁本期一致；與 `start_date`／`end_date` 擇一，兩個都給回 400
- 回應補齊對帳要的欄位：`has_invoice`、`shared_expense`（帳本名稱、明細 id，沒有為 null）、`created_by_actor`、`updated_by_actor`、`billing_period_deferred`、`target_account_id`；信用卡帳戶的轉入款（`target_account_id` = 本帳戶）要包含在列表裡
- 白名單測試加上兩條路由

**Blocked by:** mcp-oauth 08（prod 上線）

**Status:** todo
