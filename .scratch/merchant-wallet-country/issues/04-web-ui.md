# 04 — Web：商家表單、交易表單、共同記帳表單

**What to build:**
- `MerchantsPage` 對話框加「預設行動支付」；`MerchantQuickCreate` 加「預設國家」和「預設行動支付」，`onCreated` 回傳時帶 `default_wallet_id`、`default_country`；商家列表（表格和行動版 meta）顯示行動支付名稱。
- `TransactionForm` 改用 `resolveWalletDefault` 並傳入商家；匯入發票並記入共同帳本時，送出 `country_override`。
- `SharedExpenseFormPage`：只在新增而且選了入帳帳戶時，顯示消費國家（placeholder「自動：XX」）和行動支付（`WalletSelect` + touched）；編輯時不顯示。

詳見 spec：`.scratch/merchant-wallet-country/spec.md`（「前端」）。

**Blocked by:** 03（後端 API 實測要等 01、02）

**Status:** done（frontend a50b3a7）；整合驗收 11-20 通過（含發票匯入比對商家＋記入共同帳本帶 KR）

- [x] 商家頁、快速新增、商家列表
- [x] 交易表單（包括發票匯入：比對到的商家和快速新增的商家都會帶入）
- [x] 共同記帳新增表單
- [x] typecheck、build；在 dev API（8090）實測 spec 的 user stories 1–6
