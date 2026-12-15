# 02 — 共同支出建立時，個人交易帶消費國家（後端）

**What to build:** `CreateSharedExpenseInput` 和 handler 新增選填的 `country_override`，用 `parseCountryInput` 驗證。規則比照 `WalletID`：只寫到同時建立的個人交易上；沒有 `payment_account_id` 時忽略；agent 呼叫時清空；格式錯誤回 400。

詳見 spec：`.scratch/merchant-wallet-country/spec.md`（「共同支出建立時的個人交易」）。

**Blocked by:** None — can start immediately（和 01 同一條 backend lane，依序做）

**Status:** done（backend 7fa0db3）；null 和 "" 都視為不覆寫

- [x] usecase + handler + swagger，附測試：有入帳帳戶時寫入個人交易、沒有時忽略、agent 呼叫時清空、格式錯誤回 400
- [x] `go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`
