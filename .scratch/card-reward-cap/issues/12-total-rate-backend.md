# 12 — 總回饋率：計算與 API（後端）

**What to build:** card group（連通分量）、區間內逐筆回饋歸屬、分母／手續費／scope／多幣別分組、`GET /accounts/:id/reward-summary`，並開放給 agent `reward:read`。

詳見 `.scratch/card-reward-cap/spec-total-reward-rate.md`（「同一張卡」「計算」「API」「Testing Decisions」）。

**Blocked by:** None

**Status:** done (backend 88c5c7a)

- [x] domain 純函式（逐筆回饋、card group）+ 單元測試
- [x] usecase + fake repo 測試（spec Testing 全部案例）
- [x] handler + 路由 + swagger 註解 + `AgentScopePolicy`、handler 測試
- [x] build / test（repository 測試確認有跑）/ lint（`--new-from-rev`）
