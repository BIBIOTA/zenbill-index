# 05 — Web UI

**What to build:**
- 方案表單：歸屬切換、歸屬支付、限定綁定卡、任一／全部符合、點數種類。
- 方案列表加「支付回饋」標籤。
- 設定頁「點數種類」。
- 商家表單與通路群組表單加「收款支付」。
- 行動支付進度。
- 刷哪張？明細顯示折合金額、支付回饋標籤、隱藏提示。

詳見 spec「前端」。

**Blocked by:** 03、04

**Status:** done（frontend 526ccd5；build 通過、test 84 PASS、lint 維持 baseline 15；dev 瀏覽器實測，截圖在 scratchpad/shots/）

- [x] 表單與列表
- [x] 點數種類頁
- [x] 收款支付
- [x] 刷哪張？顯示
- [x] 實際在瀏覽器操作一輪（dev）

03 交接（給前端與 MCP）：
- 方案回應一律帶 `owner_type`、`owner_wallet_ids`、`bound_account_ids`、`designation_mode`、`point_type_id`。
- 帳單週期的支付回饋方案必須設定限定綁定卡。
- 商家和群組回應（含列表）都帶 `accepted_wallet_ids`。
- 刪除行動支付可能回 409 `plan_ids`。
- `GET /wallets` 的 `plan_count` 包含歸屬方案。
- MCP 的 `update_merchant_group` 不能送 `accepted_wallet_ids`，送了會回 403。
