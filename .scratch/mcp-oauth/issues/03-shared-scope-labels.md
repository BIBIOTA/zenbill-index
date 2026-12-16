# 03 — Shared：scope 白話文案與 agent 徽章文案

**Lane:** shared　**Phase:** 1

**What to build:** 在 `@zenbill/shared` 加入 scope → 白話說明的對照表（標出哪些是寫入、哪些會影響餘額），以及「<暱稱> 的 agent」徽章文案。web 和 App 共用。

**Blocked by:** —

**Status:** done（root 58e42d4；shared 709 tests PASS、agentScopes 19 PASS、tsc clean）
- 匯出：`AGENT_SCOPE_CATALOGUE`、`describeAgentScope`、`splitAgentScopes`、`defaultAgentScopes`、`formatAgentBadge`、`formatAgentTokenKind`
- 第 2 期 scope 已在目錄裡，`issued: false`；未知 scope 一律當寫入，需二次確認
- Web／App 接上 `created_by_agent_token_id` 後，以 `formatAgentBadge` 取代 `AGENT_RECORDED_LABEL`
