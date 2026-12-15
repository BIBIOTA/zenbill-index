# 05 — Web：支出列表加「編輯」（web）

**What to build:** 新路由 `/shared-ledgers/:id/expenses/:eid/edit`，`SharedExpenseFormPage.tsx` 加編輯模式（預填、入帳帳戶唯讀、鎖住的欄位停用並顯示原因、409 顯示後端原因）。`SharedLedgerDetailPage.tsx` 每列加「編輯」按鈕（還款類不顯示）；存檔後回到詳細頁並保留篩選條件與頁碼。

詳見 spec：`.scratch/shared-expense-edit/spec.md`（「Web」）。

**Blocked by:** 03

**Status:** done (frontend 017a5bf；瀏覽器驗證通過)

- [x] 路由與表單編輯模式，新增頁行為不變
- [x] 列表「編輯」按鈕；返回時保留網址參數
- [x] `pnpm build` 通過
- [x] 瀏覽器手動驗證：改金額後帳戶餘額正確、鎖定欄位顯示原因
