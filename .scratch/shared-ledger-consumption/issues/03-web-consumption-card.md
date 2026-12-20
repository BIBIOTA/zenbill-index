# 03 — Web：消費統計卡與摘要卡改名（Web）

**What to build:** 在 `SharedLedgerDetailPage` 的 `LedgerSummaryCard` 下方加上 `LedgerConsumptionCard`，照稿 1（畫布第 22 頁 `ConsumptionWeb.dc.html`）：標題與副標、「月份｜累計」`zb-seg`（預設當月）、‹ 年月 ›（邊界停用）、你／對方／兩人合計三格（手機版合計換到下一列）、比例條與筆數、空狀態、載入中與失敗。`LedgerSummaryCard` 的三個標籤改名為「未結清總額」「未結清・你的部分」「未結清・{對方}的部分」。

詳見 spec：`.scratch/shared-ledger-consumption/spec.md`（「Web」）。

**Blocked by:** 02

**Status:** done (web e83ace1)；目視用 mock API，真實 endpoint 留到 05

- [x] `LedgerConsumptionCard` 元件，用 shared 的 hook 與純函式，金額用 `useFormatAmount`
- [x] 模式與月份存在元件 state；月份範圍由 `consumptionMonthRange` 決定
- [x] 空狀態：月份顯示「這個月沒有支出」、累計顯示「還沒有支出」，不畫比例條
- [x] 筆數文案：月份「共 N 筆」；累計「YYYY 年 M 月起，共 N 筆」
- [x] 摘要卡三個標籤改名
- [x] 換月按鈕有 `aria-label`；比例條是 `role="img"` 並有說明文字
- [x] `npx vite build` 通過；在 dev 環境（5173）的桌面寬度和 390 寬度目視過
