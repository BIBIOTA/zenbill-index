# 04 — App：消費統計卡與摘要卡改名（App）

**What to build:** 在 `app/shared-ledgers/[id].tsx` 的摘要 `Card` 和「應收應付／同步 Sheet」按鈕之間加上 `components/shared-ledgers/LedgerConsumptionCard.tsx`，照稿 2（畫布第 22 頁 `ConsumptionApp.dc.html`）：標題與副標、全寬分段切換（樣式照 `RewardSummarySection`，預設當月）、‹ 年月 ›（點擊範圍 ≥ 44×36，邊界停用）、我／對方兩格＋兩人合計、比例條（#10B981／#8b5cf6）與筆數、空狀態、載入中與失敗重試。摘要卡改名為「未結清總額」「未結清・我的份額」「未結清・{對方} 份額」。

詳見 spec：`.scratch/shared-ledger-consumption/spec.md`（「App」）。

**Blocked by:** 02

**Status:** code done (app 44542e0、ec21acb 修換月範圍)

- [x] `LedgerConsumptionCard` 元件，用 shared 的 hook 與純函式，金額用帳本幣別格式化
- [x] 空狀態、載入中（`ActivityIndicator`）、失敗「消費統計載入失敗，點此重試」
- [x] 摘要卡三個標籤改名
- [x] 換月按鈕有 `accessibilityLabel`，停用時是 `accessibilityState={{ disabled: true }}`
- [x] 頁面若有下拉重新整理，一併 refetch 消費統計（詳細頁沒有下拉重新整理，不適用）
- [x] `npx expo export` 通過（`tsc` 的既有錯誤數不能增加，先記下基準）；在模擬器上目視過 — export 通過、tsc 125→125；05 時在 Pixel_7 模擬器接 dev API 目視過月份與累計
