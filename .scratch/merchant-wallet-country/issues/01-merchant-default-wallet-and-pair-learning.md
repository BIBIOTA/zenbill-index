# 01 — 商家預設行動支付與成對學習（後端）

**What to build:** migration 新增 `merchants.default_wallet_id`（FK `ON DELETE SET NULL`），並更新 GORM model；`POST/PUT /merchants` 讀寫這個欄位，PUT 用 nullable 語意（沒帶代表不變，`null` 代表清空），引用別人的行動支付回 400；`learnMerchantDefaults` 寫預設帳戶時同時寫入 `tx.WalletID`，包括 nil。

詳見 spec：`.scratch/merchant-wallet-country/spec.md`（「資料」「商家 API」「自動學習」）。

**Blocked by:** None — can start immediately

**Status:** done（backend 36c8500）；dev 已跑 migration。swagger.json 沒有重新產生（本機沒有 swag）

- [x] migration + domain model（domain 不 import GORM 以外的框架，沿用現有 tag 慣例）
- [x] merchant handler 建立和更新 + swagger 註解；只能引用自己的行動支付（400）
- [x] `learnMerchantDefaults` 成對寫入，三個呼叫點（交易 Create、Update，共同支出建立）都要有測試
- [x] repository 整合測試（確認連 5435）、handler 和 usecase 測試
- [x] `go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`
