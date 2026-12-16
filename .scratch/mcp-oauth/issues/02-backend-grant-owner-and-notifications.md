# 02 — Backend：grant 擁有者標記與授權通知

**Lane:** backend　**Phase:** 1

**What to build:**
- `transactions`、`shared_expenses` 新增 `created_by_agent_token_id`；API 回傳 agent 擁有者的暱稱，給徽章顯示
- 授權成功、refresh 重用導致撤銷時，通知 grant 擁有者；grant 帶 `shared_expense:write` 時也通知同一帳本的其他成員
- 「已授權的 agent」API：列出（含 `static`）和撤銷，只開放 user session，agent token 不能呼叫

**Blocked by:** 01

**Note（01 完成後）：** 通知接上 `OAuthService.WithNotifier(OAuthGrantNotifier)`：新 grant 和 refresh 重用導致撤銷時都會觸發。

**Status:** done（backend c15ed21；repository 98 PASS 0 SKIP；容器內 http／usecase／domain `-count=1` 全綠；dev 實打 `GET /api/v1/agent-tokens` 形狀正確，錯誤 token 回 401）
- API 形狀與 04 約定一致。唯一差異：`DELETE` 回應裡的 `client_name` 一律是 null，UI 要顯示的話重新抓一次列表
- `owner_nickname`：共同支出用帳本裡的別名或 `partner_name`；個人交易一律 null（`User` 沒有暱稱欄位）
- 通知走 `NotificationService.Notify`：寫入 in-app 通知，有 push token 就發 Expo push，沒有就改寄 email。三種新類型：`AGENT_GRANT_CREATED`、`SHARED_LEDGER_AGENT_GRANTED`、`AGENT_GRANT_REVOKED`。全部非同步送出，不會卡住 token endpoint
- **05 要做：** `app/app/_layout.tsx` 的 `handleNotificationData` 要新增 `resource_type: "agent_tokens"` 這個 case，導到 `/settings/agents`
- 新增 `agent_tokens.oauth_redirect_uri`（記住使用者實際同意的那個 redirect）
- 沒做：Swagger 沒重新產生；沒在 dev 跑 OAuth 授權到推播的完整流程（等 07）
