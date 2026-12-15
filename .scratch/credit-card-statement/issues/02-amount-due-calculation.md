# 02 — 應繳總額計算：確定／預估、結轉、自動扣款（後端）

**What to build:** 後端用同一個 usecase 算出某張卡某一期的 `cycle_net`、`carryover`、`estimated_amount_due`、`amount_due`（以帳單優先）、`amount_due_source`、`amount_paid`、`remaining`、`due_date`、`diff`。

- `GET /accounts/:id/statements/:cycle_end` 補上這些計算欄位。
- `GET /accounts/credit-card-dues` 改用應繳總額，並新增 `amount_due_source`、`minimum_due` 欄位。顯示期間改用帳單的 `due_date`（有帳單時）。
- 自動扣款金額改成最近一期已結帳的 `remaining`，`remaining ≤ 0` 時跳過，不再繳整個 `balance`。

詳見 spec：`.scratch/credit-card-statement/spec.md`（「計算：應繳總額」「API」「自動扣款」）。

**Blocked by:** 01

**Status:** done（backend 5976349, 8b3e608）；worktree API(8092) 對 dev 實測通過

- [x] usecase：結轉只從前一期確定帳單推算，不遞迴
- [x] usecase 測試：涵蓋 spec「Testing Decisions」列出的所有情況（無帳單、有本期帳單、正／負結轉、提前繳款、不遞迴、due_date 覆蓋、延到下期）
- [x] `credit-card-dues` 回應新欄位；既有測試更新
- [x] `AutoPayService` 改用 remaining；測試涵蓋「結帳日後的新消費不會被繳掉」
- [x] `go build ./...`、`go test ./...`、`golangci-lint run` 通過
