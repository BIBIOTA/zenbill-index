# 07 — dev 環境與驗收

**Lane:** infra　**Phase:** 1

**What to build:**
- 在 `docker-compose.dev.yml` 加入 mcp-dev 容器，port 綁 127.0.0.1
- 用 `tailscale serve` 開一個 https port；dev 的 AS issuer 和 resource 設成 `<dev-mcp-host>`
- 用 Claude Code 跑完 spec「驗收清單」第 1–8 項，結果記在本檔

**Blocked by:** 01、02、04、06

**Note（01 完成後）：** `.env.dev` 要設 `ZENBILL_MCP_RESOURCE=https://<dev-mcp-host>/mcp`、`ZENBILL_OAUTH_ALLOWED_EMAILS`；沒設的話所有 `zboa_` 都會被拒、沒有人能授權。mcp 容器的 `MCP_PUBLIC_ORIGIN` 必須跟 resource 的 origin 一致。
