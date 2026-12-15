# 02 — 後端：篩選選項 API（後端）

**What to build:** 新增 `GET /shared-ledgers/:id/expense-filters`，回傳 `{partner_payment_methods: string[]}`：這個帳本未刪除的支出中，`partner_payment_method` 非空的 distinct 值，依字母排序。需要帳本成員身分；加進 `AgentScopePolicy`，scope 是 `ScopeSharedLedgerRead`。

選項刻意取自帳本實際出現過的值，不用 Sheet 的「付款方式」分頁，原因見 spec。

詳見 spec：`.scratch/shared-ledger-expense-search/spec.md`（「後端：篩選選項」）。

**Blocked by:** None — can start immediately（和 01 在同一條 backend lane，接在 01 後面做即可）

**Status:** done (backend b170572)

- [x] Repository：取這個帳本 distinct 的非空 `partner_payment_method`（排除軟刪除），有排序
- [x] Usecase 與 handler、路由 `GET /shared-ledgers/:id/expense-filters`，檢查帳本成員身分，swagger 註解
- [x] `AgentScopePolicy` 加上這條路由（`ScopeSharedLedgerRead`）
- [x] 測試：只回傳這個帳本的值；排除空字串、NULL、軟刪除；去重、排序；非成員回 403；agent token 帶 read scope 可以存取，沒有 scope 被擋（沿用 `router_agent_*_test.go` 的 harness）
- [x] `go build ./...`、`go test ./...`、`golangci-lint run` 通過
