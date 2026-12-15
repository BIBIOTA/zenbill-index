# 02 — 交易、商家、當月權益的 API 與連動

**What to build:** 交易 POST/PUT 的 `benefit_id`（驗證、換帳戶自動清空、依月底組 400）、交易詳細的 `benefit`、商家 `default_benefit_id`、`learnMerchantDefaults` 三者一組、發票匯入帶入預設權益、`GET/PUT /reward-benefit-sets/:id/month-benefit`、回饋進度與總回饋率改用含 override 的判定、刪除權益 409（交易引用）、權益組改判定方式／移出帳戶時清空（含預覽筆數）、AgentScopePolicy（month-benefit GET 歸 reward:read，PUT 不開放）。

詳見 spec「Usecase／API」「Agent／MCP」。

**Blocked by:** 01

**Status:** done（backend b28f8e3、7d0e0f9、b34e6ad；go test 1992 PASS 0 SKIP；dev 冒煙通過；dry_run 經協調者讀碼確認不寫入。發票帶入改由 match 回應的 benefit_id、前端送出；共同記帳個人交易不清商家預設權益）

- [x] 交易與商家欄位、驗證、自動清空
- [x] 學習三者一組、發票匯入帶入
- [x] month-benefit 端點（同一 DB transaction upsert 切換紀錄）
- [x] 回饋進度／總回饋率改算的 usecase 測試
- [x] 刪除權益 409、權益組 PUT 清空與預覽
- [x] handler 測試、scope policy 測試；`APP_ENV=test` repository 測試（port 5435，0 SKIP）
- [x] 在 spec 底部補 API Contract
