# 02 — 回饋方案的指定和排除行動支付（後端）

**What to build:** `reward_plan_wallets`、`reward_plan_excluded_wallets`（兩邊都 CASCADE）；方案 CRUD 和 duplicate 支援 `wallet_ids`、`excluded_wallet_ids`；`matchesRewardConditions` 改成「指定商家 OR 指定行動支付」，再 AND 排除行動支付。進度、帳戶進度、總覽和總回饋率都跟著生效（共用同一個 evaluator）。

詳見 spec：`.scratch/mobile-wallet/spec.md`（「計入條件」）。

**Blocked by:** 01

**Status:** done（backend d8889e9）

- [x] 關聯表 + repository + 方案驗證（只能引用自己的行動支付）
- [x] 計入條件純函式，表格測試涵蓋 spec 列出的所有組合
- [x] usecase 測試：SPORT 情境、熊本熊排除玉山 Wallet・PayPay 的情境
- [x] 總回饋率測試確認仍然通過
- [x] `go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`（lint 版本跑不動 go1.26，改用 go vet）
