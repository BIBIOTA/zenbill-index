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
