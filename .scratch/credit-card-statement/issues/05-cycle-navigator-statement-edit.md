# 05 — 週期導覽器：本期消費改名、銀行應繳／差額、手動填寫帳單（shared + App + Web）

**What to build:**

- 「本期支出」改名為「本期消費」，App 和 Web 都要改，數字不變。
- 切到已結帳的期數時，顯示「銀行應繳 $X（差額 ±$Y）」，或「尚未填寫帳單」；差額不為 0 時醒目標示，並提示去對帳。
- 「填寫／修改帳單」：可以填應繳總額（必填）、最低應繳、繳款日，也可以刪除。
- shared：`useUpsertCreditCardStatement()`、`useDeleteCreditCardStatement()`。成功後 invalidate statement 和 `credit-card-dues` 的 query。

詳見 spec：`.scratch/credit-card-statement/spec.md`（「前端」）。

**Blocked by:** 02（差額需要預估值）、04（共用 shared 型別與 hook）

**Status:** done（frontend 9306050, app 4c57359）；Web 瀏覽器與 App 模擬器驗收通過

- [x] shared mutation hooks，加上 vitest 測試
- [x] App 與 Web 的改名、銀行應繳／差額列、填寫和刪除表單
- [x] dev 驗證：手動填一期帳單後，總覽的「預估」標籤消失，帳戶頁差額正確
- [x] shared 測試通過；Web build 通過；App `expo export` 通過
