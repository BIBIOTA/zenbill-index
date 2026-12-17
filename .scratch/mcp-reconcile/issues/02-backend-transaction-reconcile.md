# 02 — Backend：`transaction:reconcile` 修改人建交易、回饋收入、延到下期、方案標記

**Lane:** backend

**What to build:**
- 新 scope `transaction:reconcile`
- `UpdateAs`：agent 帶 `transaction:reconcile` 時可改人建交易；交易類型、`target_account_id`、`invoice_id` 有變動一律 403（訊息可轉述）。`updated_by_actor = agent`，`created_by_actor` 不變
- `CreateAs`：`type = INCOME` 需要 `transaction:reconcile`，且帳戶是 `CREDIT`、分類必填且是收入分類、不得帶 `invoice_id`／`wallet_id`／`target_account_id`
- `PATCH /transactions/batch-defer` 開給 `transaction:reconcile`；寫入時記 `updated_by_actor = agent`
- 方案標記：`transaction:reconcile` 可標記任何交易；只有 `reward:mark` 時規則不變
- `AgentScopePolicy`：同一路由接受多個 scope 其中之一（`PUT /transactions/:id` 接受 `transaction:write` 或 `transaction:reconcile`），scope guard 需要支援「任一」
- 只有 `transaction:write` 的既有行為完全不變（ADR 0005 測試全綠）

**Blocked by:** 01

**Status:** done（backend e8a3b20；容器內 `./internal/...` 全綠；repository 100 PASS 0 SKIP；lint 0）
- `ScopePolicy` 值改成 `AnyOf`，錯誤訊息列出替代 scope；權限以 `usecase.Caller{Actor, CanReconcile}` 傳進 usecase
- reconcile 是 transaction 寫入的超集（可新增 EXPENSE、改刪 agent 建的列）；`similar`、`categories` 仍需 write
- 額外的 403：INCOME 移到非信用卡帳戶、reconcile 下新增 TRANSFER；改分類要是本人的
- 刪人建交易仍 403，掛點在 `DeleteAs` 的 `TODO(mcp-reconcile issue 03)`
