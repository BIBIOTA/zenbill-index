# 05 — Web：帳本詳細頁的搜尋、條件篩選與合計（Web）

**What to build:** `frontend/src/pages/SharedLedgerDetailPage.tsx` 的支出列表上方加：

- 搜尋框（debounce 300ms）。
- 分類、付款人（顯示雙方實際名稱）、付款方式（帳本沒有任何值時隱藏）三個下拉選單，旁邊放「清除條件」。
- 條件寫進網址 `q`、`category`、`payer`、`partner_payment_method`；任一條件變動時刪掉 `page`。
- 有條件時顯示筆數與合計；空狀態文案和 App 相同。
- 現有分頁與每頁 20 筆不變；分類顯示改用 shared 的分類名稱。

詳見 spec：`.scratch/shared-ledger-expense-search/spec.md`（「Web」）。

**Blocked by:** 03 — Shared。要在 dev 上實際驗證，需要 01、02 已經在 dev API 上。

**Status:** done (frontend 2ad8a51)

- [x] 搜尋框與三個下拉選單，用 `parseSharedExpenseFilters` / `sharedExpenseFiltersToQuery` 讀寫網址
- [x] 條件變動時頁碼回到 1；重新整理後條件保留
- [x] 筆數與合計；三種空狀態；付款方式沒有值時隱藏
- [x] 分類顯示改用 `SHARED_EXPENSE_CATEGORY_LABELS`
- [x] Web build 通過
- [x] 連 dev API 實際操作驗證，同一組條件的筆數與合計和 App 一致
