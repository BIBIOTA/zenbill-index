# 08 — prod 上線

**Lane:** infra　**Phase:** 1

**What to build:**
- Cloudflare Tunnel 新增 `<mcp-host>` 子網域，nginx 依路由分流
- WAF 規則：`/oauth/token`、`/oauth/register` 依 IP 做 rate limit；`/mcp` 只收帶 Bearer 的請求
- 部署前先 `df`，並把四個 repo 切回 master/main
- 部署後用 Muse Code 和 OpenClaw 實際接一次，Muse 消費者 App 能接就順便試

**Blocked by:** 05、07
