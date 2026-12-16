# 04 — Web：consent 頁與已授權的 agent

**Lane:** web　**Phase:** 1

**What to build:**
- `/oauth/consent`：強制重新登入（`auth_time` 在 5 分鐘內）；大字顯示 redirect 網域；陌生 client 警示；scope 可逐項取消勾選；含寫入 scope 時送出前二次確認；client 沒帶 scope 時只預選唯讀
- 設定頁：已授權的 agent 清單和撤銷
- agent 徽章顯示擁有者

**Blocked by:** 01、02、03

**Status:** done（frontend f71ff3c、6a77951；72 PASS、`tsc -b`、vite build OK；Playwright 在 dev 和 mock 上檢查過）
- 只要 02 的 API 形狀沒變，就不用再改。完成後在 dev 實測列表、撤銷和 agent 標記
- 端到端測試等 07：dev 要先設 `ZENBILL_MCP_RESOURCE`、`ZENBILL_OAUTH_ALLOWED_EMAILS`
- magic link 必須在同一個瀏覽器打開才會回到 consent 頁（回跳網址存在 localStorage）；換瀏覽器開的話，要回 agent 那邊重新開始
- 沒有元件測試：repo 用的是 `node --test`，沒有 DOM 環境，所以只測邏輯模組，UI 在瀏覽器上檢查
- 建議：把 `AgentToken`、`CreatedByAgent` 型別搬到 `@zenbill/shared` 給 05 共用（目前在 `frontend/src/lib/agentTokens.ts`、`agentActor.ts`）
