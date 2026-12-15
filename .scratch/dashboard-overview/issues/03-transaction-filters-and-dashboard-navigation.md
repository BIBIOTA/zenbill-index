# 03 — 交易頁分類／類型／月份篩選＋總覽可點擊導覽（後端 + shared + App + Web）

**What to build:** 交易頁可以用網址參數篩選分類、類型、月份，頂端顯示可個別移除的篩選標籤，移除全部後回到完整列表。總覽據此變成可點擊：

- 點本月分類的某一列 → 交易頁「該分類＋本月」；「未分類」→ 本月分類為空的交易。
- 點本月支出／收入卡 → 交易頁「本月＋支出／收入」（App + Web）。
- Web 點待處理發票 → `/invoices`；點待收款項 → 待收款頁（與 App 一致）。

後端 `GET /transactions` 新增 `category_id`（UUID 或 `none`）篩選。

詳見 spec：`.scratch/dashboard-overview/spec.md`（「後端：交易列表篩選」「前端（App + Web）」）。

**Blocked by:** 01 — 總覽快速修正

**Status:** done (backend accbbe6, shared b1e0e62, frontend 6b9490d, app b1f3943)

- [x] `domain.TransactionFilter` 新增 `CategoryID` 與 `Uncategorized`；handler 解析 `category_id`，不合法回 400
- [x] `FindByUserIDWithFilters` / `CountByUserIDWithFilters` 支援分類條件，可與 `type`、`search`、日期組合
- [x] 帶 `account_id` + `category_id` 時走組合查詢（與帶 `type` 相同的規則）
- [x] 驗證日期範圍查詢已經 Preload Merchant/Category/Account；若屬實，更新 App 總覽 `index.tsx` 裡那段過時的註解
- [x] Handler/repository 測試：指定分類、`none`、與類型和日期組合、分頁總數、回傳帶關聯資料、不合法參數；確認 repository 測試真的連到 5435 並有執行
- [x] swagger 註解更新
- [x] `@zenbill/shared`：`useTransactions` 參數加 `category_id`；篩選參數 ↔ 網址參數互轉的純函式（`month` → `start_date`/`end_date`），有 vitest 測試
- [x] Web 交易頁讀寫 `category_id`、`type`、`month` 網址參數，顯示可移除的篩選標籤；重新整理後篩選保留
- [x] App 交易分頁改用路由參數驅動篩選（類型 chip 與標籤同一個狀態），顯示可移除的篩選標籤
- [x] App 與 Web 本月分類每一列可點；本月支出／收入卡可點
- [x] Web 待處理發票、待收款項卡可點
- [x] `go build ./...`、`go test ./...` 通過；shared 測試通過；Web build 通過；App `expo export` 通過
