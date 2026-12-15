# 18 — 設定（外觀）與「更多」選單（Web）

**What to build:** `/settings` 換成設計稿「17 設定／更多」，並完成 issue 01 新增的 `/more` 頁面樣式：

- 設定：
  - 帳號卡：頭像（首字）、名稱、Email（取代 disabled input）。
  - 外觀：SegmentedControl 跟隨系統 / 淺色 / 深色 + 說明「只套用在這台裝置的瀏覽器。」；與側欄快捷切換共用同一個 store（issue 01）。
  - 同步與設定：電子發票設定（已綁定 tag）、TPASS 2.0 悠遊卡（已同步 tag）、幣別單位（副標改為「輸入倍數與小數位數」）。
  - 登出：danger 按鈕，**靠右對齊**於頁面底部。
- 更多（`/more`，< 1024 使用）：發票（待處理數量 tag）、TPASS 2.0 悠遊卡、商家管理、規則引擎、分類管理、幣別單位、設定；icon 與順序同 App `more.tsx`（Receipt、CreditCard、Store、Cog、Tag、Coins、Settings）。手機頂欄無返回鍵。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「17 設定／更多」）

**Blocked by:** 01

**Status:** done（frontend 560327a，合進 `redesign`，2026-11-08）

- [x] 帳號卡、外觀切換（重新整理後保留）、服務入口、登出靠右
- [x] `/more` 選單樣式與 icon
- [x] Playwright 截 1280 / 390 × 淺 / 深，與設計稿並排確認
- [x] Web `npm run build` 通過、改動檔案 lint 無錯誤

**實作備註：**
- 帳號名稱取 Email @ 前段（與側欄一致）。「幣別設定 · 預設幣別與匯率」改為「幣別單位 · 輸入倍數與小數位數」。
- 驗證：選深色後重新整理 `data-theme` 與 `zb-theme` 皆為 dark；登出導向 `/login`。
