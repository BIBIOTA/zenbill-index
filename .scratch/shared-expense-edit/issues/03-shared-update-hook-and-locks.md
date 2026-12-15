# 03 — Shared：編輯 hook、型別與鎖定規則（shared）

**What to build:** `@zenbill/shared` 提供 `UpdateSharedExpenseInput` 型別、`SharedExpense.updated_by_actor` / `linked_transaction_from_invoice`、`getSharedExpenseLockedFields()` 純函式（與後端同一張表，回傳鎖住的欄位與原因文案），以及 `useUpdateSharedExpense(ledgerId)` hook。

詳見 spec：`.scratch/shared-expense-edit/spec.md`（「可以改的欄位與鎖定規則」「@zenbill/shared」）。

**Blocked by:** None — 照 spec 的 API 合約可與 01 同時開始

**Status:** done (root 465a347)

- [x] 型別：`UpdateSharedExpenseInput`（新增 input 去掉 `payment_account_id`、`merchant_id`、`personal_category_id`、`invoice_id`）；`SharedExpense` 加 `updated_by_actor`、`linked_transaction_from_invoice`
- [x] API client：`updateSharedExpense(ledgerId, expenseId, input)`；409 時能取出 `locked_fields`
- [x] `getSharedExpenseLockedFields(expense)`：vitest 表格測試，案例與後端相同
- [x] `useUpdateSharedExpense`：成功後 invalidate `['shared-ledgers', ledgerId, ...]`（expenses、summary、receivables、expense-filters）與 accounts、transactions
- [x] vitest 通過、shared build 通過
