# 03 — Backend：刪除人建交易的兩段式確認

**Lane:** backend

**What to build:**
- `DeleteAs`：agent 帶 `transaction:reconcile` 時可刪人建交易，連帶效果走既有 `delete()`（共同支出一併刪除並通知、清結清狀態、發票變回未記帳）
- 新增影響計算（usecase，不動資料）：列出共同支出明細（帳本、名稱、金額、是否已結清、會通知誰）、被清掉結清狀態的明細數、會變回未記帳的發票
- 有影響且沒帶 `confirm` → `409`，`code = confirmation_required`，附 `impacts[]`（`kind`、結構化欄位、`message` 中文句子）與 `impact_hash`
- `impact_hash` = 影響內容的穩定雜湊；帶 `confirm` 時重算，不符回 409 附新影響
- 無影響直接刪；user session（App）不受影響
- 這套「影響＋hash」做成可重用元件，04 的帳單覆蓋／刪除共用
- 單元測試：三種連帶效果各一、hash 失效、無影響直接刪、刪除後餘額還原

**Blocked by:** 02

**Status:** done（backend 90eee30；容器內 `./internal/...` 全綠；repository 101 PASS 0 SKIP；lint 0）
- 可重用：`usecase/confirmation.go`（`Impact`、`ImpactSet.Hash()/Require(confirm)`、`ConfirmationRequiredError`）、`delivery/http/confirmation.go`（`respondConfirmationRequired`）；hash 在 DB transaction 內重算
- **與 spec 不同**：刪交易後發票維持原狀態（`PROCESSED`），不會回到待處理；影響訊息照實寫。spec「發票變回未記帳」的說法不正確
- 已結清的共同支出會連同結清時記的那筆個人交易一起刪（既有 `removeSharedExpense`），影響清單有列出
- `transactions` 沒有 `updated_at`，hash 綁 id、類型、金額、帳戶、對方帳戶、發票、日期
