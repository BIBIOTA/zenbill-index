# 05 — App：商家表單、交易表單、共同記帳表單

**What to build:**
- `app/app/merchants/new.tsx` 加「預設行動支付」；`merchantCreateBridge` 的 `MerchantCreateResult` 帶 `default_wallet_id`、`default_country`；商家列表顯示行動支付名稱。
- `TransactionForm` 改用 `resolveWalletDefault` 並傳入商家；匯入發票並記入共同帳本時，送出 `country_override`。
- `SharedExpenseForm`：只在新增而且選了入帳帳戶時，顯示消費國家（沿用 `CountrySelect`，placeholder「自動：XX」）和行動支付（touched）；編輯時不顯示。

詳見 spec：`.scratch/merchant-wallet-country/spec.md`（「前端」）。

**Blocked by:** 03（後端 API 實測要等 01、02）

**Status:** done（app ad64078）；模擬器驗收 11-20 通過（共同記帳帶入、換帳戶切換行動支付、送出 JP＋Google Pay、商家列表、清除預設帳戶）

- [x] 商家新增和編輯、bridge、商家列表
- [x] 交易表單（包括發票匯入）
- [x] 共同記帳新增表單
- [x] 用 `expo export` 驗證（tsc baseline 本來就有錯，只比數量）；在模擬器上搭配 dev API 實測
