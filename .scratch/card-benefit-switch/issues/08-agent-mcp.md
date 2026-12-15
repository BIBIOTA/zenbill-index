# 08 — `reward:write` 與 MCP 工具

**What to build:** `ScopeRewardWrite`、`AgentScopePolicy` 更新（方案不可 DELETE；agent 只能刪自己記的切換）；MCP 工具：`create_reward_plan`、`update_reward_plan`、`list_reward_plans`、`list_merchant_groups`、`create_merchant_group`、`update_merchant_group`、`list_benefit_sets`、`create_benefit_set`、`update_benefit_set`、`record_benefit_switch`、`delete_benefit_switch`、`get_reward_recommendations`。

詳見 spec「Agent／MCP」。

**Blocked by:** 02、04

**Status:** done（2026-12-01 發布；OpenClaw 已套用）

- [x] scope policy 測試（含 `TestRouter_Agent_DefaultDenyCoversRoutesTheHarnessNeverRegistered`）
- [x] MCP build／test
- [x] OpenClaw：toolFilter 加 6 個（查方案／群組／權益組、記與刪切換、刷哪張；建立／修改類不給）、兩份 skill 補用法；token 重簽為 openclaw-receipt-import-v2（加 reward:write，到 2027-11-15），舊的已撤銷；備份 ~/.openclaw/backups/benefit-switch-20261201
- [x] 發布時：`packages/mcp-server` 要 `npm run build`（dist 未覆寫，OpenClaw 在用）
- [x] 決定：agent 不開放 `PUT /merchants/:id`（使用者 12-01 確認；改群組成員從群組那側做）
