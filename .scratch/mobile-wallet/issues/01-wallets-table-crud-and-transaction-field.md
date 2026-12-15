# 01 — 行動支付資料表、預建、CRUD，以及交易與帳戶欄位（後端）

**What to build:** `wallets` 資料表、domain entity 與預建清單常數、repository；migration 為現有使用者預建、註冊時預建（同一個 DB transaction）；`GET/POST/PUT/DELETE /wallets`（GET 帶 `transaction_count`、`plan_count`）；`transactions.wallet_id`、`accounts.default_wallet_id`（FK `ON DELETE SET NULL`），建立和更新時驗證只能引用自己的行動支付，交易回應帶 `wallet`（列表不能有 N+1）。

詳見 spec：`.scratch/mobile-wallet/spec.md`（「資料」「API」）。

**Blocked by:** None — can start immediately

**Status:** done（backend 4499451）。migration 只替還沒有行動支付的使用者預建；agent GET /wallets → account:read；plan_count 暫回 0 留給 02

- [x] migration（含預建，可重複執行）+ domain entity（不 import GORM）+ repository
- [x] `auth_service` 建立使用者時預建
- [x] `/wallets` CRUD + swagger，路由在 `/:id` 之前；重複名稱回 409
- [x] 交易和帳戶的 `wallet_id` / `default_wallet_id` 讀寫；`null` 代表清空；不能引用別人的回 400
- [x] repository 整合測試（確認連 5435）、handler 測試
- [x] `go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`
