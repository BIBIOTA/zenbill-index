# 02 — 消費國家（後端）

**What to build:** `transactions.country_override`、`merchants.default_country`；domain 純函式 `SpendingCountry`（五層優先、單一國家幣別表）；交易回應帶 `spending_country` / `spending_country_known`；交易與商家 API 接受新欄位。

詳見 spec：「消費國家（domain 純函式）」。

**Blocked by:** None — can start immediately

**Status:** done (backend c4e694e)

- [x] migration（不回填）
- [x] `SpendingCountry` + domain 單元測試（spec Testing 列出的案例）
- [x] 交易建立/更新/回應、商家建立/更新
- [x] build / test / lint
