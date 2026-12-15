# 01 — 刷卡建議的排名純函式（domain）

**What to build:** `internal/domain/reward_recommendation.go`：輸入方案、帳戶、行動支付、商家、國家、選填金額、各方案本期計入消費、匯率函式，輸出排序好的付款組合。重用 `ValidOn`、`CardGroup`、`MatchesConditions`、`Totals`；不另外寫一套條件判斷。TDD：先寫表格測試。

詳見 spec：`.scratch/card-recommendation/spec.md`（「演算法」）。

**Blocked by:** —

**Status:** done（backend c31896f、fc9d9b6）

- [x] 表格測試涵蓋 spec「Testing Decisions → domain」列出的每一個情境
- [x] 部分封頂、已封頂、門檻加註、需手動計入的狀態值
- [x] 等同行動支付收合、排序與同分規則
- [x] `go test ./internal/domain/...`
