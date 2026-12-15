# 01 — 帳單資料表與讀寫 API（後端）

**What to build:** 新增 `credit_card_statements` 表、domain entity、repository，以及帳單的讀寫 API：

- migration：欄位、唯一鍵 `(account_id, cycle_end)`，見 spec「資料」。
- `PUT /accounts/:id/statements/:cycle_end`（upsert，`source = manual`）、`DELETE /accounts/:id/statements/:cycle_end`。
- `GET /accounts/:id/statements/:cycle_end` 先只回傳 `statement` 原始欄位和週期範圍；計算欄位在 02 補上。
- 驗證：非 CREDIT 帳戶回 400；`cycle_end` 不是該卡合法的週期結束日回 400；只能存取自己的卡。

詳見 spec：`.scratch/credit-card-statement/spec.md`（「資料」「API」）。

**Blocked by:** None — can start immediately

**Status:** done（backend a90c5fe, d2276c8, 82294f3）；dev 已建表，prod 部署時由 AutoMigrate 建表

- [x] migration + domain entity（不 import GORM）+ repository（upsert、find by cycle、find previous、delete）
- [x] repository 整合測試（確認連到 5435，不是被跳過）
- [x] handler + 路由（註冊在 `/:id` 通用路由之前）+ swagger 註解 + handler 測試
- [x] `go build ./...`、`go test ./...`、`golangci-lint run` 通過
