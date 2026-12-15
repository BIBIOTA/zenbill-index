# 03 — 共同帳本列表改版（shared + Web）

**What to build:** `/shared-ledgers` 換成設計稿「02 共同帳本列表」：

- 頁首：標題「共同記帳」、說明「和另一個人分攤的支出，各記在一本帳本裡。」、通知鈴、主按鈕「建立共同帳本」（< 768 改為 FAB）。
- 帳本卡片 grid（`auto-fill, minmax(300px, 1fr)`，手機單欄）：夥伴頭像（名字最後一字、partner 色）、帳本名稱、「與 {partner} · {幣別}」、狀態標籤（已加入 / 等待加入、Google Sheet 同步）、**待收款**（「{partner}待付你 {金額}」，為 0 顯示「已結清」）與「共 N 筆」。
- 待收款來自既有 `GET /shared-ledgers/:id/summary`（`receivable_balance`、`expense_count`）；總覽頁已有相同的 `useQueries` 查詢，抽到 `@zenbill/shared` 共用（例如 `useSharedLedgerSummaries(ledgers)`），兩頁 query key 相同可共用快取。
- 空狀態、載入骨架依設計稿。
- 建立帳本：桌面 Dialog、手機底部 Sheet；欄位「帳本名稱」「對方的名字」（附說明）「幣別」；建立行為不變。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「02 共同帳本列表」）

**Blocked by:** 01

**Status:** done（root 2e163ff、frontend d2dffb8、app 238f1e5，皆合進各自的 `redesign`，2026-11-07）

- [x] `@zenbill/shared` 抽出 ledger summaries 查詢 hook；總覽頁改用，行為不變；有測試或型別檢查覆蓋
- [x] 卡片含待收款 / 已結清 / 筆數；summary 載入中顯示骨架，失敗時只隱藏該區塊、不影響列表
- [x] 空狀態、載入骨架
- [x] 建立帳本 Dialog / Sheet，欄位與文案依設計稿
- [x] Playwright 截 1280 / 768 / 390 × 淺 / 深，與設計稿並排確認
- [x] Web `npm run build` 通過、改動檔案 lint 無錯誤；shared 測試 341 個通過；App `expo export` 成功（tsc 65 個既有錯誤，與改動前相同）

**實作備註：**
- 待收付文字由 `getLedgerBalanceDisplay(ledger, receivable_balance, viewerIsOwner)` 產生，partner 視角會反向並以 owner 名稱稱呼對方。
- 頭像字元用 `partyInitial()`（中文末字、拉丁首字母）。
- App 總覽同步改用 `useSharedLedgerSummaries`；因依賴 root `redesign` 的 shared，App 也開了 `redesign` 分支，上線時一起合（issue 99 需含 app repo）。
- 建立帳本的端到端驗證以攔截 POST 進行（確認送出內容與對話框關閉），沒有在 dev 建立真實帳本。
