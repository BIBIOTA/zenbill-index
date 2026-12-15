# 04 — Web：商家預設權益、記帳權益欄位、詳細頁

**What to build:** 商家表單（`MerchantsPage`、`MerchantQuickCreate`）的「預設權益」；新增／編輯支出的權益欄位（override 下拉＋「依切換紀錄」提示、依月底的當月權益＋存檔前確認）；交易詳細頁權益與來源；權益組編輯的清除提示；刪除權益被擋的訊息。

詳見 spec「前端」。

**Blocked by:** 03

**Status:** done（frontend 450fe24、148ceb6、668709f＋spill-over 提示；瀏覽器驗收 Story 1–12 全 PASS，Story 8 邊界情況改為確認框提示；Story 10 只驗到帶入未存檔）

- [x] 商家表單
- [x] 記帳表單（三種模式）
- [x] 詳細頁、權益組提示、刪除被擋訊息
- [x] 在 dev 實際操作 User Stories 1–9、11、12
