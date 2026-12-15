# 99 — 一次上線：全站驗收、清除舊樣式、合回 main（Web + shared）

**What to build:** 所有頁面 issue 都合進 `redesign` 後，把改版一次上到 prod：

- 全站驗收：每個 route 用 Playwright 截 1280 / 768 / 390 × 淺 / 深，與設計稿並排；逐頁走一次主要流程（登入、記一筆交易、新增 / 編輯 / 刪除共同支出、結算待收款、匯入發票、信用卡繳款、設定外觀）。
- 清除過渡物：舊 CSS 變數別名（`--bg-root`、`--text-muted`…）、舊元件（`ConfirmDialog`、舊 `SearchableSelect` 外觀、`StatCard` 等）、寫死的顏色 class（`text-red-400` 等），以及不再使用的 `@fontsource/*`。`grep` 確認歸零。
- 同步 main：把 main 最後一次合進 `redesign`，解完衝突再驗收一次。
- 上線：`frontend/`、`app/` 與 root 的 `redesign` 合回 main / master（app 從 issue 03 起也有 `redesign`）；部署前確認四個 repo 的 checkout 與磁碟空間（memory：Deploy builds from main checkout、Deploy needs disk space）；部署後在 prod 抽查。
- 回滾方案：revert merge commit 後重新部署（不涉及 API / schema）。

**Blocked by:** 01–21

**Status:** done（2026-11-08 上線：root 122d633、frontend 92ac10e、app 238f1e5；APK v1.0.67）

- [x] 全站截圖驗收與主要流程走查（dev 環境：25 route × 1280 / 1024 / 768 / 390 × 淺 / 深；登入、記交易後刪除、共同支出新增 / 編輯 / 刪除、待收款結算 Dialog、發票、繳卡費預填、外觀）
- [x] 舊變數、舊元件、寫死顏色清除（grep 為 0）
- [x] main → `redesign` 最後同步並重驗（三個 repo 的 main 自開分支後皆無新 commit，直接 fast-forward）
- [x] 合回 main、部署、prod 抽查
- [x] 更新 spec 狀態為 done

**實作備註：**
- Dev 驗收：`redesign` 以 worktree build 正式 bundle，`vite preview` 跑在 5173（dev API CORS 只允許 5173），`tailscale serve` 開到 tailnet。驗收後已關閉並移除 worktree。
- 驗收中修正（frontend b6c0758、1bbaf28）：共同記帳搜尋獨占一行；表格捲動容器 `position: relative`（sr-only 表頭撐出整頁）；交易列表 / 共同支出表格改 ≥ 1280 才顯示；總覽股票各幣別對齊；本月分類圖置中。
- 清除（frontend 92ac10e）：NotificationBell / ProtectedRoute 改 token、刪 TransactionRow、移除 index.css 舊變數別名。全站 lint 由 main 的 17 個錯誤降為 13 個（皆既有）。
- 上線：frontend main、app main push（無部署），root master push 觸發 deploy（Deploy complete）與 APK v1.0.67 release。prod 抽查登入頁淺 / 深、無 console 錯誤、API health 200。
- 回滾：三個 repo 的 main / master reset 回 331abe9 / e6b9042 / 3f0a97b 後 push（不涉及 API / schema）。
