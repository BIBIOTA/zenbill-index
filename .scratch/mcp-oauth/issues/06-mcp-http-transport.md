# 06 — MCP：Streamable HTTP transport

**Lane:** mcp（public）　**Phase:** 1

**What to build:**
- 工具定義跟 transport 拆開；新增 `http` 入口，每個請求建立自己的 API client
- `/.well-known/oauth-protected-resource`
- 401 回應附 `WWW-Authenticate`，403 回應附 `insufficient_scope`
- token 不落地、不寫 log
- Dockerfile
- README 改用代稱、加上 OAuth 安裝範例（Claude Code、OpenClaw、Muse），新增 `SECURITY.md`

**Blocked by:** —（可以先接 `zbat_` 開發，01 完成後再接 OAuth）

- [ ] http transport 測試：401 的形狀、metadata、不同請求的 token 不互相串到
- [ ] 既有 stdio 測試照常通過
- [ ] 過 `check-public-safety.sh`

**Status:** done（root 00bc173，merge 9b89b8f；mcp 50 PASS、typecheck／build OK；Docker image 實測 metadata 與 401 challenge 正確）
- 偏離 spec：backend 回 403 缺 scope 時，`/mcp` 回的是 tool error（文字開頭 `insufficient_scope: …`），不是 HTTP 403。理由：HTTP 403 可能讓 client 重新跳 consent，再要一次使用者刻意取消的 scope
- 依賴 backend：被拒的 token 一律回 401；缺 scope 的訊息維持 `missing required scope`；`ZENBILL_MCP_RESOURCE` 必須等於 `${MCP_PUBLIC_ORIGIN}/mcp`
- 待補：`initialize`、`tools/list` 不會打 backend，過期的 token 要到第一次呼叫工具才會被擋。已請 01 視成本加一個 whoami endpoint
- 第 2 期要同步更新 `http.ts` 的 `AGENT_SCOPES`
