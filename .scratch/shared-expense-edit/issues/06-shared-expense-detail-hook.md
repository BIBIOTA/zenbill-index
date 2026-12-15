# 06 — Shared + App + Web：收斂讀單筆支出 hook 與 `paid_by_owner`（shared / app / web）

**What to build:** App（`edit.tsx` 的 `useSharedExpenseDetail`）與 Web（`SharedExpenseFormPage.tsx` 內的 `useQuery`）各自寫了讀單筆支出的 query。收進 `@zenbill/shared` 成 `useSharedExpense(ledgerId, expenseId)`（query key 維持 `[...sharedExpenseKeys.all(ledgerId), 'detail', eid]`），兩邊改用。後端 01 已在 GET 回應補 `paid_by_owner: boolean`，`SharedExpense` 型別加上它，兩邊預填付款人改讀它（缺值時退回 `owner_paid_amount > 0`）。

**Blocked by:** 01、03、04、05（皆已完成）

**Status:** done (root ce169a0, app 6522354, frontend 73719ee)

- [x] Shared：`useSharedExpense`、`getSharedExpense` API、`SharedExpense.paid_by_owner?`；vitest
- [x] App：改用 shared hook 與 `paid_by_owner`；`expo export` 通過、tsc 錯誤數不增
- [x] Web：改用 shared hook 與 `paid_by_owner`；`pnpm build` 通過、lint 不增
