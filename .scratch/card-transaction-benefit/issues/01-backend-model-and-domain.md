# 01 — 指定權益、商家預設權益的資料模型與 domain

**What to build:** migration（`transactions.benefit_id`、`merchants.default_benefit_id`）、domain 欄位、含 override 的權益判定（回傳來源 manual／switch／month）、交易與商家的權益驗證、`PlanMonthBenefitChange` 純函式。

詳見 spec「資料模型」「Domain」。

**Blocked by:** —

**Status:** done（backend 738fe7e；domain＋migrate 509 PASS、repository 82 PASS 0 SKIP；dev 已 migrate；lint 因 go 版本跑不動，go vet 過）

- [x] migration 與 GORM 欄位（domain 不 import GORM 以外的框架，沿用既有 tag 寫法）
- [x] 含 override 的判定＋來源，表格測試
- [x] 交易／商家驗證，表格測試
- [x] `PlanMonthBenefitChange`（本月、過去月份補換回、no-op、未來月份、同天 upsert），並以 `ResolveBenefit` 驗證前後月份不變
