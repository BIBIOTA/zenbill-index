# 01 — 資料模型與 domain（權益判定、通路群組、日期條件）

**What to build:** migration（權益組、權益、切換紀錄、通路群組與成員、方案的群組關聯、`benefit_id`、`day_condition`、`public_holidays`）；domain 純函式 `ResolveBenefit`、`MatchesConditions` 支援群組與日期條件、方案有權益時的判斷、`CardGroup` 經權益組合併、帳戶子集驗證。TDD：先寫表格測試。

詳見 spec：`.scratch/card-benefit-switch/spec.md`（「資料模型」「Domain」）。

**Blocked by:** —

**Status:** done（backend d851427；domain 159 個新測試、repository 75 PASS 0 SKIP）

- [x] migration 與 GORM model（domain 不 import GORM 以外的框架，沿用現有 tag 慣例）
- [x] `ResolveBenefit` 兩種判定方式與無紀錄情境
- [x] 群組指定／排除、與行動支付的「或」
- [x] 日期條件（週末、國定假日、補班日、未匯入年份退回週末）
- [x] `CardGroup` 加入權益組；方案帳戶 ⊆ 權益組帳戶的驗證
- [x] `go test ./internal/domain/...`
