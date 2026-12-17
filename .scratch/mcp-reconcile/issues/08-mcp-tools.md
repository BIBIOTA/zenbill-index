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

**Status:** done（root 01b4fe8；mcp 81 PASS、typecheck／build OK）
- 新增 `mark_reward_plan`（原本沒有標記工具）；`update_transaction` 加 `benefit_id`；只要回傳的交易仍標延到下期就提醒
- `formatTransaction` 的「by person — read-only」改成「by person」
- 「淨支出 = EXPENSE − INCOME」是 MCP 端自算，未驗證是否等於 App 本期支出，dev 驗收第 2 項要確認
- contract 缺口：batch-defer 不回略過的 id；DELETE 帳單分不出「刪了／本來沒有」；PUT 交易回應沒有 `shared_expense`／`has_invoice`；`cycle_end` 列表的商家／分類名稱靠另外查（缺 scope 顯示 UUID）
