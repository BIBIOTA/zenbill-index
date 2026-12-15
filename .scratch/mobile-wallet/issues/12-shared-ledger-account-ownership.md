# 12 — 共同帳本端點的帳戶與支出歸屬檢查（後端，既有漏洞）

**What to build:** 共同帳本的寫入端點引用的帳戶必須是呼叫者自己的；結清應收款時，支出必須屬於路徑上的帳本。

- `POST /shared-ledgers/:id/expenses` 的 `payment_account_id`：不是呼叫者的帳戶 → 400，什麼都不寫（目前會直接改到別人帳戶的餘額）。
- `.../receivables/:eid/settle`、`.../settle-all` 的 `receive_account_id`：同上 → 400。
- `SettleReceivable`：`:eid` 不屬於 `:id` 帳本 → 404（目前可以結清其他帳本的支出）。
- 一併檢查共同支出的編輯端點，有沒有其他會引用帳戶或跨帳本的欄位，有的話一起修。
- agent 路徑目前會丟掉這些欄位，維持不變。

錯誤慣例比照 issue 11：被引用的帳戶回 400，路徑上的資源回 404。

**Blocked by:** None（backend，排在 11 之後）

**Status:** done（backend 76ae665）

**不在範圍：** 商家 `default_account_id`、回饋方案 `account_ids` 引用別人的帳戶（只會讓資料錯亂，不會動到餘額）；category_id、invoice_id（spec 已記錄）。

- [x] 盤點共同帳本寫入端點，修正並補 handler 測試：用別人的帳戶回 400、跨帳本結清回 404，餘額和資料都沒變
- [x] 本人的正常流程（含發票匯入加共同帳本、帶 wallet_id）照常成功
- [x] `go build ./...`、`go vet ./...`、`go test ./internal/...`（5435，0 SKIP）
