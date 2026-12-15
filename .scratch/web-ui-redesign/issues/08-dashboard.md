# 08 — 總覽改版（Web）

**What to build:** `/` 換成設計稿「07 總覽」，資料來源與口徑（`.scratch/dashboard-overview/` 的規則）不變：

- 頁首：今天日期（「11 月 7 日（六）」）、標題「總覽」、通知鈴、主按鈕「新增交易」（< 768 改 FAB）。
- 淨資產卡：TWD 淨資產（大字）、資產、負債；其他幣別淨資產以 inset 小列呈現；右側（< 768 在下方）近 12 個月淨資產趨勢面積線，註記「台幣帳戶，不含股票」，終點加強點，hover tooltip。
- 四張統計卡（整卡可點、右上 chevron）：本月支出（較上月同期改為 tag、另外幣）、本月收入、待處理發票（張數 + 「待匯入」tag）、待收款項（另外幣）。導向與現在相同。
- 信用卡待繳 + 股票投資兩欄：待繳每張卡加已繳進度條、剩 ≤ 3 天用 warning 色、「預估」tag、最低應繳、將自動扣款；股票：總市值、未實現損益、今日損益、持股 inset 列。
- 支出趨勢（本月實色 + 直接標值、其他月淡色）+ 本月分類（donut + 可點圖例：名稱、%、金額；第 6 名後合併「其他 N 類」）兩欄。
- 近 3 天：TransactionRow + 日分組、「查看全部」、「還有 N 筆 →」。
- 分類配色改用設計系統 `chart-1…5`、`chart-other` token（已通過 dataviz 驗證；淺色 3 色 < 3:1，圖例必附名稱與數值）。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「07 總覽」）

**Blocked by:** 01

**Status:** done（root 935f8ac、frontend d026ffb，合進 `redesign`，2026-11-07）

- [x] 版面與三種寬度斷點依設計稿
- [x] 淨資產卡合併趨勢圖（近 12 個月）；多幣別列
- [x] 統計卡、信用卡待繳、股票卡依設計稿；連結不變
- [x] recharts 圖表套用 token 色、hover tooltip、本月強調；donut 圖例可點（導向與現在相同）
- [x] 分類配色改用 chart token，移除 `CATEGORY_COLORS` 常數（App 端不在此 issue）
- [x] Playwright 截 1280 / 768 / 390 × 淺 / 深（dev 真實資料；另以 mock 信用卡待繳三種狀態），與設計稿並排確認
- [x] Web `npm run build` 通過、改動檔案 lint 無錯誤（`DashboardPage` 1 個既有 exhaustive-deps warning）；shared 測試 365 個通過

**實作備註：**
- shared 新增 `groupTopCategories`（前 5 名＋「其他 N 類」，只剩 1 類時不合併）、`groupTransactionsByDay`（逐幣別日小計，轉帳不計）、`formatDayLabel`、`formatLongDate`，皆有測試；issue 09 交易列表可共用日分組。
- 「其他 N 類」連到本月全部支出（不篩分類）。
- 頁首不放通知鈴：AppLayout 在 ≥ 768 已有頂端通知鈴，避免重複。
- 信用卡待繳與股票只有一張時佔滿整列。
- 近 3 天列連到 `/transactions/:id/edit`；轉帳標題用備註（無則「轉帳」），來源 → 目標放副標；分類沒有 emoji 時列首用分類名稱首字。
- 新增 `FabLink`（Fab 的連結版）。
