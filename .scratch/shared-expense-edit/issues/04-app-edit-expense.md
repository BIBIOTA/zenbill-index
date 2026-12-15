# 04 — App：點支出進入編輯（app）

**What to build:** 新路由 `app/app/shared-ledgers/[id]/expenses/[eid]/edit.tsx`。把 `expenses/new.tsx` 的表單抽成共用元件（`mode: 'create' | 'edit'`）。`SharedExpenseRow` 點一下進入編輯（左滑刪除不變，還款類不進編輯）。編輯模式：預填現有值（儲存值除回倍數）、入帳帳戶唯讀、鎖住的欄位停用並顯示原因、按鈕「儲存」、409 時顯示後端原因。

詳見 spec：`.scratch/shared-expense-edit/spec.md`（「App」）。

**Blocked by:** 03

**Status:** done (app bc7737b；模擬器驗證通過)

- [x] 表單抽成共用元件，新增頁行為不變
- [x] 編輯頁：讀單筆支出、預填、鎖定欄位停用加原因、入帳帳戶唯讀
- [x] `SharedExpenseRow` 的 `onPress`（帳本詳細頁、支出紀錄頁都生效）
- [x] `expo export` 通過（`tsc` 在基準就有既有錯誤，不以它驗證）
- [x] 模擬器上手動驗證：改金額、改說明、已結清支出的鎖定顯示
