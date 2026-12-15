# 02 — 本月外幣分列＋較上月同期比較（後端 + shared + App + Web）

**What to build:** 本月支出、本月收入卡的主數字仍是台幣，副標列出其他幣別的金額（例如「另 ¥12,300」），做法和待收款項一樣。本月支出另外顯示「較上月同期 +12%」，只比台幣；上月同期為 0 時不顯示百分比。本月分類圓餅圖下方，有外幣支出時顯示「另有 ¥12,300 未計入」。

「上月同期」= 本月 1 日到今天 vs 上月 1 日到上月同一天；上月沒有這一天時取上月最後一天。

`GET /transactions/stats` 新增 `current_month_other_currencies` 與 `mtd_comparison` 兩個欄位，既有欄位與口徑不變。

詳見 spec：`.scratch/dashboard-overview/spec.md`（「後端：交易統計」）。

**Blocked by:** 01 — 總覽快速修正（共用「僅台幣」標示的位置）

**Status:** done (backend a970a72, shared c8b7a8b, frontend 0f96575, app 0fbd14d)

- [x] 上月同期日期邊界抽成純函式，表格測試涵蓋月中、3/31 遇平年與閏年 2 月、1 月跨年、每月 1 日
- [x] `domain.TransactionStats` 新增 `CurrentMonthOtherCurrencies` 與 `MTDComparison`
- [x] `GetMonthlyStats` 計算本月非台幣、非股票帳戶的支出與收入（依幣別）以及台幣同期支出；既有 `monthly`、`current_month_categories` 的結果不變
- [x] Repository 測試：外幣交易只出現在新欄位；股票帳戶不計入；同期範圍外的支出不計入 `mtd_comparison`；確認測試真的連到 5435 並有執行
- [x] swagger 註解更新
- [x] `@zenbill/shared`：`TransactionStats` 型別加新欄位；新增 `mtdChangePercent(current, previous)`（previous 為 0 回 null），有 vitest 測試
- [x] App 與 Web 本月支出卡：副標顯示同期比較與外幣金額；本月收入卡顯示外幣金額
- [x] App 與 Web 本月分類：有外幣支出時顯示「另有 … 未計入」
- [x] `go build ./...`、`go test ./...` 通過；shared 測試通過；Web build 通過；App `expo export` 通過
