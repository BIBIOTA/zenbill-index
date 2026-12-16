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
  - [x] 1 授權流程（curl 走一次；Claude Code `/mcp` 待使用者）
  - [x] 2 取消勾選的 scope → `insufficient_scope: missing required scope: transaction:write`
  - [x] 3 撤銷後 `/mcp` 回 401
  - [ ] 4 refresh 重用 → 整個 grant 撤銷並通知
  - [ ] 5 audience 不符被拒
  - [ ] 6 改刪人建的交易回 403（zbat_ 和 OAuth）
  - [x] 7 授權通知寫進 notifications（`AGENT_GRANT_CREATED`）；推播或 email 實際送達待確認
  - [ ] 8 黑名單路由回 403
  - [ ] App：模擬器上的已授權 agent 頁與 deep link
