# 01 — 回饋方案資料表與 CRUD API（後端）

**What to build:** `reward_plans` 與四張關聯表（accounts / merchants / excluded_merchants / marks）、domain entity、repository、CRUD + duplicate API。商家刪除 CASCADE、合併時改指向並去重（含 `cmd/merge_merchants`）。

詳見 spec：`.scratch/card-reward-cap/spec.md`（「資料」「API」）。

**Blocked by:** None — can start immediately

**Status:** done (backend 3fb8a12；swagger.json 未重新產生，repo 慣例)

- [x] migration + domain entity（不 import GORM）+ repository
- [x] 驗證：rate 範圍、ISO 國家、billing_cycle 帳戶全 CREDIT 且 closing_day 相同、whole_validity 起訖必填、只能用自己的帳戶/商家
- [x] `GET/POST/PUT/DELETE /reward-plans`、`POST /reward-plans/:id/duplicate`，路由在 `/:id` 前 + swagger
- [x] 商家刪除/合併同步方案名單
- [x] repository 整合測試（確認連 5435，不是被跳過）、handler 測試
- [x] `go build ./...`、`go test ./...`、`golangci-lint run`
