# 01 — 共同支出備註、搜尋、personal_note（後端）

**What to build:** migration 新增 `shared_expenses.note`；create／PUT 讀寫 `note`（1000 code point 上限）；新增 `PATCH /shared-ledgers/:id/expenses/:eid/attachments`（這張先只處理 `note`，圖片欄位在 03 補上）；搜尋同時比對 description 與 note；`CreateSharedExpenseInput.personal_note` 寫進同時建立的個人交易。

詳見 spec：`.scratch/shared-expense-attachments/spec.md`（「資料」「綁定與刪除」中的 PATCH、「搜尋」「個人交易備註」）。

**Blocked by:** None — can start immediately

**Status:** done（backend 4321ad5、3c16b10）；dev DB 已手動加 note 欄位。golangci-lint 因 go1.25 build 跑不動，改跑 go vet 乾淨。swagger.json 未重新產生。PATCH 只寫 note 欄位（UpdateNote），改備註不通知對方

- [x] migration + domain `SharedExpense.Note` + 長度驗證（domain 測試含 emoji 邊界）
- [x] create／PUT handler 與 usecase 讀寫 note；回應帶 `note`；swagger 註解
- [x] `PATCH …/attachments`（目前只 note）：還款紀錄也可改；不設 `SheetUpdatePending`；不走 lock 規則；agent 可呼叫
- [x] 備註不列入 `AffectsSheetRow`／`SharedExpenseField`（測試）
- [x] `SharedExpenseFilter.Query` 比對 `description OR note`（escape、summary 跟著）
- [x] `personal_note`：有值寫進個人交易 note，空白退回「共同記帳: 說明」，沒有入帳帳戶忽略，agent 清空
- [x] repository 整合測試（確認連 5435）、handler 和 usecase 測試
- [x] `go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`
