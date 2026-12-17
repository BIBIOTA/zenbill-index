# 11 — Skill：credit-card-statement-reconcile 改走 MCP

**Lane:** skills

**What to build:**
- SKILL.md 每一步改用 MCP 工具（見 spec「Skill 改寫」）；刪除所有 `docker exec`／`psql`／`zenbill_prod`
- 刪除 `scripts/reconcile.py`
- 前置檢查：ZenBill MCP 可用且有 `transaction:read`、`transaction:reconcile`、`statement:write`；缺的話停下並告訴使用者 `/mcp` 或 `openclaw mcp login zenbill`
- 刪除流程：遇到 `confirmation_required` 一律把影響轉述給使用者、等同意
- `fetch-statement.md` 不碰 DB，維持
- 在 prod 實跑一張卡的對帳驗收

**Blocked by:** 10

**Status:** todo
