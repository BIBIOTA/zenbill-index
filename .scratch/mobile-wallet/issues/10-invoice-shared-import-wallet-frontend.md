# 10 — 發票匯入加共同帳本時帶行動支付（shared、Web、App）

**What to build:** shared 的 `CreateSharedExpenseInput`、`buildInvoiceSharedExpenseInput` 新增 `wallet_id`，並補測試。Web 和 App 的發票匯入表單在共同帳本開關打開時，拿掉「不會記錄行動支付」的提示和隱藏邏輯，照常帶入帳戶預設值並送出。

詳見 spec：`.scratch/mobile-wallet/spec.md`（「共同支出建立時的個人交易」）。

**Blocked by:** shared 部分沒有前置條件；Web 和 App 部分要等 shared 完成

**Status:** done

- [x] shared（root 7c650b6，wallet_id 放在 transaction 物件裡）：型別、builder 與測試
- [x] Web（frontend c1adf44）：移除提示，送出 `wallet_id`
- [x] App（app 4a41335）：移除隱藏邏輯，送出 `wallet_id`
