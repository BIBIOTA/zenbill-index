# 12 — Skill：credit-card-statement-import 改走 MCP（互動與排程）

**Lane:** skills

**What to build:**
- `statement.py`：刪除 `accounts`、`estimate`、`upsert`、`batch`、`notify` 與所有 psql；保留 `cycle`、`combined`、`self-test` 等純計算，輸出符合 `save_statements` 參數的 batch JSON
- `unattended.py`：狀態機改成「agent 呼叫 `save_statements`（`idempotency_key` = 附件 key 衍生的固定 UUID）→ 標 `imported`」；`notification_status` 欄位移除（通知由後端在同一個呼叫裡處理）；409 對應 `manual_conflict`；401／`insufficient_scope` 對應 `retryable_error` + `MCP_UNAVAILABLE`
- 首次部署用 `dry_run=true` 取代 `--rollback`
- SKILL.md 互動與排程兩段同步改寫；`tests/` 改成不需要 DB
- 排程的 OpenClaw 重新授權，勾選 `statement:read`、`statement:write`
- 在 prod 實跑一次互動匯入、一次排程匯入

**Blocked by:** 10

**Status:** todo
