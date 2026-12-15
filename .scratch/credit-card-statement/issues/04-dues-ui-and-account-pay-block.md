# 04 — 總覽「預估」標示＋帳戶頁待繳區塊與繳卡費（shared + App + Web）

**What to build:**

- `@zenbill/shared`：型別新增 `amount_due_source`、`minimum_due`；新增 `CreditCardStatementView` 型別和 `useCreditCardStatement()`。
- 總覽待繳卡片：預估的金額旁加「預估」標籤。
- 帳戶頁新增固定的「待繳」區塊，不跟著週期導覽器切換：顯示應繳（確定或預估）、已繳、剩餘、繳款日、最低應繳。不在「結帳日次日到繳款日」期間時，收合成一行。
- 「繳卡費」按鈕移到這個區塊，預設金額 = 剩餘未繳，日期 = 繳款日。

詳見 spec：`.scratch/credit-card-statement/spec.md`（「`@zenbill/shared`」「前端」）。

**Blocked by:** 02

**Status:** code done（shared 457dc7c, frontend 4eddc78, app 8a87737+03b19d1）；Web 瀏覽器與 App 模擬器（worktree API 8092 + dev 資料）驗收通過

- [x] shared 型別與 hook，加上 vitest 測試
- [x] App 與 Web 總覽「預估」標籤
- [x] App 與 Web 帳戶頁待繳區塊；繳卡費預設金額和日期
- [x] shared 測試通過；Web build 通過；App `expo export` 通過
