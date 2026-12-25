# 01 — 資料模型與 domain（歸屬、且／或、點數種類、收款支付）

**What to build:** migration（`reward_plans.owner_type/designation_mode/point_type_id`、`reward_plan_owner_wallets`、`reward_plan_bound_accounts`、`reward_point_types`、`merchant_accepted_wallets`、`merchant_group_accepted_wallets`、`accepted_wallets_set`）與 GORM model；domain 純函式：歸屬驗證、`designates` 的 all 模式、支付回饋方案的歸屬判斷、`CardGroup` 排除支付回饋方案、`PointValue`、`AcceptedWallets`。TDD：先寫表格測試。

詳見 spec：`.scratch/card-wallet-reward/spec.md`（「資料模型」「Domain」前半）。

**Blocked by:** —

**Status:** done（backend 379302b；domain 約 68 個子案例、repository 33 PASS 0 SKIP）

- [x] migration（`backend/migrations/2026xxxx_add_wallet_reward_plans.sql`）與 model
- [x] 歸屬驗證
- [x] `designation_mode` any／all
- [x] 支付回饋方案的歸屬判斷（含限定綁定卡）
- [x] `CardGroup` 只看帳戶方案
- [x] `PointValue`、`AcceptedWallets`
- [x] `go test ./internal/domain/...`
