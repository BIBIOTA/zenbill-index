# 05 — App：已授權的 agent 清單與徽章

**Lane:** app　**Phase:** 1

**What to build:** 設定頁的已授權 agent 清單（名稱、kind、scopes、最後使用時間、撤銷），以及徽章顯示擁有者。通知點進來直接打開這個清單。

**Blocked by:** 02、03

**Status:** done（app ed48e2c；123 PASS；tsc 前後都是 123 個錯誤（基準值本來就有）、沒有新增；`expo export` android OK）
- 新增 `/settings/agents`、`lib/notificationRoute.ts`（`agent_tokens` 導到 `/settings/agents`；推播和 App 內的通知列表都改用它）、`AgentBadge` 改成用 `agentTagLabel`
- 沒在模擬器上跑過、deep link 也沒在裝置上測 → 07 驗收時補
- 共用套件的 `NotificationType` 已補上三種新通知類型（root，coordinator）
