# 04 — Backend：`statement:read`／`statement:write` 與整批寫入

**Lane:** backend

**What to build:**
- 新 scope `statement:read`、`statement:write`；白名單開放 `GET …/statements/latest-closed`、`GET/PUT/DELETE …/statements/:cycle_end`、新路由 `PUT /statements/batch`
- migration：`credit_card_statements.created_by_agent_token_id`（nullable）；`source` 新增 `agent`（Swagger enum 同步）
- agent 寫入時 `source = agent`；覆蓋或刪除 `source = manual` 的帳單走 03 的兩段式（影響＝新舊數字對照）
- `PUT /statements/batch`：
  - 多列，同一個 DB transaction，全有或全無
  - 任一列碰到 manual 且沒帶 `confirm` → 409 附每列對照
  - 帳戶非本人、非信用卡、`cycle_end` 不是結帳日 → 整批 400
  - `dry_run=true`：完整驗證後 rollback
  - 回應每列附 `estimated_amount_due`、`diff`
  - `idempotency_key`：成功後冪等建立一則 `CREDIT_CARD_STATEMENT_IMPORTED` 通知（彙整本批），best-effort 推播；重送同一 key 不重複通知，通知失敗不影響寫入
- user session 也可以用 batch（App 不一定要用）

**Blocked by:** 03

**Status:** done（backend 30d2a3c；容器內 `./internal/...` 全綠；repository 103 PASS 0 SKIP；lint 0）
- migration `20261217_add_credit_card_statement_agent.sql` 已套到 zenbill_dev；prod 由 `cmd/migrate`（AutoMigrate + `AgentAttributionForeignKeysSQL`）處理，上線時要確認
- `statement:write` 也能讀（AnyOf）；batch 上限 50 列；`dry_run`、`confirm`、`idempotency_key`（通知 id 由 user+key 衍生、`ON CONFLICT DO NOTHING`）
- 沒有先寫失敗測試；沒在 dev API 實打 batch（登入需要帳號 email，被隱私外掛擋下），留給驗收；Swagger JSON 未重新產生
