# 10 — 新增 / 編輯交易、從發票建立、股票交易改版（Web）

**What to build:** `/transactions/new`、`/transactions/:id/edit`（含 `?invoiceId=`、股票交易詳情）換成設計稿「09 新增／編輯交易」，送出資料與所有 shared 邏輯（跨幣別換算、`buildTransferPayloadFields`、`buildInvoiceSharedExpenseInput`、快速新增商家 / 分類）不變：

- 欄位順序：類型（SegmentedControl 支出 / 收入 / 轉帳）→ 金額（幣別前綴、倍數提示）→ 帳戶 → 商家 + 分類（≥ 768 並排；選單內可快速新增）→ 日期 → 備註。表單最寬 680px。
- 轉帳：轉出 / 轉入帳戶並排；跨幣別時轉出 / 轉入金額並排 + 匯率（說明「已帶入匯率，可自行修改」）。
- 從發票建立：頁首 info 提示（發票賣方名稱、說明金額日期已帶入）；「同時記入共同帳本」灰底區塊（共同帳本、共同支出分類、分攤 均分 / 自訂〔你負擔 / {partner}負擔〕、共同支出說明，placeholder 為商家名稱）；送出後的建立規則 Dialog（標題「交易已建立。要記住這個商家嗎？」、跳過 / 建立規則）。
- 編輯連著共同支出：頁首 partner 色提示（`LINKED_SHARED_EXPENSE_EDIT_HINT` 文案）；刪除改 Dialog，內文用 `linkedSharedExpenseDeleteMessage`。
- 股票交易：買入 / 賣出 tag、唯讀 2×3 資訊格、說明、日期與備註可改；刪除 Dialog（持股不會自動調整）。
- 動作列：刪除（左，紅字 ghost）、取消、主按鈕「新增交易 / 儲存」；< 768 無底部分頁，底部固定送出列（編輯時左側垃圾桶）。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「09 新增／編輯交易」）

**Blocked by:** 01

**Status:** done（frontend d2c0e9f，合進 `redesign`，2026-11-08）

- [x] 一般 / 轉帳 / 跨幣別欄位依設計稿；送出 payload 與改版前相同
- [x] 從發票建立：提示、共同帳本區塊、建立規則 Dialog
- [x] 連著共同支出提示與刪除 Dialog；股票交易頁
- [x] 所有 `confirm()` 改為 Dialog
- [x] Playwright 截 1280 / 390 × 淺 / 深（新增、跨幣別轉帳、從發票＋共同帳本、從發票無商家〔自動開新增商家〕、連著共同支出、刪除確認、股票交易、建立規則），與設計稿並排確認
- [x] Web `npm run build` 通過；改動檔案 lint 錯誤數與改版前相同（8 個既有：set-state-in-effect ×4、未使用的解構變數 ×3、TransactionRow fast-refresh ×1）

**實作備註：**
- 刪除一律先確認（使用者同意的行為改變）：一般交易內文「刪除後無法復原，帳戶餘額會一併調整。」，連著共同支出用 `linkedSharedExpenseDeleteMessage`，股票交易說明持股不會自動調整。
- 快速新增商家 / 分類、建立規則提示改用 Dialog（手機為 sheet），欄位與行為不變。
- 共同帳本區塊：帳本與分類改為下拉、用詞改「你 / {partner}負擔」；說明欄改為空值＋placeholder「預設為商家名稱：…」（送出時空值沿用商家名稱，與原本相同）。
- 送出失敗改在頁首顯示 alert（原本沒有顯示）。
- `isFormRoute` 加入 `/transactions/new`、`/transactions/:id/edit`：手機隱藏頂欄與底部分頁，改「✕ + 標題」與底部送出列。
- `SearchableSelect` 接受 Field 傳入的 `id` / `aria-describedby` / `aria-invalid`，label 現在會指到選單按鈕（全站受惠）。
- 驗證（攔截所有寫入，未寫入 dev）：未改動直接儲存的一般 / 跨幣別 / 股票交易 PUT 與 DB 原值一致；新增支出 POST；從發票＋自訂分攤送到 `/shared-ledgers/:id/expenses`（owner 1500 / partner 1060）；刪除連著共同支出的交易送 DELETE。
