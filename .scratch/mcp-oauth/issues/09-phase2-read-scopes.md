# 09 — 第 2 期：唯讀範圍擴充

**Lane:** backend + mcp　**Phase:** 2

**What to build:**
- 新 scope：`transaction:read`（含 `GET /transactions/:id` 的權益判定來源）、`invoice:read`、`statement:read`（不含 PDF 與密碼）、`tpass:read`、`stock:read`
- `AgentScopePolicy` 白名單測試同步更新，MCP 加上對應工具，consent 文案（03）同步更新
- 在 dev 跑驗收後才上 prod

**Blocked by:** 08

**Note（2026-12-16）：** `transaction:read`、`statement:read` 改由 `.scratch/mcp-reconcile/` 交付（issue 01、04）；本 issue 只剩 `invoice:read`、`tpass:read`、`stock:read`。
