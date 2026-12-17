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

**Status:** todo
