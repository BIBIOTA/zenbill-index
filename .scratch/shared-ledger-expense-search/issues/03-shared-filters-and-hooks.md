# 03 — Shared：分類名稱、篩選型別、互轉函式與 hooks（shared）

**What to build:** 照 01、02 的 API 合約，在 `@zenbill/shared` 準備好 App 與 Web 要用的東西：

- `SHARED_EXPENSE_CATEGORY_LABELS`（從 App `app/app/shared-ledgers/[id].tsx` 的 `CAT_LABELS` 搬過來）與排好順序的分類選項陣列。
- 型別 `SharedExpenseFilters`、`SharedExpenseListSummary`；支出列表回應帶選填的 `summary`。
- 純函式 `hasActiveSharedExpenseFilters`、`sharedExpenseFiltersToQuery`、`parseSharedExpenseFilters`。
- Hooks：`useSharedExpenses` 多一個選填 `filters`；新增 `useInfiniteSharedExpenses(ledgerId, filters, pageSize)`（比照 `useInfiniteTransactions`）、`useSharedExpenseFilterOptions(ledgerId)`；新增、刪除支出時一併 invalidate `expense-filters`。

詳見 spec：`.scratch/shared-ledger-expense-search/spec.md`（「`@zenbill/shared`」）。

**Blocked by:** None — can start immediately（照 spec 的 API 合約寫，不必等後端完成）

**Status:** done (shared 53e76f4, b691fbc)

- [x] 分類名稱與選項陣列，有 vitest 測試確認涵蓋 7 個 key（和後端 `ExpenseCategory` 一致）
- [x] 篩選型別、summary 型別，list 回應型別帶選填 `summary`
- [x] `hasActiveSharedExpenseFilters`、`sharedExpenseFiltersToQuery`、`parseSharedExpenseFilters`，有 vitest 測試（空字串、只有空白的 `q`、不合法的 `category` / `payer` 直接丟掉、來回轉換結果一致）
- [x] `useSharedExpenses` 支援 filters，現有呼叫方式不變；query key 帶上 filters，且放在 `['shared-ledgers', id, 'expenses', ...]` 底下
- [x] `useInfiniteSharedExpenses`、`useSharedExpenseFilterOptions`
- [x] create / delete 的 `onSuccess` 一併 invalidate `['shared-ledgers', id, 'expense-filters']`
- [x] shared 測試、typecheck 通過
