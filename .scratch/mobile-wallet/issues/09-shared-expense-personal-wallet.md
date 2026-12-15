# 09 — 共同支出建立時，個人交易帶行動支付（後端）

**What to build:** `CreateSharedExpenseInput` 和 handler 新增選填的 `wallet_id`，只套用在同時建立的個人交易上；沒有 `payment_account_id` 時忽略；agent 呼叫時清空（和其他三個個人欄位一樣）；只能引用自己的行動支付，否則回 400。

詳見 spec：`.scratch/mobile-wallet/spec.md`（「共同支出建立時的個人交易」）。

**Blocked by:** 01

**Status:** done（backend 0c5ea65）

- [x] usecase + handler，附測試：發票匯入加共同帳本時，個人交易有 `wallet_id`；agent 呼叫時被清空；別人的行動支付回 400
- [x] `go build ./...`、`go test ./...`，整合測試要確認連的是 5435
