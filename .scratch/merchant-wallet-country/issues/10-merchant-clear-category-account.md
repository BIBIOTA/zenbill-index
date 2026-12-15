# 10 — 編輯商家時可以清除預設分類、預設帳戶（既有 bug）

**What to build:** 目前編輯商家時清掉預設分類或預設帳戶，送出後並不會真的清除。後端 `PUT /merchants/:id` 的 `default_category_id`、`default_account_id` 是 `*string`，分不出「沒帶」和 `null`；Web 和 App 送的又是 `undefined`，欄位根本不會出現在 request 裡。要改成和 `default_country`、`default_wallet_id` 一樣的 nullable 語意：沒帶代表不變，`null` 代表清除。

起因：issue 04 實測時發現。使用者決定順手修。

**Blocked by:** backend 要等 09（同一支 handler）；Web、App 要等 shared

**Status:** done（backend 4d923d4）；已封存帳戶可以當預設帳戶，和交易建立一致

- [x] shared（root 632005d）：`CreateMerchantInput.default_category_id`、`default_account_id` 型別改為 `string | null`
- [x] backend（4d923d4）：update request 改用 `nullableString`，附 handler 測試：沒帶不變、null 清除、帶值照舊驗證
- [x] backend（4d923d4）：POST 和 PUT 帶入的 `default_category_id`、`default_account_id` 必須是自己的分類和帳戶，否則回 400（issue 09 盤點時發現目前只驗證 UUID 格式）
- [x] Web（frontend 3a6f53f）`MerchantsPage`：編輯時這兩欄一律送出（null 代表清除）
- [x] App（app 1d618f2）`merchants/new.tsx`：同上
