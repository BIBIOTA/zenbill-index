# 03 — shared：型別與 `resolveWalletDefault`

**What to build:** `Merchant.default_wallet_id`、`CreateMerchantInput.default_wallet_id`、`CreateSharedExpenseInput` 的 `country_override`（放法對齊 `wallet_id`）；用 `resolveWalletDefault({ merchant, account, current, touched })` 取代 `resolveWalletOnAccountChange`，規則照 spec 的三步驟；`buildInvoiceSharedExpenseInput` 新增 `country_override`。

詳見 spec：`.scratch/merchant-wallet-country/spec.md`（「`@zenbill/shared`」）。

**Blocked by:** None — 依 spec 的 API 契約，可以和 01、02 同時開始

**Status:** done（root 76b7625）。`InvoiceSharedExpenseTransaction.country_override` 設成必填，未選國家時送 null；後端 02 要把 null 視為不覆寫

- [x] 型別
- [x] `resolveWalletDefault` + 表格測試（spec「Testing Decisions」列的六種情況）；舊 helper 移除，所有 import 都要改，Web 和 App 的呼叫點在 04、05 處理
- [x] `buildInvoiceSharedExpenseInput` 的 `country_override` + 測試
- [x] shared 測試全過、typecheck
