# 02 — `GET /reward-recommendations`（usecase + handler）

**What to build:** usecase 重用 `RewardProgressService` 的讀取路徑（方案、交易、計入消費、匯率快照），取得每條有效方案今天所屬計算期間的計入消費，交給 01 的純函式。Handler 驗證參數、商家擁有權、scope `ScopeRewardRead`，並登記在路由的 scope 表。

詳見 spec：`.scratch/card-recommendation/spec.md`（「API」「usecase」）。

**Blocked by:** 01

**Status:** done（backend 81622a0）

- [x] usecase 測試：本期已刷一部分時，剩餘可刷正確
- [x] handler 測試：別人的商家回 404、有 amount 沒 currency 回 400；agent token **不開放**（見 spec）
- [x] `go build ./...`、`go test ./...`、`go vet`（golangci-lint 跑不動 go1.26）
