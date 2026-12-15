# 02 — 權益組、切換、通路群組、方案新欄位的 API

**What to build:** repository、usecase、handler：權益組與權益 CRUD、切換紀錄（記錄者、補記、刪除）、通路群組 CRUD 與商家 `group_ids`、方案新欄位、回饋進度與總回饋率改用權益判定與群組（重用既有計入路徑）、進度回應帶 `benefit_id`／`benefit_active_today`／權益組摘要。刪除規則 409、擁有者檢查 404。

詳見 spec「Usecase／API」。

**Blocked by:** 01

**Status:** done（backend d235d0b、c140688、6f0fdc8、8b4f489；go test 1074 PASS、repository 80 PASS 0 SKIP；dev 已 migrate）

- [x] 所有新端點與方案欄位，擁有者檢查
- [x] 刪除被使用的群組／權益／非空權益組 → 409（回傳使用中的方案）
- [x] 切換後進度、總回饋率改算的 usecase 測試
- [x] handler 測試；`APP_ENV=test` repository 測試（注意 port 5435）
