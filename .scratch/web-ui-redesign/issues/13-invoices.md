# 13 — 發票改版（Web）

**What to build:** `/invoices` 換成設計稿「12 發票」，同步、匯入（含商家比對與導向 `/transactions/new?invoiceId=`）、狀態變更、批次變更、搜尋與分頁行為不變：

- 頁首：標題「發票」、副標「電子發票載具，每天自動同步」、「同步發票」（次要，同步中 disabled）。
- 同步狀態提示條（取代現有多個區塊）：同步中（進度：新增 / 略過 / 失敗）、同步完成（brand）、同步失敗（danger，顯示 `sync_error`，附「電子發票設定」）、未綁定（info，附「前往設定」）。
- 篩選：搜尋框 + 狀態 SegmentedControl（全部 / 待處理 / 已處理 / 已忽略，預設全部，與網址同步）。
- 列：checkbox、展開 chevron（有品項時）、**賣方名稱**為主、狀態 tag、第二行日期 + 等寬發票號碼、金額、待處理時「匯入」主按鈕、≥ 768 狀態小下拉；展開後品項 inset（品名、數量、單價）。
- 批次：表頭全選本頁；選取後底部浮動動作列「已選取 N 張」+ 標為待處理 / 已忽略 / 已處理（< 768 改兩行、按鈕三等分）。
- 分頁器「第 N 頁 · 共 N 張」。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「12 發票」）

**Blocked by:** 01

**Status:** done（frontend a48f2e3，合進 `redesign`，2026-11-08）

- [x] 同步提示條四種狀態（同步中、同步完成、同步失敗、未綁定）
- [x] 狀態 SegmentedControl、列版面、展開品項
- [x] 批次浮動動作列（桌面單行、手機兩行三等分）
- [x] 匯入流程不變
- [x] Playwright 截 1280 / 390 × 淺 / 深（一般、展開、批次、同步中、同步完成、失敗、未綁定），與設計稿並排確認
- [x] Web `npm run build` 通過；本頁 lint 剩 1 個既有 set-state-in-effect（換頁清除選取），另 2 個既有錯誤（三元當敘述）順手修掉

**實作備註：**
- 「前往設定」/「電子發票設定」連到 `/settings/einvoice`（原本「前往設定」連 `/settings`）。
- 新增空狀態（無結果可清除搜尋與篩選 / 還沒有發票）與載入骨架；分頁器一律顯示。
- 修正 `navItems.pageTitle`：`moreTab` 的 match 含所有「更多」頁且最長，導致手機頂欄在發票、商家等頁都顯示「更多」；改為只在 `/more` 時用 moreTab（issue 01 起的 bug）。
- 驗證（dev 沒有待處理發票，以 route 改寫列表回應；寫入全攔截）：批次 `PATCH /invoices/batch/status`、單筆 `PATCH /invoices/:id/status`、匯入先 `POST /invoices/:id/match` 再導向 `/transactions/new?invoiceId=`；狀態切換寫入網址 `?status=`。
