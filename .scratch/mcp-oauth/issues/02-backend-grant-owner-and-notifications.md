# 02 — Backend：grant 擁有者標記與授權通知

**Lane:** backend　**Phase:** 1

**What to build:**
- `transactions`、`shared_expenses` 新增 `created_by_agent_token_id`；API 回傳 agent 擁有者的暱稱，給徽章顯示
- 授權成功、refresh 重用導致撤銷時，通知 grant 擁有者；grant 帶 `shared_expense:write` 時也通知同一帳本的其他成員
- 「已授權的 agent」API：列出（含 `static`）和撤銷，只開放 user session，agent token 不能呼叫

**Blocked by:** 01

**Note（01 完成後）：** 通知接上 `OAuthService.WithNotifier(OAuthGrantNotifier)`：新 grant 和 refresh 重用導致撤銷時都會觸發。
