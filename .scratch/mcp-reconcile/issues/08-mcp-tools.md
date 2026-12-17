# 08 — MCP：對帳與帳單工具

**Lane:** mcp

**What to build:**
- 新工具：`list_transactions`、`get_transaction`、`update_transaction`、`delete_transaction`、`set_billing_deferred`、`create_card_income`、`mark_reward_plan`、`get_statement`、`save_statements`、`delete_statement`（參數見 spec「MCP 工具」表）
- `update_agent_expense`／`delete_agent_expense` 保留為別名，說明改成「請改用 update_transaction／delete_transaction」
- `list_transactions`：每頁 100 筆、最多 20 頁，截斷時明說；輸出標出發票、共同支出、延到下期、agent 建立／修改
- `delete_transaction`／`save_statements`／`delete_statement` 收到 `confirmation_required`：原樣列出 `impacts[].message` 和 `impact_hash`，工具說明明確禁止未經使用者同意帶 `confirm` 重送
- `update_transaction` 回應：這筆仍標著延到下期時附提醒
- README：能／不能表、scope 表、工具表、錯誤訊息表更新；過 `check-public-safety.sh`

**Blocked by:** 01、02、03、04

**Status:** todo
