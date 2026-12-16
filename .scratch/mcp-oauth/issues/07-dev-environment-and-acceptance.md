# 07 — dev 環境與驗收

**Lane:** infra　**Phase:** 1

**What to build:**
- 在 `docker-compose.dev.yml` 加入 mcp-dev 容器，port 綁 127.0.0.1
- 用 `tailscale serve` 開一個 https port；dev 的 AS issuer 和 resource 設成 `<dev-mcp-host>`
- 用 Claude Code 跑完 spec「驗收清單」第 1–8 項，結果記在本檔

**Blocked by:** 01、02、04、06

**Note（01 完成後）：** `.env.dev` 要設 `ZENBILL_MCP_RESOURCE=https://<dev-mcp-host>/mcp`、`ZENBILL_OAUTH_ALLOWED_EMAILS`；沒設的話所有 `zboa_` 都會被拒、沒有人能授權。mcp 容器的 `MCP_PUBLIC_ORIGIN` 必須跟 resource 的 origin 一致。

**Progress 2026-12-16（coordinator）**
- 架設：mcp-dev 容器（backend f-branch compose，綁 127.0.0.1:3030）；vite（本機跑，`--host 127.0.0.1`）代理 `/mcp`、`/.well-known/*`、`/oauth/*`、`/api`；`tailscale serve --https=8445` → vite。dev origin = `https://<dev-mcp-host>:8445`
- frontend-dev 容器 build 失敗（pnpm install），所以 dev web 不走 Docker、改成本機跑 vite
- curl smoke（DCR → authorize → consent 登入 → decision 只勾兩個 scope → token → `/mcp`）：
  - [x] 1 授權流程：curl 走一次；使用者在 Claude Code 跑 `/mcp` 登入成功，`list_accounts`、`list_shared_ledgers` 透過 OAuth 正常回應
  - [x] 2 取消勾選的 scope → `insufficient_scope: missing required scope: transaction:write`
  - [x] 3 撤銷後 `/mcp` 回 401
  - [x] 4 refresh 重用：換新時拿到不同的 refresh token；舊的再拿來用回 `invalid_grant`，新的 access token 也跟著失效（401），並寫入 `AGENT_GRANT_REVOKED` 通知
  - [x] 5 audience 不符：用外部 resource 去 authorize，回 `invalid_target` redirect；refresh 時帶外部 resource 回 400 `invalid_target`（API 層的 audience 檢查由 01 的單元測試涵蓋）
  - [x] 6 改刪人建的交易：OAuth（Claude Code 的 `update_agent_expense`、`delete_agent_expense`）和臨時簽發的 `zbat_` 都回 403 並附可轉述的訊息；臨時的 `zbat_` 已撤銷
  - [x] 7 授權通知寫進 notifications（`AGENT_GRANT_CREATED`）；推播或 email 實際送達待確認
  - [x] 8 黑名單路由：帶全 scope 的 OAuth token 打 `/einvoice/credentials`（GET／POST／DELETE）、刪除帳戶、建立帳本、`/agent-tokens`、`/oauth/authorize/decision`，全部回 403
  - [ ] App：模擬器上的已授權 agent 頁與 deep link

- 驗收用的 grant（smoke-test、acceptance）都已撤銷；Claude Code 的 grant 保留
- 待做：推播或 email 是否實際送達；App 在模擬器上的已授權 agent 頁與 deep link
- [x] App（Pixel_7 模擬器，debug 殼 + feature 分支的 Metro）：`zenbill://settings/agents` 直接開到已授權 agent 頁；清單顯示 OAuth 和手動簽發兩種，scope 是白話標籤，已撤銷的灰掉並顯示撤銷時間；三種新通知文案正確，點「已撤銷 agent 授權」會跳到已授權 agent 頁
- 沒測：真的推播送達（dev 模擬器沒有 Expo push token）、App 上的撤銷按鈕（不想撤掉使用者真實的 token；撤銷已在 API 和 web 測過）、agent 標記的實機畫面（要在共同帳本寫入再刪除，會連動 Google Sheet；由單元測試涵蓋）
