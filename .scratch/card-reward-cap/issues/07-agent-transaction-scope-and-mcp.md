# 07 — Agent 個人交易 scope 與 MCP 工具（後端 + `packages/mcp-server`）

**What to build:** `transactions.created_by_actor/updated_by_actor`；scope `transaction:write`（只新增 EXPENSE、只改刪 agent 建的）、`account:read`、`merchant:write`、`reward:read`、`reward:mark`；MCP 工具（list_accounts、list/create_merchant、list_categories、find_similar_transactions、create_expense、update/delete_agent_expense、list_reward_progress、get_reward_plan_progress）。補一份 ADR：agent 可寫個人交易的限縮條件。

詳見 spec：「Agent scope 與 MCP」。

**Blocked by:** 02（country_override）、03（reward 工具）；交易 scope 部分可先做

**Status:** done (backend 4802e46；root fea98d3、d51f9ff；frontend 5287411；app 7b9d578)

- [x] migration + 寫入走既有 transaction usecase（balance 同 DB transaction）
- [x] scope 閘門 + 403 測試（spec Testing「Agent scope」）
- [x] MCP 工具 + 說明文字
- [x] `docs/adr/0005-agent-may-write-own-expenses-only.md`
- [x] App/Web 交易列表顯示 agent 徽章（沿用 shared expense 的元件）
